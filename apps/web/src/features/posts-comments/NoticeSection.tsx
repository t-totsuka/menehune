'use client';
// お知らせの節（design.md の「NoticeSection」、10.8、10.11–10.13、10.16–10.18）。「自分の投稿」の画面の id="notices"
// の節（ヘッダーの「お知らせ」の導線の行き先）で、見出し（ページ送りのあとにフォーカスを受ける）と説明の 1 行を持つ。
// サーバの描画で読んだ 1 ページ目（loadNotices）を受け取り、新しい順の一覧とページ送りを出す。
// 未読があるときだけ「すべて既読にする」を出し、押して既読にできたら router.refresh() で読み直す。ヘッダーの件数と
// 1 ページ目はサーバの描画で新しくなり、2 ページ目から先は usePagedList が読み直す (10.13)。ボタンが消えて
// フォーカスが失われたら、節の見出しに移す。
// 受け取りがオフなら、その旨と設定への導線を出し、これまでのお知らせも出す (10.16)。
// 空 (10.17) と取得の失敗 (10.18) を出し分け、失敗はこの節の中だけに、お知らせの文言で出す
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import type { MessageKey } from '@menehune/i18n';
import { Pager } from '../../components/pager/Pager';
import type { Loaded } from '../../components/pager/types';
import { usePagedList } from '../../components/pager/use-paged-list';
import { useT } from '../../platform/i18n-client';
import { loadNoticesPage, markAllNoticesRead, type NoticesPage, type NoticeView } from './client-api';
import { NoticeItem } from './NoticeItem';
import styles from './NoticeSection.module.css';

/** お知らせの節の id（ヘッダーの導線は /my-posts#notices） */
export const NOTICES_SECTION_ID = 'notices';

const SETTINGS_PATH = '/settings';

export interface NoticeSectionProps {
  /** 1 ページ目の読み取りの結果 */
  result: Loaded<NoticesPage>;
}

export function NoticeSection({ result }: NoticeSectionProps) {
  const t = useT();
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  return (
    <section className="l-stack" id={NOTICES_SECTION_ID} aria-labelledby={headingId}>
      <h2 id={headingId} ref={headingRef} tabIndex={-1}>
        {t('notice.label')}
      </h2>
      <p className={styles.hint}>{t('screen.my-posts.notices-hint')}</p>
      {!result.ok ? (
        <p className={styles.error} role="alert">
          {t(result.messageKey)}
        </p>
      ) : (
        <Notices initial={result.data} headingRef={headingRef} />
      )}
    </section>
  );
}

interface NoticesProps {
  initial: NoticesPage;
  headingRef: RefObject<HTMLHeadingElement | null>;
}

/** 受け取りがオフの表示、「すべて既読にする」、一覧、ページ送り。2 ページ目からはブラウザで読む */
function Notices({ initial, headingRef }: NoticesProps) {
  const t = useT();
  const list = usePagedList<NoticeView>({ initial, load: loadNoticesPage, headingRef });
  // 「すべて既読にする」が通ったあと、読み直しでボタンが消えたら、フォーカスを見出しに移す（ボタンと一緒に失わないため）
  const markedAll = useRef(false);
  const hasUnread = initial.unread > 0;
  useEffect(() => {
    if (hasUnread || !markedAll.current) return;
    markedAll.current = false;
    const active = document.activeElement;
    if (active === null || active === document.body) headingRef.current?.focus();
  }, [hasUnread, headingRef]);
  return (
    <>
      {!initial.receiving && (
        <div className={styles.off}>
          <p>{t('notice.receiving-off')}</p>
          <p>
            <Link href={SETTINGS_PATH}>{t('notice.receiving-off-link')}</Link>
          </p>
        </div>
      )}
      {list.total === 0 ? (
        <p className={styles.empty}>{t('notice.empty')}</p>
      ) : (
        <>
          {hasUnread && <MarkAllRead onDone={() => (markedAll.current = true)} />}
          {list.status === 'error' && (
            <p className={styles.error} role="alert">
              {t('error.notices')}
            </p>
          )}
          <ul className={styles.list} aria-label={t('notice.list-label')} aria-busy={list.status === 'loading' ? true : undefined}>
            {list.items.map((notice) => (
              <NoticeItem key={notice.id} notice={notice} />
            ))}
          </ul>
          <Pager page={list.page} total={list.total} pageSize={initial.pageSize} onChange={list.goTo} label={t('pager.notices-label')} />
        </>
      )}
    </>
  );
}

/** 「すべて既読にする」。既読にできたら読み直し、できなければ失敗をボタンの下に出す (10.12, 10.13) */
function MarkAllRead({ onDone }: { onDone: () => void }) {
  const t = useT();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  const onClick = async () => {
    if (pending) return;
    setPending(true);
    setError(null);
    let failed: MessageKey | null = null;
    try {
      const res = await markAllNoticesRead();
      if (!res.ok) failed = res.kind === 'message' ? res.messageKey : 'notice.mark-all-read-failed';
    } catch {
      failed = 'notice.mark-all-read-failed';
    }
    setPending(false);
    if (failed !== null) {
      setError(failed);
      return;
    }
    onDone();
    router.refresh();
  };

  return (
    <div className={styles.actions}>
      <p>
        <button type="button" className="button" disabled={pending} onClick={() => void onClick()}>
          {t('notice.mark-all-read')}
        </button>
      </p>
      {error !== null && (
        <p className={styles.error} role="alert">
          {t(error)}
        </p>
      )}
    </div>
  );
}
