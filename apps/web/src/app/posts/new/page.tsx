// 投稿の作成の画面（design.md の「app/posts/new」、1.1、1.2、1.3、1.11、1.12）。
// 会員は getMember で読む（既定の公開範囲を初期値にするため。要求ごとに 1 回）。未ログインなら、入力欄の代わりに
// 案内の 1 行と、ログインのあとにこの画面へ戻る導線だけを描く（1.11）。会員の読み取りの失敗は例外のまま投げ、
// error.tsx のエラーの画面にする（設定の画面と同じ）。
// 対象日の初期値は ?date=（日の詳細の「投稿する」）で、範囲の外や正しくない値なら今日（JST）にする（1.3）。
// 080 の位置の欄は、オフで公開精度は会員の既定の位置の精度を初期値にし（080 の 1.2、2.2）、地図の設定（サーバの環境変数）を渡す
import { isAllowedTargetDate, todayInJst } from '@menehune/shared';
import { pendingMetadata } from '../../../components/shell/pending-metadata';
import { LoginRequiredNotice } from '../../../features/auth-users';
import { initialLocationValue } from '../../../features/post-location-weather';
import { loadMapConfig } from '../../../features/post-location-weather/map-config';
import { PostForm } from '../../../features/posts-comments/PostForm';
import { getMember } from '../../../platform/member';
import { getT } from '../../../platform/i18n-server';

interface NewPostPageProps {
  readonly searchParams: Promise<{ readonly [key: string]: string | string[] | undefined }>;
}

export const generateMetadata = () => pendingMetadata('screen.post-edit.create-title');

const NEW_POST_PATH = '/posts/new';

export default async function NewPostPage({ searchParams }: NewPostPageProps) {
  const [{ date }, member] = await Promise.all([searchParams, getMember()]);
  const today = todayInJst(new Date());
  // 範囲の中の 1 つの日付だけを使う（?date= が複数なら使わない）
  const requested = typeof date === 'string' && isAllowedTargetDate(date, today) ? date : null;
  if (member === null) {
    const returnTo = requested === null ? NEW_POST_PATH : `${NEW_POST_PATH}?${new URLSearchParams({ date: requested }).toString()}`;
    return <LoginRequiredNotice titleKey="screen.post-edit.create-title" reasonKey="screen.post-edit.login-required" returnTo={returnTo} />;
  }
  const t = await getT();
  return (
    <>
      <h1>{t('screen.post-edit.create-title')}</h1>
      <PostForm
        initial={{ targetDate: requested ?? today, body: '', guestVisible: member.settings.defaultGuestVisible }}
        initialLocation={initialLocationValue(member.settings.defaultLocationPrecision)}
        mapConfig={loadMapConfig()}
        today={today}
      />
    </>
  );
}
