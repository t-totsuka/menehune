// プライバシーポリシーのページ (9.2, 9.3)。未ログインでも開ける（ログイン状態は見ない、9.4）
import { PrivacyView } from '../../components/legal/PrivacyView';
import { pendingMetadata } from '../../components/shell/pending-metadata';
import { PRIVACY_SECTIONS } from '../../content/privacy';

// 題名のひな形に画面の題名を入れる（関数の名前は 4.7 のものを使い回す。中身は画面の題名を出すだけ）
export const generateMetadata = () => pendingMetadata('screen.privacy.title');

export default function PrivacyPage() {
  return <PrivacyView sections={PRIVACY_SECTIONS} />;
}
