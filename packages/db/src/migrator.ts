// Applies the migrations drizzle-kit generated (design.md "Migrator", 3.1–3.5).
//
// In the order of migrations/meta/_journal.json, every migration not yet recorded in
// platform.schema_migrations is applied in its own transaction together with its record
// (tag + SHA-256 of the file). Applied migrations are skipped; an applied migration whose file has
// changed stops the run before anything is applied. On failure the migration's transaction is rolled
// back, so it leaves no change; the migrations applied before it stay. A session-level advisory lock
// keeps two runs from overlapping. drizzle's own migrator is not used because it does not name the
// migration that failed.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';

export interface MigrationResult {
  /** Tags applied by this run, in order. */
  applied: readonly string[];
  /** Number of migrations already applied and skipped. */
  skipped: number;
}

export class MigrationError extends Error {
  /** Tag of the migration that failed. */
  readonly migration: string;
  override readonly cause: unknown;

  constructor(migration: string, detail: string, cause?: unknown) {
    super(`migration failed: ${migration}: ${detail}`, { cause });
    this.name = 'MigrationError';
    this.migration = migration;
    this.cause = cause;
  }
}

/** Arbitrary constant key of the advisory lock that serializes migration runs. */
const LOCK_KEY = 7_268_120_301;

interface JournalEntry {
  idx: number;
  tag: string;
}

function readJournal(migrationsDir: string): JournalEntry[] {
  const path = join(migrationsDir, 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(path, 'utf8')) as { entries?: unknown };
  if (!Array.isArray(journal.entries)) throw new Error(`${path}: "entries" is not an array`);
  const entries = journal.entries.map((e: unknown, i: number): JournalEntry => {
    const entry = e as Partial<JournalEntry> | null;
    if (typeof entry?.tag !== 'string' || typeof entry.idx !== 'number') throw new Error(`${path}: entry #${i} has no tag or idx`);
    return { idx: entry.idx, tag: entry.tag };
  });
  return entries.sort((a, b) => a.idx - b.idx);
}

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export async function runMigrations(databaseUrl: string, migrationsDir: string): Promise<MigrationResult> {
  const entries = readJournal(migrationsDir);
  // One connection: the advisory lock belongs to the session that runs every migration.
  const sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  try {
    await sql`select pg_advisory_lock(${LOCK_KEY})`;
    try {
      // The schema must exist before the record table; 0000_platform creates it again harmlessly.
      await sql`create schema if not exists platform`;
      await sql`
        create table if not exists platform.schema_migrations (
          tag        text primary key,
          checksum   text not null,
          applied_at timestamptz not null default now()
        )`;
      const recorded = new Map<string, string>();
      for (const row of await sql<{ tag: string; checksum: string }[]>`select tag, checksum from platform.schema_migrations`) {
        recorded.set(row.tag, row.checksum);
      }

      // Read and verify every file first, so a changed applied migration stops the run before
      // anything is applied.
      const files = entries.map(({ tag }) => {
        const path = join(migrationsDir, `${tag}.sql`);
        if (!existsSync(path)) throw new MigrationError(tag, `file not found: ${tag}.sql`);
        const text = readFileSync(path, 'utf8');
        const checksum = sha256(text);
        const previous = recorded.get(tag);
        if (previous !== undefined && previous !== checksum) {
          throw new MigrationError(tag, 'checksum mismatch (the file changed after it was applied; add a new migration instead)');
        }
        return { tag, text, checksum, applied: previous !== undefined };
      });

      const applied: string[] = [];
      for (const file of files) {
        if (file.applied) continue;
        try {
          await sql.begin(async (tx) => {
            // The simple protocol runs every statement of the file (drizzle-kit separates them
            // with "--> statement-breakpoint" comments).
            await tx.unsafe(file.text).simple();
            await tx`insert into platform.schema_migrations (tag, checksum) values (${file.tag}, ${file.checksum})`;
          });
        } catch (err) {
          throw new MigrationError(file.tag, errorText(err), err);
        }
        applied.push(file.tag);
      }
      return { applied, skipped: files.length - applied.length };
    } finally {
      await sql`select pg_advisory_unlock(${LOCK_KEY})`.catch(() => {});
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
}
