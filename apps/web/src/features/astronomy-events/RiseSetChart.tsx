'use client';
// 日月の出没の 0〜24 時の図（design.md「RiseSetChart」）(7.3, 9.4)。構造とクラスの意味はモック集の mk-rise-set の
// chart（mk-rise-set-chart：枠、6 時ごとの目盛り、太陽と月の 2 行、行の名前の文字）に合わせる。
// 太陽と月は行の位置と文字の名前で分け、色だけに頼らない。図の中身は role="img" の aria-label に、
// 4 つの時刻を文字で並べて読み上げられるようにする（almanac.riseset-chart.describe）。
// 地平線の上にある区間は、出と入りの時刻と aboveHorizonAtStart から作る（モック集は aboveHorizonAtStart を持たない）。
// RiseSetTimes（Client と Server の部品の中）から使うので、文言は useT で引く
import type { BodyRiseSet } from '@menehune/astro-core/contract';
import type { MessageKey, Translator } from '@menehune/i18n';
import { useFormatDate, useT, type FormatDate } from '../../platform/i18n-client';
import styles from './RiseSet.module.css';

/** 出没の部品に要る項目（API の RiseSetResponse と RiseSetDay の共通の形） */
export interface RiseSetSource {
  /** IANA のタイムゾーン名。時刻はこのタイムゾーンで出す */
  readonly timeZone: string;
  readonly sun: BodyRiseSet;
  readonly moon: BodyRiseSet;
}

export type RiseSetItem = 'sunrise' | 'sunset' | 'moonrise' | 'moonset';
export type RiseSetBody = 'sun' | 'moon';

/** 4 行の並び（日の出、日の入り、月の出、月の入り）と辞書のキー (7.2) */
export const RISE_SET_ITEMS: readonly { readonly item: RiseSetItem; readonly body: RiseSetBody; readonly event: 'rise' | 'set'; readonly labelKey: MessageKey }[] = [
  { item: 'sunrise', body: 'sun', event: 'rise', labelKey: 'astro.riseset.sunrise' },
  { item: 'sunset', body: 'sun', event: 'set', labelKey: 'astro.riseset.sunset' },
  { item: 'moonrise', body: 'moon', event: 'rise', labelKey: 'astro.riseset.moonrise' },
  { item: 'moonset', body: 'moon', event: 'set', labelKey: 'astro.riseset.moonset' },
];

/** 項目の時刻（UTC の ISO）。起こらないときは null */
export function riseSetAt(source: RiseSetSource, entry: (typeof RISE_SET_ITEMS)[number]): string | null {
  return source[entry.body][entry.event];
}

/** 項目の時刻の文（分まで。日本時間以外はタイムゾーンを添える）。起こらないときは almanac.riseset-none (7.2, 9.4) */
export function riseSetTimeText(at: string | null, timeZone: string, t: Translator, formatDate: FormatDate): string {
  return at === null ? t('almanac.riseset-none') : formatDate(at, 'time', timeZone);
}

const MINUTES_PER_DAY = 24 * 60;

/** タイムゾーンの壁時計の 0 時からの分（秒は切り捨て。API の時刻は分に丸めてある） */
function minutesOfDay(at: string, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(at));
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? 0);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? 0);
  return hour * 60 + minute;
}

/**
 * 天体が地平線の上にある区間（0 時からの分の [始め, 終わり]）(7.3)。
 * 出は区間を始め、入りは区間を終える。日の始まりの状態は、出か入りがあれば早いほうから決め
 * （先に入りが来るなら上にあった）、どちらもなければ aboveHorizonAtStart で決める
 * （一日中上にある、または一日中下にある）。長さ 0 の区間は出さない
 */
