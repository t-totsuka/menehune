// 自分の投稿の画面（070 の design.md の「app/my-posts/page.tsx、MyPostsView」、9.1、9.11、9.12、9.13）。
// ログイン状態は getViewer で読む。未ログインなら、一覧を読まず、案内の 1 行と、ログインのあとにこの画面へ戻る導線
// だけを描く（9.12）。会員なら、題名（h1）と、投稿の一覧（1 ページ目はサーバの描画で読む）とお知らせの節を
// MyPostsView で並べる。投稿の一覧の失敗は、一覧の位置だけに出す（9.11）
import { pendingMetadata } from '../../components/shell/pending-metadata';
import { LoginRequiredNotice } from '../../features/auth-users';
import { loadMyPosts } from '../../features/posts-comments/load';
import { MyPostList } from '../../features/posts-comments/MyPostList';
import { MyPostsView } from '../../features/posts-comments/MyPostsView';
import { getT } from '../../platform/i18n-server';
import { getViewer } from '../../platform/viewer';

export const generateMetadata = () => pendingMetadata('screen.my-posts.title');

const MY_POSTS_PATH = '/my-posts';

export default async function MyPostsPage() {
  const viewer = await getViewer();
  if (viewer.kind === 'guest') {
    return <LoginRequiredNotice titleKey="screen.my-posts.title" reasonKey="screen.my-posts.login-required" returnTo={MY_POSTS_PATH} />;
  }
  const [t, posts] = await Promise.all([getT(), loadMyPosts()]);
  return (
    <>
      <h1>{t('screen.my-posts.title')}</h1>
      <MyPostsView posts={<MyPostList result={posts} />} />
    </>
  );
}
