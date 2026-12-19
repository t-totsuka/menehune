// 自分の投稿の画面（070 の design.md の「app/my-posts/page.tsx、MyPostsView」、9.1、9.11、9.12、9.13、10.8）。
// ログイン状態は getViewer で読む。未ログインなら、一覧を読まず、案内の 1 行と、ログインのあとにこの画面へ戻る導線
// だけを描く（9.12）。会員なら、題名（h1）と、投稿の一覧とお知らせの節（どちらも 1 ページ目はサーバの描画で並行して
// 読む）を MyPostsView で並べる。投稿の一覧の失敗は一覧の位置だけに（9.11）、お知らせの失敗はお知らせの節だけに出す（10.18）
import { pendingMetadata } from '../../components/shell/pending-metadata';
import { LoginRequiredNotice } from '../../features/auth-users';
import { loadMyPosts, loadNotices } from '../../features/posts-comments/load';
import { MyPostList } from '../../features/posts-comments/MyPostList';
import { MyPostsView } from '../../features/posts-comments/MyPostsView';
import { NoticeSection } from '../../features/posts-comments/NoticeSection';
import { getT } from '../../platform/i18n-server';
import { getViewer } from '../../platform/viewer';

export const generateMetadata = () => pendingMetadata('screen.my-posts.title');

const MY_POSTS_PATH = '/my-posts';

export default async function MyPostsPage() {
  const viewer = await getViewer();
  if (viewer.kind === 'guest') {
    return <LoginRequiredNotice titleKey="screen.my-posts.title" reasonKey="screen.my-posts.login-required" returnTo={MY_POSTS_PATH} />;
  }
  const [t, posts, notices] = await Promise.all([getT(), loadMyPosts(), loadNotices()]);
  return (
    <>
      <h1>{t('screen.my-posts.title')}</h1>
      <MyPostsView posts={<MyPostList result={posts} />} notices={<NoticeSection result={notices} />} />
    </>
  );
}
