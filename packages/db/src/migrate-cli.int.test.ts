// 2.6: the db:migrate command prints what it applied, and the failing migration's name with exit 1.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTempDatabase } from './test-support';

const PACKAGE = fileURLToPath(new URL('../', import.meta.url));
const TSX = join(PACKAGE, 'node_modules', '.bin', 'tsx');
/** 本物の変更の数。変更が増えてもテストを直さずに済むよう、journal から読む */
const REAL_COUNT = (JSON.parse(readFileSync(join(PACKAGE, 'migrations', 'meta', '_journal.json'), 'utf8')) as { entries: unknown[] }).entries.length;

let database: Awaited<ReturnType<typeof createTempDatabase>>;
beforeEach(async () => {
  database = await createTempDatabase();
});
afterEach(async () => {
  await database.drop();
});

const migrate = (env: Record<string, string | undefined>, args: string[] = []) =>
  spawnSync(TSX, ['src/migrate-cli.ts', ...args], { cwd: PACKAGE, encoding: 'utf8', env: { ...process.env, ...env } });

describe('db:migrate', () => {
  it('applies the migrations and reports nothing to do the second time', () => {
    const first = migrate({ DATABASE_URL: database.url });
    expect(first.status).toBe(0);
    expect(first.stdout).toContain('applied: 0000_platform');
    const second = migrate({ DATABASE_URL: database.url });
    expect(second.status).toBe(0);
    expect(second.stdout).toContain(`migrations: 0 applied, ${REAL_COUNT} already applied`);
  });

  it('prints the failing migration with the DB error and exits 1', () => {
    const dir = mkdtempSync(join(tmpdir(), 'migrations-'));
    try {
      cpSync(join(PACKAGE, 'migrations'), dir, { recursive: true });
      writeFileSync(join(dir, '0001_broken.sql'), 'SELECT no_such_function();');
      const journalPath = join(dir, 'meta', '_journal.json');
      const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: object[] };
      journal.entries.push({ idx: journal.entries.length, version: '7', when: Date.now(), tag: '0001_broken', breakpoints: true });
      writeFileSync(journalPath, JSON.stringify(journal));
      const run = migrate({ DATABASE_URL: database.url }, [dir]);
      expect(run.status).toBe(1);
      expect(run.stderr).toMatch(/migration failed: 0001_broken: .*no_such_function/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('stops with the variable name when DATABASE_URL is missing', () => {
    const run = migrate({ DATABASE_URL: '' });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('[migrate] missing environment variable: DATABASE_URL');
  });
});
