// メインメニューの項目と、URL から現在の項目を決める処理（design.md の「Shell の部品」、7.1、7.2、7.6）。
// 順と文言のキーはモック集（mockups/assets/js/components/shell.js の NAV_ITEMS）と同じ
import type { MessageKey } from '@menehune/i18n';

export type NavItemId = 'calendar' | 'astro-events' | 'star-chart' | 'my-posts' | 'admin';

export interface NavItem {
  id: NavItemId;
  href: `/${string}`;
  labelKey: MessageKey;
}

const NAV_ITEMS: readonly NavItem[] = [
  { id: 'calendar', href: '/calendar', labelKey: 'nav.calendar' },
  { id: 'astro-events', href: '/astro-events', labelKey: 'nav.astro-events' },
  { id: 'star-chart', href: '/star-chart', labelKey: 'nav.star-chart' },
  { id: 'my-posts', href: '/my-posts', labelKey: 'nav.my-posts' },
];

const ADMIN_ITEM: NavItem = { id: 'admin', href: '/admin', labelKey: 'nav.admin' };

/** 管理者なら最後に「管理」を足す (7.6) */
export function navItems({ isAdmin }: { isAdmin: boolean }): readonly NavItem[] {
  return isAdmin ? [...NAV_ITEMS, ADMIN_ITEM] : NAV_ITEMS;
}

/** URL の最初の区切りが項目の URL と同じなら、その項目（例：/calendar/2026-12 はカレンダー） */
export function currentNavItem(pathname: string): NavItemId | undefined {
  const first = `/${pathname.split('/')[1] ?? ''}`;
  return [...NAV_ITEMS, ADMIN_ITEM].find((item) => item.href === first)?.id;
}
