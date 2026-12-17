// テスト専用のログインで、ブラウザのコンテキストに会員のセッションの Cookie を作る（design.md の
// 「TestLoginPlugin」と「Testing Strategy」の E2E）。窓口は POST /api/auth/test-only/sign-in で、本文は
// { subject, name? }。API は AUTH_TEST_LOGIN=enabled のときだけこの窓口を開く（.env.example の既定）。
// Cookie のない POST は Origin の検査（sameOriginGuard）を通らないと 403 なので、E2E のベースの URL の
// origin を Origin に付けて送る（TRUSTED_WEB_ORIGINS に含める）。context.request はブラウザのコンテキストと
// Cookie を共有するので、応答の Set-Cookie がそのままブラウザのページでも使われる
import { randomUUID } from 'node:crypto';
import { expect, type BrowserContext } from '@playwright/test';

const TEST_SIGN_IN_PATH = '/api/auth/test-only/sign-in';

export interface TestMember {
  /** Google の sub の代わり。同じ値で呼ぶと同じ会員としてログインする */
  subject: string;
  /** Google の名前の代わり。初回のログインでは表示名の初期値になる */
  name: string;
}

function baseUrl(): string {
  const value = process.env['E2E_BASE_URL'];
  if (!value) throw new Error('E2E_BASE_URL is required');
  return value;
}

/**
 * テスト専用のログインで、会員としてログインする。subject を省くとテストごとに別の会員を作る（テストを互いに
 * 独立させるため）。name を省くと subject から作った表示名にする（30 文字に収まる長さ）
 */
export async function loginAs(context: BrowserContext, member: Partial<TestMember> = {}): Promise<TestMember> {
  const subject = member.subject ?? `e2e-${randomUUID()}`;
  const name = member.name ?? `E2E ${subject.slice(-8)}`;
  const url = new URL(TEST_SIGN_IN_PATH, baseUrl());
  const response = await context.request.post(url.toString(), {
    headers: { origin: url.origin },
    data: { subject, name },
  });
  expect(response.status(), `test-only sign-in failed: ${await response.text()}`).toBe(200);
  return { subject, name };
}
