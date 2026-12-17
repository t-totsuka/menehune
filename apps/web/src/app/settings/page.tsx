// 「設定」の画面（design.md の「SettingsPage」、5.5、6.1）。準備中のページを置き換えた。
// 会員は getMember で読む（要求ごとに 1 回）。未ログインなら、入力や操作の代わりに理由の 1 行と、ログインの
// あとにこの画面へ戻るリンクだけを描く（5.5、5.6）。会員の読み取りの失敗は例外のまま投げ、error.tsx の
// エラーの画面にする（design.md の Error Strategy）。テーマはヘッダーの切り替えと同じく Cookie から読む（7.3）
import { pendingMetadata } from '../../components/shell/pending-metadata';
import { LoginRequiredNotice } from '../../features/auth-users/LoginRequiredNotice';
import { SettingsView } from '../../features/auth-users/SettingsView';
import { getMember } from '../../platform/member';
import { getThemePreference } from '../../platform/preferences';

// 題名のひな形に画面の題名を入れる（関数の名前は 020 のものを使い回す。中身は画面の題名を出すだけ）
export const generateMetadata = () => pendingMetadata('screen.settings.title');

export default async function SettingsPage() {
  const [member, theme] = await Promise.all([getMember(), getThemePreference()]);
  if (member === null) {
    return <LoginRequiredNotice titleKey="screen.settings.title" reasonKey="screen.settings.login-required" returnTo="/settings" />;
  }
  return <SettingsView member={member} theme={theme} />;
}
