// MemberHttp（design.md「MemberHttp」）：セッションから会員を読んで c.var.member に置き、会員向けと
// 管理者向けの操作を制限し、他のサイトからの変更を拒む（3.5、3.6、8.8、9.5、9.6）。
// 後続の spec は、自分のルートで memberMiddleware を use し、変更の窓口に sameOriginGuard と
// requireMember（または requireAdmin）を付ける。拒むときは窓口を呼ばないので、データは変わらない
import type { MiddlewareHandler } from 'hono';
import type { AuthService } from '../auth/better-auth';
import type { Member, MemberStore } from '../auth/members';
import { parseOrigin } from '../env';
import { ApiError, errorResponse } from './errors';

export type MemberEnv = { Variables: { member: Member | null } };

/**
 * Cookie のセッションから会員を読み、c.var.member に置く。セッションがない、終わった、偽のもの、
 * または会員の行がないときは null（未ログイン。3.6）。期限は延ばさない（延長は 2.6 の延長の窓口だけ）。
 * セッションや会員の読み取りが投げたら（DB の障害）、そのまま投げて errorHandler の 500 にする
 */
export function memberMiddleware(deps: { auth: AuthService; members: MemberStore }): MiddlewareHandler<MemberEnv> {
  return async (c, next) => {
    const session = await deps.auth.readSession(c.req.raw.headers, { refresh: false });
    c.set('member', session.kind === 'active' ? await deps.members.find(session.userId) : null);
    await next();
  };
}

/** memberMiddleware を通っていない要求も未ログインとして扱う */
const memberOf = (member: Member | null | undefined): Member | null => member ?? null;

/** 会員でなければ 401 unauthorized（error.login-required）。データを変えない（9.5） */
export const requireMember: MiddlewareHandler<MemberEnv> = async (c, next) => {
  if (memberOf(c.var.member) === null) return errorResponse(c, new ApiError('unauthorized', 'error.login-required'));
  await next();
};

/** 会員でなければ 401、管理者でなければ 403 forbidden（error.no-permission）（9.6） */
export const requireAdmin: MiddlewareHandler<MemberEnv> = async (c, next) => {
  const member = memberOf(c.var.member);
  if (member === null) return errorResponse(c, new ApiError('unauthorized', 'error.login-required'));
  if (!member.isAdmin) return errorResponse(c, new ApiError('forbidden', 'error.no-permission'));
  await next();
};

/** Origin を問わない（変更をしない）メソッド */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** 要求の Origin を比べられる形にする。origin として読めない値（"null" など）は undefined */
function normalizedOrigin(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  try {
    return parseOrigin(value);
  } catch {
    return undefined;
  }
}

/**
 * GET、HEAD、OPTIONS 以外で、Origin が許す origin になければ 403 forbidden（3.5）。Content-Type によらない。
 * Origin がない要求も拒む。比べる前に両方を正規化する（大文字、既定のポート、末尾の /）。
 * どの道にも掛けられる（Better Auth は Cookie のある要求だけ Origin を検査するので、2.6 で
 * /api/auth/* にも掛ける）。一覧に origin でない値があれば、作るときに投げる
 */
export function sameOriginGuard(trustedOrigins: readonly string[]): MiddlewareHandler {
  const trusted = new Set(trustedOrigins.map(parseOrigin));
  return async (c, next) => {
    if (!SAFE_METHODS.has(c.req.method)) {
      const origin = normalizedOrigin(c.req.header('Origin'));
      if (origin === undefined || !trusted.has(origin)) return errorResponse(c, new ApiError('forbidden', 'error.no-permission'));
    }
    await next();
  };
}
