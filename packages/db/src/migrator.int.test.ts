// 2.6：DB の構造の変更を journal の順に、変更ごとに 1 つのトランザクションで適用し、checksum とともに記録する
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MigrationError, runMigrations } from './migrator';
import { createTempDatabase } from './test-support';

const MIGRATIONS = fileURLToPath(new URL('../migrations/', import.meta.url));
/** 本物の変更のタグ（journal の順）。変更が増えてもテストを直さずに済むよう、journal から読む */
const REAL_TAGS = (JSON.parse(readFileSync(join(MIGRATIONS, 'meta', '_journal.json'), 'utf8')) as { entries: { tag: string }[] }).entries.map((e) => e.tag);

let database: Awaited<ReturnType<typeof createTempDatabase>>;
const cleanups: (() => Promise<void> | void)[] = [];

beforeEach(async () => {
  database = await createTempDatabase();
});

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  await database.drop();
});

/** 本物の変更を一時ディレクトリに写したもの。足した変更は journal の末尾に加える */
function migrationsWith(extra: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'migrations-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(MIGRATIONS, dir, { recursive: true });
  const journalPath = join(dir, 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { idx: number; tag: string }[] };
  for (const [tag, sql] of Object.entries(extra)) {
    writeFileSync(join(dir, `${tag}.sql`), sql);
    journal.entries.push({ idx: journal.entries.length, version: '7', when: Date.now(), tag, breakpoints: true } as never);
  }
  writeFileSync(journalPath, JSON.stringify(journal, null, 2));
  return dir;
}

/** 一時の DB で問い合わせを実行する */
async function query<T extends object>(text: string): Promise<T[]> {
  const sql = postgres(database.url, { max: 1, onnotice: () => {} });
  try {
    return (await sql.unsafe(text)) as unknown as T[];
  } finally {
    await sql.end();
  }
}

describe('runMigrations', () => {
  it('applies every migration to an empty DB, so PostGIS can be used', async () => {
    expect(await runMigrations(database.url, MIGRATIONS)).toEqual({ applied: REAL_TAGS, skipped: 0 });
    const [version] = await query<{ v: string }>('select PostGIS_Version() as v');
    expect(version?.v).toMatch(/^3\./);
    const [distance] = await query<{ m: number }>(
      "select ST_DistanceSphere(ST_MakePoint(139.767, 35.681), ST_MakePoint(135.495, 34.702)) as m",
    );
    expect(distance?.m).toBeGreaterThan(390_000);
    expect(distance?.m).toBeLessThan(410_000);
    // 区域に含まれるかの判定（3.5）
    const [inside] = await query<{ tokyo: boolean; osaka: boolean }>(
      `select ST_Contains(area, ST_SetSRID(ST_MakePoint(139.767, 35.681), 4326)) as tokyo,
              ST_Contains(area, ST_SetSRID(ST_MakePoint(135.495, 34.702), 4326)) as osaka
         from (select ST_MakeEnvelope(139.0, 35.0, 140.5, 36.5, 4326) as area) a`,
    );
    expect(inside).toEqual({ tokyo: true, osaka: false });
  });

  it('records each applied migration with the SHA-256 of its file', async () => {
    await runMigrations(database.url, MIGRATIONS);
    const rows = await query<{ tag: string; checksum: string }>('select tag, checksum from platform.schema_migrations');
    expect(rows.map((r) => r.tag).sort()).toEqual([...REAL_TAGS].sort());
    expect(rows[0]?.tag).toBe('0000_platform');
    for (const row of rows) expect(row.checksum).toMatch(/^[0-9a-f]{64}$/);
  });

  it('applies nothing the second time', async () => {
    await runMigrations(database.url, MIGRATIONS);
    expect(await runMigrations(database.url, MIGRATIONS)).toEqual({ applied: [], skipped: REAL_TAGS.length });
  });

  it('applies only the pending migrations, in journal order', async () => {
    await runMigrations(database.url, MIGRATIONS);
    const dir = migrationsWith({
      '0001_first': 'CREATE TABLE public.first_t (id int);',
      '0002_second': 'ALTER TABLE public.first_t ADD COLUMN name text;\n--> statement-breakpoint\nCREATE INDEX first_t_name ON public.first_t (name);',
    });
    expect(await runMigrations(database.url, dir)).toEqual({ applied: ['0001_first', '0002_second'], skipped: REAL_TAGS.length });
    const cols = await query<{ column_name: string }>("select column_name from information_schema.columns where table_name = 'first_t' order by ordinal_position");
    expect(cols.map((c) => c.column_name)).toEqual(['id', 'name']);
  });

  it('rolls back a failing migration, names it with the DB error, and keeps the earlier ones', async () => {
    const dir = migrationsWith({
      '0001_good': 'CREATE TABLE public.good_t (id int);',
      '0002_broken': 'CREATE TABLE public.broken_t (id int);\n--> statement-breakpoint\nSELECT no_such_function();',
      '0003_after': 'CREATE TABLE public.after_t (id int);',
    });
    const error = await runMigrations(database.url, dir).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(MigrationError);
    const m = error as MigrationError;
    expect(m.migration).toBe('0002_broken');
    expect(m.message).toMatch(/^migration failed: 0002_broken: .*no_such_function/);
    const tables = await query<{ t: string }>("select table_name as t from information_schema.tables where table_schema = 'public' and table_name like '%\\_t' order by 1");
    expect(tables.map((r) => r.t)).toEqual(['good_t']);
    const tags = await query<{ tag: string }>('select tag from platform.schema_migrations order by tag');
    expect(tags.map((r) => r.tag)).toEqual([...REAL_TAGS, '0001_good'].sort());
  });

  it('refuses to run when an applied migration file has changed', async () => {
    const dir = migrationsWith({ '0001_table': 'CREATE TABLE public.table_t (id int);' });
    await runMigrations(database.url, dir);
    writeFileSync(join(dir, '0001_table.sql'), 'CREATE TABLE public.table_t (id bigint);');
    writeFileSync(join(dir, '0002_next.sql'), 'CREATE TABLE public.next_t (id int);');
    const journalPath = join(dir, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: object[] };
    journal.entries.push({ idx: journal.entries.length, version: '7', when: Date.now(), tag: '0002_next', breakpoints: true });
    writeFileSync(journalPath, JSON.stringify(journal));

    await expect(runMigrations(database.url, dir)).rejects.toThrow(/^migration failed: 0001_table: checksum mismatch/);
    expect(await query("select 1 from information_schema.tables where table_name = 'next_t'")).toHaveLength(0);
  });

  it('fails with the name of a migration whose file is missing', async () => {
    const dir = migrationsWith({ '0001_gone': 'select 1;' });
    rmSync(join(dir, '0001_gone.sql'));
    await expect(runMigrations(database.url, dir)).rejects.toMatchObject({ migration: '0001_gone' });
  });

  it('runs concurrent invocations one at a time (advisory lock)', async () => {
    const dir = migrationsWith({ '0001_slow': 'SELECT pg_sleep(0.5);\n--> statement-breakpoint\nCREATE TABLE public.slow_t (id int);' });
    const results = await Promise.all([runMigrations(database.url, dir), runMigrations(database.url, dir)]);
    const applied = results.flatMap((r) => r.applied).sort();
    expect(applied).toEqual([...REAL_TAGS, '0001_slow'].sort());
    expect(results.map((r) => r.applied.length + r.skipped)).toEqual([REAL_TAGS.length + 1, REAL_TAGS.length + 1]);
  });
});
