'use client';
// セッションの延長（design.md の「SessionKeeper」、3.2）。共通レイアウトが置き、会員のとき、描画とページの移動のたびに
// ブラウザから GET /api/me/session（同じ origin を Next.js の rewrites が API に転送する）を呼ぶ。API は updateAge を
// 過ぎていればセッションの期限と Cookie の Max-Age を延ばす（SSR の読み取りは Set-Cookie をブラウザに返せないため、
// 延長はここでだけ行う）。失敗は無視する（延長できなくても、ページの表示は変えない）。何も描かない
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { getBrowserApiClient } from '../../platform/api-client';

async function extendSession(): Promise<void> {
  try {
    await getBrowserApiClient().api.me.session.$get();
  } catch {
    // 延長の失敗は無視する（次の描画かページの移動で、また呼ぶ）
  }
}

export interface SessionKeeperProps {
  /** サーバで読んだログイン状態。会員でなければ何も呼ばない */
  isMember: boolean;
}

export function SessionKeeper({ isMember }: SessionKeeperProps) {
  const pathname = usePathname();
  useEffect(() => {
    if (isMember) void extendSession();
  }, [isMember, pathname]);
  return null;
}
