// 天文現象の一覧の画面（design.md「AstroEventsPage」）(6.1, 6.8, 6.9)。
// 日本時間の今月の 1 日から月末までを全種類でサーバで読み込み、絞り込みを開いた EventList に渡す。
// 認証を見ない（未ログインでもすべてを出す、6.8）。構造はモック集の screens/astro-events.html に合わせる
import { pendingMetadata } from '../../components/shell/pending-metadata';
import { monthRange, todayInTokyo } from '../../features/astronomy-events/dates';
import { EventList } from '../../features/astronomy-events/EventList';
import { loadEvents } from '../../features/astronomy-events/load';
import { getT } from '../../platform/i18n-server';

// 題名のひな形に画面の題名を入れる（関数の名前は 020 のものを使い回す。中身は画面の題名を出すだけ）
export const generateMetadata = () => pendingMetadata('screen.astro-events.title');

const LIST_HEADING_ID = 'astro-events-list';

export default async function AstroEventsPage() {
  const t = await getT();
  const today = todayInTokyo();
  const { from, to } = monthRange(today);
  // 種類は省いてすべてにする（空の配列は送らない。Implementation Notes 4.2）
  const initial = await loadEvents({ from, to });
  return (
    <>
      <h1>{t('screen.astro-events.title')}</h1>
      <p>{t('screen.astro-events.lead')}</p>
      <section className="l-stack" aria-labelledby={LIST_HEADING_ID}>
        <h2 id={LIST_HEADING_ID}>{t('screen.astro-events.list')}</h2>
        <EventList initial={initial} initialFrom={from} initialTo={to} today={today} filters="open" headingId={LIST_HEADING_ID} />
      </section>
    </>
  );
}
