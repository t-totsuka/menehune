// 未ログインの案内の帯（design.md の「GuestNoticeBand」、7.4）。RootLayout がヘッダーの直下に置く。
// ログイン状態はサーバで読み、ログインのページかどうかは中身の部品が URL で決める
import { getViewer } from '../../platform/viewer';
import { GuestNoticeBandContent } from './GuestNoticeBandContent';

export async function GuestNoticeBand() {
  const viewer = await getViewer();
  return viewer.kind === 'guest' ? <GuestNoticeBandContent /> : null;
}
