// `pnpm db:migrate` and the Compose `migrate` service: applies the pending migrations to
// DATABASE_URL. Prints each applied tag; on failure prints "migration failed: {tag}: {DB error}"
// and exits with 1 (3.4).
// Usage: tsx src/migrate-cli.ts [migrationsDir]   (defaults to packages/db/migrations)
import { fileURLToPath } from 'node:url';
import { parseEnv } from '@menehune/shared';
import { z } from 'zod';
import { runMigrations } from './migrator';

const env = parseEnv(z.object({ DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }) }), process.env, 'migrate');
const migrationsDir = process.argv[2] ?? fileURLToPath(new URL('../migrations/', import.meta.url));

try {
  const result = await runMigrations(env.DATABASE_URL, migrationsDir);
  for (const tag of result.applied) console.log(`applied: ${tag}`);
  console.log(`migrations: ${result.applied.length} applied, ${result.skipped} already applied`);
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  console.error(message.startsWith('migration failed:') ? message : `migration failed: ${message}`);
  process.exitCode = 1;
}