export function aboveHorizonIntervals(body: BodyRiseSet, timeZone: string): [number, number][] {
  const events: { readonly minute: number; readonly kind: 'rise' | 'set' }[] = [];
  if (body.rise !== null) events.push({ minute: minutesOfDay(body.rise, timeZone), kind: 'rise' });
  if (body.set !== null) events.push({ minute: minutesOfDay(body.set, timeZone), kind: 'set' });
  events.sort((a, b) => a.minute - b.minute);
  const first = events[0];
  let start: number | null = (first === undefined ? body.aboveHorizonAtStart : first.kind === 'set') ? 0 : null;
  const intervals: [number, number][] = [];
  const close = (end: number): void => {
    if (start !== null && end > start) intervals.push([start, end]);
    start = null;
  };
  for (const { minute, kind } of events) {
    if (kind === 'rise') {
      if (start === null) start = minute;
    } else {
      close(minute);
    }
  }
  close(MINUTES_PER_DAY);
  return intervals;
}

/** 図の形（viewBox の単位。モック集の CHART と同じ）：名前の欄、24 時間の枠、2 行、目盛り */
const CHART = {
  width: 300,
  height: 74,
  labelEnd: 38,
  trackX: 44,
  trackW: 248,
  rows: { sun: 8, moon: 30 },
  rowH: 14,
  trackY: 4,
  trackH: 44,
  tickY: 66,
  fontSize: 10,
} as const;

const HOURS = [0, 6, 12, 18, 24] as const;
const BODIES: readonly RiseSetBody[] = ['sun', 'moon'];

const fmt = (value: number): string => String(Math.round(value * 100) / 100);
const xOf = (minutes: number): number => CHART.trackX + (CHART.trackW * minutes) / MINUTES_PER_DAY;

export interface RiseSetChartProps {
  readonly riseSet: RiseSetSource;
}

export function RiseSetChart({ riseSet }: RiseSetChartProps) {
  const t = useT();
  const formatDate = useFormatDate();
  const { width, height, labelEnd, trackX, trackW, rows, rowH, trackY, trackH, tickY, fontSize } = CHART;
  const items = RISE_SET_ITEMS.map(
    (entry) => `${t(entry.labelKey)} ${riseSetTimeText(riseSetAt(riseSet, entry), riseSet.timeZone, t, formatDate)}`,
  ).join(t('common.list-separator'));
  return (
    <div className={styles.chart} data-figure="">
      <svg
        className={styles.chartSvg}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={t('almanac.riseset-chart.describe', { items })}
      >
        <rect className={styles.track} x={fmt(trackX)} y={fmt(trackY)} width={fmt(trackW)} height={fmt(trackH)} />
        <g>
          {HOURS.map((hour) => {
            const x = fmt(xOf(hour * 60));
            return (
              <g key={hour}>
                {hour > 0 && hour < 24 && <line className={styles.tick} x1={x} x2={x} y1={fmt(trackY)} y2={fmt(trackY + trackH)} />}
                <text className={styles.chartText} data-hour="" x={x} y={fmt(tickY)} textAnchor="middle" fontSize={fontSize}>
                  {String(hour)}
                </text>
              </g>
            );
          })}
        </g>
        <g>
          {BODIES.map((body) =>
            aboveHorizonIntervals(riseSet[body], riseSet.timeZone).map(([from, to]) => (
              <rect
                key={`${body}-${from}`}
                className={styles.span}
                data-body={body}
                data-from={String(from)}
                data-to={String(to)}
                x={fmt(xOf(from))}
                y={fmt(rows[body])}
                width={fmt(xOf(to) - xOf(from))}
                height={fmt(rowH)}
              />
            )),
          )}
        </g>
        <g>
          {BODIES.map((body) => (
            <text
              key={body}
              className={styles.chartText}
              data-chart-label=""
              x={fmt(labelEnd)}
              y={fmt(rows[body] + rowH / 2 + fontSize * 0.35)}
              textAnchor="end"
              fontSize={fontSize}
            >
              {t(`astro.body.${body}` satisfies MessageKey)}
            </text>
          ))}
        </g>
      </svg>
    </div>
  );
}
