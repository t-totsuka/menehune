// 出典表示のページ (9.1, 9.3)。未ログインでも開ける（ログイン状態は見ない、9.4）
import { AttributionView } from '../../components/legal/AttributionView';
import { pendingMetadata } from '../../components/shell/pending-metadata';
import { ATTRIBUTION_SECTIONS } from '../../content/attribution';

// 題名のひな形に画面の題名を入れる（関数の名前は 4.7 のものを使い回す。中身は画面の題名を出すだけ）
export const generateMetadata = () => pendingMetadata('screen.attribution.title');

export default function AttributionPage() {
  return <AttributionView sections={ATTRIBUTION_SECTIONS} />;
}
