'use client';
// コメントの位置（design.md の「CommentFocus」、7.15、10.9）。URL の hash が #comment-{id} なら、そのコメントへ
// 移り（scrollIntoView）、フォーカスを置き、目立たせるコメントの id を返す（描く側が data-targeted を付ける）。
// hash の変化（hashchange）にも応じる。送ったばかりのコメントのように、hash の時点でまだ描かれていないコメントは、
// ツリーが新しくなったとき（version が変わったとき）にもう一度探す。1 つの hash で移るのは 1 回だけにして、
// あとからツリーが読み直されても、利用者が動かしたフォーカスを奪わない
import { useEffect, useRef, useState } from 'react';

const HASH_PATTERN = /^#comment-([A-Za-z0-9-]+)$/;

/** コメントの要素の id（URL の hash の #comment-{id}） */
export function commentAnchorId(commentId: string): string {
  return `comment-${commentId}`;
}

/** hash がコメントの位置なら、そのコメントの id。ほかの形なら null */
export function commentIdFromHash(hash: string): string | null {
  return HASH_PATTERN.exec(hash)?.[1] ?? null;
}

/** コメントの位置へ移る。hash を変え、hashchange で useCommentTarget が応じる */
export function moveToComment(commentId: string): void {
  window.location.hash = commentAnchorId(commentId);
}

interface Target {
  readonly id: string | null;
  /** hash を読んだ回。同じ hash をもう一度読んだときも、移り直す */
  readonly seq: number;
}

/**
 * URL の hash のコメントへ移り、フォーカスを置く。目立たせるコメントの id を返す。
 * version にはツリーのデータを渡す（変わったら、まだ移れていない hash のコメントを探し直す）
 */
export function useCommentTarget(version: unknown): string | null {
  const [target, setTarget] = useState<Target>({ id: null, seq: 0 });
  // 移り終えた回（同じ回で 2 度は移らない）
  const doneRef = useRef(0);

  useEffect(() => {
    const read = () => setTarget((current) => ({ id: commentIdFromHash(window.location.hash), seq: current.seq + 1 }));
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);

  useEffect(() => {
    if (target.id === null || doneRef.current === target.seq) return;
    const element = document.getElementById(commentAnchorId(target.id));
    // まだ描かれていない（読み直しの途中）か、ないコメント。ツリーが新しくなったら探し直す
    if (element === null) return;
    doneRef.current = target.seq;
    element.scrollIntoView({ block: 'center' });
    element.focus({ preventScroll: true });
  }, [target, version]);

  return target.id;
}
