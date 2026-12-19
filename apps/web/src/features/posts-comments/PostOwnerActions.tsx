'use client';
// 投稿者の操作（design.md の「PostOwnerActions」、2.1、3.1、3.2、3.9）。投稿の詳細の画面で、投稿者にだけ、編集の
// 画面への導線と削除のボタンを出す。削除は ConfirmDialog で確かめ（元に戻せないことを示す）、確かめたときだけ
// deletePost を呼ぶ。成功したら router.refresh() で画面を読み直し、削除済みの表示にする。失敗したら読み直さず、
// 投稿を表示したまま、dialog の外に失敗の文言を出す（onConfirm は投げずに終える）
import type { MessageKey } from '@menehune/i18n';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useT } from '../../platform/i18n-client';
import { deletePost } from './client-api';
import { ConfirmDialog } from './ConfirmDialog';
import styles from './PostOwnerActions.module.css';

export interface PostOwnerActionsProps {
  /** 投稿の id */
  postId: string;
}

/** 投稿の編集の画面の path */
export function postEditPath(id: string): string {
  return `/posts/${encodeURIComponent(id)}/edit`;
}

export function PostOwnerActions({ postId }: PostOwnerActionsProps) {
  const t = useT();
  const router = useRouter();
  const [failure, setFailure] = useState<MessageKey | null>(null);

  async function remove(): Promise<void> {
    const result = await deletePost(postId);
    if (result.ok) {
      setFailure(null);
      router.refresh();
      return;
    }
    // 削除の結果は欄の誤りにならないが、型の上では来うるので、削除の失敗の文言にする
    setFailure(result.kind === 'message' ? result.messageKey : 'post.error.delete-failed');
  }

  return (
    <div className="l-stack">
      {/* ConfirmDialog は <dialog> を描くので、<p> でなく <div> で包む */}
      <div className="l-cluster">
        <Link className="button" data-variant="secondary" href={postEditPath(postId)}>
          {t('screen.post-detail.edit')}
        </Link>
        <ConfirmDialog
          triggerLabel={t('screen.post-detail.delete')}
          title={t('post.delete.confirm-title')}
          body={t('post.delete.confirm-body')}
          confirmLabel={t('post.delete.confirm')}
          onConfirm={remove}
        />
      </div>
      {failure !== null && (
        <p className={styles.error} role="alert">
          {t(failure)}
        </p>
      )}
    </div>
  );
}
