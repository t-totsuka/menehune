// 会員、セッション、アカウント、検証の表（design.md「AuthSchema」「Physical Data Model」）。
// Better Auth の Drizzle のアダプタに { user: users, session: sessions, account: accounts,
// verification: verifications } として渡すため、プロパティ名は Better Auth の項目名（camelCase）にし、
// 列名は snake_case にする。id は DB の既定値 gen_random_uuid() で作る（Better Auth は generateId: 'uuid' と
// pg のアダプタでは id を渡さず、DB に任せる）。
// 会員の削除で、そのセッションとアカウントが消える（ON DELETE CASCADE。10.6）
import { DEFAULT_LOCATION_PRECISION, LOCATION_PRECISIONS } from '@menehune/shared';
import { sql } from 'drizzle-orm';
import { boolean, check, index, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';

/** 会員の言語の値（@menehune/i18n の LOCALES と同じ。db は i18n に依存できないため、ここに持つ） */
const MEMBER_LOCALES = ['ja', 'en'] as const;

/** 検査の制約の `in (...)` の並び。値は定数で、利用者の入力ではない */
const sqlList = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(', '));

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // 表示名。条件の検査は API（6.3）。一意にしない（6.6）
    name: text('name').notNull(),
    // 仮の値 {UUID}@member.invalid。Better Auth が必須にするため持つ（2.1）
    email: text('email').notNull().unique(),
    emailVerified: boolean('email_verified').notNull().default(false),
    image: text('image'),
    locale: text('locale', { enum: MEMBER_LOCALES }).notNull().default('ja'),
    defaultGuestVisible: boolean('default_guest_visible').notNull().default(true), // 8.2
    defaultLocationPrecision: text('default_location_precision', { enum: LOCATION_PRECISIONS })
      .notNull()
      .default(DEFAULT_LOCATION_PRECISION), // 8.4
    replyNotices: boolean('reply_notices').notNull().default(true), // 8.6
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('users_locale_check', sql`${t.locale} in (${sqlList(MEMBER_LOCALES)})`),
    check('users_default_location_precision_check', sql`${t.defaultLocationPrecision} in (${sqlList(LOCATION_PRECISIONS)})`),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    token: text('token').notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    // 常に null（2.1）。Better Auth の表の形に合わせて列だけ持つ
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
  },
  (t) => [index('sessions_user_id_idx').on(t.userId)],
);

export const accounts = pgTable(
  'accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // Google の sub（1.3）
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // 以下は常に null（2.1）。Better Auth の表の形に合わせて列だけ持つ
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
    scope: text('scope'),
    password: text('password'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // 1 つの Google アカウントに 1 人の会員（1.3）
    unique('accounts_provider_id_account_id_unique').on(t.providerId, t.accountId),
    index('accounts_user_id_idx').on(t.userId),
  ],
);

/** OAuth の state などの一時の値。Better Auth が使う */
export const verifications = pgTable(
  'verifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('verifications_identifier_idx').on(t.identifier)],
);
