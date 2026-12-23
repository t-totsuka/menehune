// 構造化したログ：標準出力に 1 行に 1 つの JSON（design.md の「Monitoring」）。
// 欄は level、time、msg と、記録ごとの method、path、status、durationMs、err など。
// ログには内部の詳細（エラーの文、スタック）を含めてよいが、応答には含めない (10.4)。
// ただし座標は出さない（4.3）。DB の問い合わせの誤りは、どの呼び手から来ても errorForLog で引数を落とす
import type { MiddlewareHandler } from 'hono';
import { errorForLog, isQueryError } from './log-sanitize';

export type LogFields = Readonly<Record<string, unknown>>;

export interface Logger {
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
}

/**
 * Error は JSON.stringify で列挙されないので、name、message、stack を残す。
 * 問い合わせの誤りは（ほかの誤りの cause に包まれていても）文と原因の code、message だけにする
 */
const replacer = (_key: string, value: unknown): unknown => {
  if (isQueryError(value)) return errorForLog(value);
  if (value instanceof Error) return { name: value.name, message: value.message, stack: value.stack, ...(value.cause === undefined ? {} : { cause: value.cause }) };
  return value;
};

export function createLogger(write: (line: string) => void = (line) => process.stdout.write(line)): Logger {
  const log = (level: 'info' | 'warn' | 'error') => (msg: string, fields?: LogFields) => {
    // 呼ぶ側の欄を先に置き、level、time、msg を上書きさせない
    write(`${JSON.stringify({ ...fields, level, time: new Date().toISOString(), msg }, replacer)}\n`);
  };
  return { info: log('info'), warn: log('warn'), error: log('error') };
}

/** 答えたあとに、すべての要求を記録する（エラーも含む。onError が応答を決めたあと） */
export function requestLogger(logger: Logger): MiddlewareHandler {
  return async (c, next) => {
    const started = performance.now();
    await next();
    logger.info('request', {
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      durationMs: Math.round((performance.now() - started) * 10) / 10,
    });
  };
}
