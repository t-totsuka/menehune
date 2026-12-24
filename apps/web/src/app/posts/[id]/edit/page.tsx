// 投稿の編集の画面（design.md の「app/posts/[id]/edit」、2.1、2.7）。
// 未ログインなら、入力欄の代わりに案内の 1 行と、ログインのあとにこの画面へ戻る導線だけを描く。
// 投稿は詳細と同じ loadPostDetail で読み、本人の削除済みでない投稿（visible で isAuthor）だけを開く。
// 自分の一時非表示の投稿も visible で返るので開ける。存在しない、他人の、削除済みの投稿は見つからないページにする（2.7）。
// 読み取りの失敗（5xx、通信の失敗など）は、フォームを出さずに失敗の文言を出す。初期値は保存した値にする。
// 080 の位置の欄は、位置があれば本人の詳細の own（保存した地点と精度）でオンにし（080 の 1.11）、なければオフで
// 会員の既定の位置の精度にする（080 の 2.2。会員の設定を読めなければ共有の既定の精度）。地図の設定も渡す
import { DEFAULT_LOCATION_PRECISION, todayInJst } from '@menehune/shared';
import { notFound } from 'next/navigation';
import { pendingMetadata } from '../../../../components/shell/pending-metadata';
import { LoginRequiredNotice } from '../../../../features/auth-users';
import { initialLocationValue } from '../../../../features/post-location-weather';
import { loadMapConfig } from '../../../../features/post-location-weather/map-config';
import { loadPostDetail } from '../../../../features/posts-comments/load';
import { PostForm } from '../../../../features/posts-comments/PostForm';
import { postEditPath } from '../../../../features/posts-comments/PostOwnerActions';
import { getT } from '../../../../platform/i18n-server';
import { getMember } from '../../../../platform/member';
import { getViewer } from '../../../../platform/viewer';
import styles from './page.module.css';

interface EditPostPageProps {
  readonly params: Promise<{ readonly id: string }>;
}

export const generateMetadata = () => pendingMetadata('screen.post-edit.edit-title');

export default async function EditPostPage({ params }: EditPostPageProps) {
  const { id } = await params;
  const viewer = await getViewer();
  if (viewer.kind === 'guest') {
    return <LoginRequiredNotice titleKey="screen.post-edit.edit-title" reasonKey="screen.post-edit.login-required" returnTo={postEditPath(id)} />;
  }
  // 会員の設定の読み取りの失敗では、フォームを止めずに共有の既定の精度にする
  const [result, t, member] = await Promise.all([loadPostDetail(id), getT(), getMember().catch(() => null)]);
  if (result === null) notFound();
  if (!result.ok) {
    return (
      <>
        <h1>{t('screen.post-edit.edit-title')}</h1>
        <p className={styles.error} role="alert">
          {t(result.messageKey)}
        </p>
      </>
    );
  }
  const detail = result.data;
  if (detail.status !== 'visible' || !detail.isAuthor) notFound();
  const { post } = detail;
  const defaultPrecision = member?.settings.defaultLocationPrecision ?? DEFAULT_LOCATION_PRECISION;
  return (
    <>
      <h1>{t('screen.post-edit.edit-title')}</h1>
      <PostForm
        postId={post.id}
        initial={{ targetDate: post.targetDate, body: post.body, guestVisible: post.guestVisible }}
        initialLocation={initialLocationValue(defaultPrecision, detail.location?.own)}
        mapConfig={loadMapConfig()}
        today={todayInJst(new Date())}
      />
    </>
  );
}
