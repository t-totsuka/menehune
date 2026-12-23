// ログに出す誤りから、座標などの値を落とす（4.3、design.md の「Security」「Monitoring」）。
// Drizzle の問い合わせの誤り（drizzle-orm の DrizzleQueryError）は、文（message とスタック）に結び付けた引数
// （ST_MakePoint の経度と緯度、位置の点など）を含み、params にもそれを持つ。原因の pg の誤りの detail と where も
// 行の値（Failing row contains ...）を含みうる。そこで、名前、問い合わせの文（引数の置き場所 $1 などだけを含む）、
// 原因の code と message だけを残す。logger.ts がすべてのログの誤りに通し、天気の処理も同じものを使う

interface QueryErrorLike extends Error {
  readonly query: unknown;
  readonly params: unknown;
}

/** ログに出す問い合わせの誤り */
export interface SanitizedQueryError {
  name: string;
  query: unknown;
  cause?: { code: unknown; message: unknown };
}

/** 問い合わせの誤り（query と params を持つ Error）か */
export function isQueryError(value: unknown): value is QueryErrorLike {
  return value instanceof Error && 'query' in value && 'params' in value;
}

/** 問い合わせの誤りなら値を落とした形にし、ほかの値はそのまま返す */
export function errorForLog(err: unknown): unknown {
  if (!isQueryError(err)) return err;
  const sanitized: SanitizedQueryError = { name: err.name, query: err.query };
  if (err.cause !== undefined && err.cause !== null) {
    const cause = err.cause as { code?: unknown; message?: unknown };
    sanitized.cause = { code: cause.code, message: cause.message };
  }
  return sanitized;
}
