// 日の詳細の画面（design.md「DayDetailPage」）(8.1–8.7, 10.1, 10.2, 10.4, 12.2)。
// URL の日付が YYYY-MM-DD の実在する日付で対象期間（1900-01-01〜2100-12-31）の中でなければ、見つからないページにする（8.6）。
// 見出しは日付（date-long）で、その日を含む月の月のカレンダーへ戻るリンクを置く（8.1, 8.5）。
// 「暦」の下に注記、暦の要約、030 のその日の天文現象（現象のない日は見出しごと出ない）を（8.2, 8.3）、
// 日月の出没の見出しの下に 030 の出没の部品（4 行、図なし）を置く（8.4）。暦の取得の失敗は「暦」の場所に
// 030 の LoadError を出す（429 の案内を含む。12.2）。暦と出没は 1 つの section にまとめ、その後に 070 の投稿の列
// （DayPosts、070 の 6.2–6.9）を置く。960px 以上では、暦と出没を左の狭い列、投稿を右の広い列にする（DOM の順は
// 狭い幅の 1 列の順のまま）。構造はモック集の screens/day-detail.html に合わせる。暦と出没は認証を見ない（未ログインでも
// 表示する。8.7）。ログイン状態は「投稿する」の導線だけに使う（getViewer は失敗を未ログインにする）
import { todayInJst } from '@menehune/shared';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { pendingMetadata } from '../../../components/shell/pending-metadata';
import { AlmanacNotes } from '../../../features/almanac-calendar/AlmanacNotes';
import { AlmanacSummary } from '../../../features/almanac-calendar/AlmanacSummary';
import { loadAlmanac } from '../../../features/almanac-calendar/load';
import { isAlmanacDate } from '../../../features/almanac-calendar/month';
import { DayEventsSection, LoadError, RiseSetSection } from '../../../features/astronomy-events';
import { DayPosts } from '../../../features/posts-comments/DayPosts';
import { loadDayPosts } from '../../../features/posts-comments/load';
import { getServerApiClient } from '../../../platform/api-client-server';
import { getFormatDate, getT } from '../../../platform/i18n-server';
import { getViewer } from '../../../platform/viewer';
import styles from './page.module.css';

// 題名のひな形に画面の題名を入れる（関数の名前は 020 のものを使い回す。中身は画面の題名を出すだけ）
export const generateMetadata = () => pendingMetadata('screen.day-detail.title');

const ALMANAC_HEADING_ID = 'day-almanac';
const RISE_SET_HEADING_ID = 'day-rise-set';

interface DayDetailPageProps {
  readonly params: Promise<{ readonly date: string }>;
}

export default async function DayDetailPage({ params }: DayDetailPageProps) {
  const { date } = await params;
  if (!isAlmanacDate(date)) notFound();
  const [t, formatDate, client, viewer, posts] = await Promise.all([
    getT(),
    getFormatDate(),
    getServerApiClient(),
    getViewer(),
    loadDayPosts(date),
  ]);
  const almanac = await loadAlmanac(client, date, date);
  const day = almanac.ok ? almanac.data.days[0] : undefined;
  return (
    <div className={styles.day}>
      <h1>{formatDate(date, 'date-long')}</h1>
      <p>
        <Link href={`/calendar?month=${date.slice(0, 7)}`}>{t('screen.day-detail.back-to-calendar')}</Link>
      </p>
      <section className={`l-stack ${styles.side}`}>
        <section className="l-stack" aria-labelledby={ALMANAC_HEADING_ID}>
          <h2 id={ALMANAC_HEADING_ID}>{t('screen.day-detail.almanac')}</h2>
          {!almanac.ok ? (
            <LoadError messageKey={almanac.messageKey} />
          ) : (
            day !== undefined && (
              <>
                <AlmanacNotes accuracy={almanac.data.accuracy} days={[day]} />
                <AlmanacSummary day={day} />
              </>
            )
          )}
          <DayEventsSection date={date} heading={<h3>{t('almanac.events')}</h3>} />
        </section>
        <section className="l-stack" aria-labelledby={RISE_SET_HEADING_ID}>
          <h2 id={RISE_SET_HEADING_ID}>{t('screen.day-detail.rise-set')}</h2>
          <RiseSetSection date={date} />
        </section>
      </section>
      <DayPosts date={date} today={todayInJst(new Date())} isMember={viewer.kind === 'member'} result={posts} className={styles.posts} />
    </div>
  );
}
