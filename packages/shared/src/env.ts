// 環境変数の設定（design.md の「EnvConfig」、要件 1.3、1.5）。
// 各サービスは起動のときに一度だけ環境変数を検査する。誤りがあれば、その変数の名前を 1 行に 1 つ出し、
// 終了コード 1 で止まる。値は出さないので、打ち間違えた秘密の値がログに残らない
import type { z } from 'zod';

export type EnvSource = Readonly<Record<string, string | undefined>>;

/**
 * `source`（ふつうは `process.env`）を `schema` で検査し、型の付いた結果を返す。
 * 空の文字列はないものとして扱うので、.env の `FOO=` では必須の変数を満たさない
 */
export function parseEnv<S extends z.ZodObject>(schema: S, source: EnvSource, serviceName: string): z.infer<S> {
  const input: Record<string, string> = {};
  for (const key of Object.keys(schema.shape)) {
    const value = source[key];
    if (value !== undefined && value !== '') input[key] = value;
  }

  const result = schema.safeParse(input);
  if (result.success) return result.data;

  const lines = new Set<string>();
  for (const issue of result.error.issues) {
    const name = String(issue.path[0] ?? '(root)');
    lines.add(
      name in input
        ? `[${serviceName}] invalid environment variable: ${name} (${describe(issue)})`
        : `[${serviceName}] missing environment variable: ${name}`,
    );
  }
  process.stderr.write(`${[...lines].join('\n')}\n`);
  return process.exit(1);
}

/**
 * 受け取った値を含まない短い理由。独自の検査（custom）は、その message を出すので、message には
 * 値を含めない決まった案内だけを入れる（apps/api/src/env.ts の parsed）
 */
function describe(issue: z.core.$ZodIssue): string {
  switch (issue.code) {
    case 'invalid_type':
      return `expected ${issue.expected}`;
    case 'too_small':
    case 'too_big':
      return `out of range`;
    case 'invalid_format':
      return `expected ${issue.format}`;
    case 'invalid_value':
      return `expected one of ${issue.values.map(String).join(', ')}`;
    case 'custom':
      return issue.message;
    default:
      return issue.code;
  }
}
