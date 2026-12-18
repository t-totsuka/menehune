// MemberStore（design.md「MemberStore」）：会員の読み取り、設定と言語の保存、退会。
// 会員は users と Google のアカウントを 1 つの問い合わせで読み、sub が管理者の一覧にあるかで isAdmin を決める（列は持たない。9.1〜9.3）。
// 読み取りの結果に sub を含めない（2.6）。退会は 1 つのトランザクションで退会の処理を順に呼んでから users の行を消す（10.3〜10.6、10.9）
import { accounts, and, eq, users, type Db, type DbTransaction } from '@menehune/db';
import type { Locale } from '@menehune/i18n';
import type { LocationPrecision } from '@menehune/shared';
import type { Logger } from '../http/logger';

/** 管理者の判定に使うアカウント（Google のログインと同じ providerId） */
const GOOGLE_PROVIDER_ID = 'google';

export interface MemberSettings {
  /** true：ログインしていない人にも公開する */
  defaultGuestVisible: boolean;
  defaultLocationPrecision: LocationPrecision;
  replyNotices: boolean;
}

/** 後続の spec が c.var.member で読む会員（8.8）。sub は含めない（2.6） */
export interface Member {
  /** users.id（uuid） */
  id: string;
  displayName: string;
  isAdmin: boolean;
  locale: Locale;
  settings: MemberSettings;
}

export interface SettingsInput extends MemberSettings {
  /** checkDisplayName を通した値（6.3） */
  displayName: string;
}

/** 退会のトランザクションの中で、users の行を消す前に呼ばれる。投げると退会全体が戻る（10.4、10.5、10.9） */
export type WithdrawalStep = (tx: DbTransaction, memberId: string) => Promise<void>;

export interface MemberStore {
  find(userId: string): Promise<Member | null>;
  /** 行がなければ null */
  saveSettings(userId: string, input: SettingsInput): Promise<Member | null>;
  /** 行がなければ false */
  saveLocale(userId: string, locale: Locale): Promise<boolean>;
  withdraw(userId: string): Promise<void>;
}

export interface MemberStoreOptions {
  /** 管理者の Google の sub の一覧。読み取りのたびに比べる（9.2、9.3） */
  adminSubs: ReadonlySet<string>;
  /** 本 spec では空。後続の spec（posts-comments）が足す */
  withdrawalSteps: readonly WithdrawalStep[];
  /** 退会を会員の ID だけを付けて記録する（design.md「Monitoring」） */
  logger: Logger;
}

export function createMemberStore(db: Db, options: MemberStoreOptions): MemberStore {
  const { adminSubs, withdrawalSteps, logger } = options;

  async function find(userId: string): Promise<Member | null> {
    // users と Google のアカウントを 1 回で読む。sub は isAdmin の判定にだけ使い、返さない
    const [row] = await db
      .select({
        id: users.id,
        displayName: users.name,
        locale: users.locale,
        defaultGuestVisible: users.defaultGuestVisible,
        defaultLocationPrecision: users.defaultLocationPrecision,
        replyNotices: users.replyNotices,
        googleSub: accounts.accountId,
      })
      .from(users)
      .leftJoin(accounts, and(eq(accounts.userId, users.id), eq(accounts.providerId, GOOGLE_PROVIDER_ID)))
      .where(eq(users.id, userId))
      .limit(1);
    if (!row) return null;
    return {
      id: row.id,
      displayName: row.displayName,
      isAdmin: row.googleSub !== null && adminSubs.has(row.googleSub),
      locale: row.locale,
      settings: {
        defaultGuestVisible: row.defaultGuestVisible,
        defaultLocationPrecision: row.defaultLocationPrecision,
        replyNotices: row.replyNotices,
      },
    };
  }

  return {
    find,

    async saveSettings(userId, input) {
      // 本人の行だけを変える（userId はセッションから）
      const updated = await db
        .update(users)
        .set({
          name: input.displayName,
          defaultGuestVisible: input.defaultGuestVisible,
          defaultLocationPrecision: input.defaultLocationPrecision,
          replyNotices: input.replyNotices,
          updatedAt: new Date(),
        })
        .where(eq(users.id, userId))
        .returning({ id: users.id });
      if (updated.length === 0) return null;
      return find(userId);
    },

    async saveLocale(userId, locale) {
      const updated = await db.update(users).set({ locale, updatedAt: new Date() }).where(eq(users.id, userId)).returning({ id: users.id });
      return updated.length > 0;
    },

    async withdraw(userId) {
      // 退会の処理を順に呼んでから users の行を消す。sessions と accounts は ON DELETE CASCADE で消える（10.6）。
      // どれかが投げればトランザクション全体が戻り、何も消えない（10.9）
      await db.transaction(async (tx) => {
        for (const step of withdrawalSteps) await step(tx, userId);
        await tx.delete(users).where(eq(users.id, userId));
      });
      logger.info('member withdrawn', { memberId: userId });
    },
  };
}
