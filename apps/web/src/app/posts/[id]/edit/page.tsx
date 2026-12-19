// 投稿の編集の画面（design.md の「app/posts/[id]/edit」、2.1、2.7）。
// 未ログインなら、入力欄の代わりに案内の 1 行と、ログインのあとにこの画面へ戻る導線だけを描く。
// 投稿は詳細と同じ loadPostDetail で読み、本人の削除済みでない投稿（visible で isAuthor）だけを開く。
// 自分の一時非表示の投稿も visible で返るので開ける。存在しない、他人の、削除済みの投稿は見つからないページにする（2.7）。
// 読み取りの失敗（5xx、通信の失敗など）は、フォームを出さずに失敗の文言を出す。初期値は保存した値にする
import { todayInJst } from '@menehune/shared';
import { notFound } from 'next/navigation';
import { pendingMetadata } from '../../../../components/shell/pending-metadata';
import { LoginRequiredNotice } from '../../../../features/auth-users';
import { loadPostDetail } from '../../../../features/posts-comments/load';
import { PostForm } from '../../../../features/posts-comments/PostForm';
import { postEditPath } from '../../../../features/posts-comments/PostOwnerActions';
import { getT } from '../../../../platform/i18n-server';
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
  const [result, t] = await Promise.all([loadPostDetail(id), getT()]);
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
  return (
    <>
      <h1>{t('screen.post-edit.edit-title')}</h1>
      <PostForm
        postId={post.id}
        initial={{ targetDate: post.targetDate, body: post.body, guestVisible: post.guestVisible }}
        today={todayInJst(new Date())}
      />
    </>
  );
}
