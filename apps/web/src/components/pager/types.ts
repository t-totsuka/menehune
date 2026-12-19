// ページ送りが使う型（design.md「Pager と usePagedList」「PostsLoaders」）。
// API の Page<T> と同じ形を、ここで構造の型として持つ（Web は API のソースを読まない）。
// Loaded<T> は PostsLoaders（features/posts-comments/load.ts）の読み取りの結果と同じ形で、
// 依存の向き（components/pager → features）を守るため、ここに置いて features から使う
import type { MessageKey } from '@menehune/i18n';

/** ページに分けた一覧（API の Page<T>） */
export interface Page<T> {
  readonly items: readonly T[];
  readonly total: number;
  /** 1 から */
  readonly page: number;
  readonly pageSize: number;
}

/** 読み取りの結果。失敗は文言のキーにする */
export type Loaded<T> = { readonly ok: true; readonly data: T } | { readonly ok: false; readonly messageKey: MessageKey };
