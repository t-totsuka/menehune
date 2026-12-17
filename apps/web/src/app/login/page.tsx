// 「ログイン」の画面（design.md の「LoginView」、1.1、1.6–1.10、2.3）。準備中のページを置き換えた。
// クエリの next（戻り先）と error（Google からの戻りの結果）を読み、会員かどうかで描き分ける。
// 会員の読み取りは差し込み口の getViewer を使う（失敗と打ち切りは未ログインにして、ボタンを描く。5.7）。
// 未ログインの案内の帯は、既存の GuestNoticeBandContent が /login で出さない（1.9）
import { pendingMetadata } from '../../components/shell/pending-metadata';
import { loginResultFromError } from '../../features/auth-users/login-result';
import { LoginView } from '../../features/auth-users/LoginView';
import { getViewer } from '../../platform/viewer';

// 題名のひな形に画面の題名を入れる（関数の名前は 020 のものを使い回す。中身は画面の題名を出すだけ）
export const generateMetadata = () => pendingMetadata('screen.login.title');

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | null {
  return (Array.isArray(value) ? value[0] : value) ?? null;
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const query = await searchParams;
  const viewer = await getViewer();
  return (
    <LoginView
      member={viewer.kind === 'member' ? { displayName: viewer.displayName } : null}
      returnTo={first(query.next)}
      result={loginResultFromError(query.error)}
    />
  );
}
