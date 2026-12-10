// drizzle-kit settings (design.md "Migrator"). Only `drizzle-kit generate` is used:
// `pnpm db:generate` writes migrations/{tag}.sql and migrations/meta/_journal.json, and
// `pnpm db:migrate` (src/migrate-cli.ts) applies them. Never use `drizzle-kit migrate` or `push`:
// they bypass the platform.schema_migrations record.
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './migrations',
});
