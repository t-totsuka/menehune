// 表示の判定（design.md「Visibility」）。投稿とコメントを閲覧者に見せてよいかを決める、ただ 1 つの場所。
// 同じ規則を 2 つの形で持つ。どちらも同じ fixture のテストで確かめる（visibility.fixture.ts）。
//   - 行の分類（classifyPost、isCommentShown、isPostNoticeable）：詳細と、個別の判定に使う
//   - SQL の条件（visiblePostsCondition、shownCommentsCondition、noticeablePostsCondition、undeletedPostsCondition）：一覧と件数の WHERE に使う
// 規則：
//   - 削除済み → だれにも見せない（3.3、3.4）
//   - 一時非表示 → 投稿者にだけ見せる（13.1、13.2）。印が外れたら、もとの公開範囲に戻る（13.5）
//   - 会員だけに公開 → 会員にだけ見せる（4.1、4.2）
// 投稿者本人の一覧（自分の投稿）は、この判定を通さずに本人の行をすべて返し、状態の文字を postStatus で付ける（9.2）
import { and, comments, eq, isNull, or, posts, type SQL } from '@menehune/db';

/** 閲覧者：未ログインか、会員か */
export type Viewer = { kind: 'guest' } | { kind: 'member'; memberId: string };

export interface PostVisibilityRow {
  authorId: string | null;
  guestVisible: boolean;
  deletedAt: Date | null;
  hiddenAt: Date | null;
}

/** 詳細で返す状態。visible 以外では本文、投稿者、対象日、コメントを返さない（4.5） */
export type PostAccess = 'visible' | 'members-only' | 'hidden' | 'deleted';

function isAuthor(row: PostVisibilityRow, viewer: Viewer): boolean {
  return viewer.kind === 'member' && row.authorId !== null && row.authorId === viewer.memberId;
}

/**
 * 投稿の行と閲覧者から、詳細の状態を決める。
 * 優先の順：削除済み → 投稿者でない人への一時非表示 → 未ログインの人への会員だけに公開 → 見られる。
 * 一時非表示の自分の投稿は visible にする（その旨は、詳細の応答の hiddenForOthers で示す。13.2）
 */
export function classifyPost(row: PostVisibilityRow, viewer: Viewer): PostAccess {
  if (row.deletedAt !== null) return 'deleted';
  if (row.hiddenAt !== null && !isAuthor(row, viewer)) return 'hidden';
  if (!row.guestVisible && viewer.kind === 'guest') return 'members-only';
  return 'visible';
}

/** 1 つ以上の条件をすべて満たす条件（and は引数がないときの undefined を型に含むため、ここで SQL にそろえる） */
function allOf(first: SQL, ...rest: SQL[]): SQL {
  return and(first, ...rest) ?? first;
}

/**
 * 一覧と件数の WHERE に使う条件。classifyPost で visible になる行だけを選ぶ。
 * 除くもの：削除済み、他人の一時非表示、未ログインの人に対する会員だけに公開の投稿（4.6、4.7、6.6、13.1）
 */
export function visiblePostsCondition(viewer: Viewer): SQL {
  const notDeleted = undeletedPostsCondition();
  if (viewer.kind === 'guest') {
    // 未ログインの人は投稿者本人になりえないので、一時非表示はすべて除く
    return allOf(notDeleted, isNull(posts.hiddenAt), eq(posts.guestVisible, true));
  }
  // 投稿者が null の行は、eq が null になり、一時非表示なら選ばれない（classifyPost と同じ）
  const shownToMember = or(isNull(posts.hiddenAt), eq(posts.authorId, viewer.memberId)) ?? isNull(posts.hiddenAt);
  return allOf(notDeleted, shownToMember);
}

/** 自分の投稿の一覧の状態の文字（9.5、9.7） */
export type PostStatus = 'public' | 'members-only' | 'hidden' | 'deleted';

/**
 * 自分の投稿の一覧に出す状態を 1 つ決める。
 * 優先の順：削除済み → 一時非表示 → 会員だけに公開 → 公開中。
 * 削除済みは、一時非表示や公開範囲より強い状態なので先に置く（削除済みの投稿はだれにも見せず、印の有無に意味がない）。
 * 一時非表示は、公開範囲に関係なくほかの人に見えない状態なので、公開範囲より先に置く。
 * 一時非表示と削除済みは文字で、公開中と会員だけは記号で示す（9.7）
 */
export function postStatus(row: PostVisibilityRow): PostStatus {
  if (row.deletedAt !== null) return 'deleted';
  if (row.hiddenAt !== null) return 'hidden';
  return row.guestVisible ? 'public' : 'members-only';
}

/** コメントの本文と書いた人を見せてよいか（削除済みと一時非表示は見せない。8.4、13.4） */
export function isCommentShown(row: { deletedAt: Date | null; hiddenAt: Date | null }): boolean {
  return row.deletedAt === null && row.hiddenAt === null;
}

/** isCommentShown の SQL の形。一覧と件数の WHERE に使う（comments を問い合わせに含めること） */
export function shownCommentsCondition(): SQL {
  return allOf(isNull(comments.deletedAt), isNull(comments.hiddenAt));
}

/**
 * 投稿についてのお知らせを、一覧と件数に出してよいか（10.15）。
 * visiblePostsCondition とちがい、一時非表示の投稿は、投稿者本人あてでも除く。
 * 詳細では、投稿者は一時非表示の自分の投稿を見られる（13.2）が、お知らせからはその投稿へ導かない。
 * 会員だけに公開の投稿は除かない（お知らせを受け取るのは会員だけのため）
 */
export function isPostNoticeable(row: { deletedAt: Date | null; hiddenAt: Date | null }): boolean {
  return row.deletedAt === null && row.hiddenAt === null;
}

/**
 * 削除済みでない投稿の条件（posts を問い合わせに含めること）。一時非表示と公開範囲は見ない。
 * 080 の天気のやり直しで、削除済みの投稿の天気を取りにいかないために使う（080 の 10.3）
 */
export function undeletedPostsCondition(): SQL {
  return isNull(posts.deletedAt);
}

/** isPostNoticeable の SQL の形（posts を問い合わせに含めること） */
export function noticeablePostsCondition(): SQL {
  return allOf(isNull(posts.deletedAt), isNull(posts.hiddenAt));
}
