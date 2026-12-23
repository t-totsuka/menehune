// 投稿の詳細の画面（design.md の「app/posts/[id]」、4.3、4.5、4.8、5.1、5.7）。
// generateMetadata とページの本体は、同じ loadPostDetail（React の cache）の結果を使う。題名に投稿者の表示名と
// 対象日を入れるのは visible のときだけで、会員だけ、一時非表示、削除済み、読み取りの失敗、存在しない投稿では
// 一般の題名（screen.post-detail.title）にする（4.5、5.7）。存在しない投稿は共通の見つからないページにする（4.8）。
// 状態ごとの表示は PostDetailView が持つ。見られる投稿では、コメントの節（CommentSection）を PostDetailView の
// comments に渡す。入力欄を出すかの判定に使うログイン状態は getViewer で読む（未ログインはツリーだけ、7.12）。
// 位置のある見られる投稿では、080 の「場所と空のようす」（PlaceAndSky、サーバ）を PostDetailView の afterColumns に渡す
// （080 の 5.1）。位置は応答の visible のときだけあるので、ほかの状態と位置のない投稿では渡さない（080 の 5.2、5.8）
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { pendingMetadata } from '../../../components/shell/pending-metadata';
import { loadMapConfig } from '../../../features/post-location-weather/map-config';
import { PlaceAndSky } from '../../../features/post-location-weather/PlaceAndSky';
import { CommentSection } from '../../../features/posts-comments/CommentSection';
import { loadPostDetail } from '../../../features/posts-comments/load';
import { PostDetailView } from '../../../features/posts-comments/PostDetailView';
import { getFormatDate, getT } from '../../../platform/i18n-server';
import { getViewer } from '../../../platform/viewer';

interface PostDetailPageProps {
  readonly params: Promise<{ readonly id: string }>;
}

export async function generateMetadata({ params }: PostDetailPageProps): Promise<Metadata> {
  const { id } = await params;
  const result = await loadPostDetail(id);
  if (result === null || !result.ok || result.data.status !== 'visible') {
    return pendingMetadata('screen.post-detail.title');
  }
  const { post } = result.data;
  const [t, formatDate] = await Promise.all([getT(), getFormatDate()]);
  return { title: t('screen.post-detail.page-title', { name: post.authorName, date: formatDate(post.targetDate, 'date-long') }) };
}

export default async function PostDetailPage({ params }: PostDetailPageProps) {
  const { id } = await params;
  const result = await loadPostDetail(id);
  if (result === null) notFound();
  if (!result.ok || result.data.status !== 'visible') return <PostDetailView postId={id} result={result} />;
  const detail = result.data;
  const viewer = await getViewer();
  const comments = (
    <CommentSection
      postId={detail.post.id}
      comments={detail.comments}
      isMember={viewer.kind === 'member'}
      canComment={detail.canComment}
      commentLimitReached={detail.commentLimitReached}
      hiddenForOthers={detail.hiddenForOthers}
    />
  );
  const afterColumns =
    detail.location === null ? undefined : (
      <PlaceAndSky location={detail.location} targetDate={detail.post.targetDate} mapConfig={loadMapConfig()} />
    );
  return <PostDetailView postId={id} result={result} comments={comments} afterColumns={afterColumns} />;
}
