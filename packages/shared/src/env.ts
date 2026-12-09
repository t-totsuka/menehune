// Environment configuration (design.md "EnvConfig", requirements 1.3 and 1.5).
// Each service validates its environment once at start-up. On failure the offending variable
// names are printed one per line and the process exits with 1. Values are never printed, so a
// mistyped secret does not end up in the logs.
import type { z } from 'zod';

export type EnvSource = Readonly<Record<string, string | undefined>>;

/**
 * Validates `source` (usually `process.env`) against `schema` and returns the typed result.
 * Empty strings count as missing, so `FOO=` in a .env file does not satisfy a required variable.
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

/** A short reason that never contains the received value. */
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
    default:
      return issue.code;
  }
}
