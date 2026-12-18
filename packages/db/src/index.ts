// @menehune/db: DB connection and schema migrations (design.md "db").
export { checkDb, createDb, type Db, type DbHandle, type DbStatus, type DbTransaction } from './client';
export { MigrationError, runMigrations, type MigrationResult } from './migrator';
export { accounts, comments, notices, posts, sessions, users, verifications } from './schema/index';
// 問い合わせの条件の演算子。表と同じ drizzle-orm の型を使うため、ここから書き出す（API は drizzle-orm に直接依存しない）
export { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, or, sql, type SQL } from 'drizzle-orm';
