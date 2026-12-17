'use client';
// 星図の部品（design.md「StarChart」）(1.2, 1.6, 2.2, 2.5, 3.5, 4.3, 4.4, 6.3, 11.3, 13.4, 14.1–14.3)。
// 条件と空の状態を持ち、入力の区画と全天図の区画をこの順に並べる。
// - 開いたときに初期の条件を URL に書く（replaceState。言語の切り替えで同じ条件が届く、1.6）
// - 日時か地点の確定は取り直し、成功してから条件、空、URL を替える。失敗は前の全天図と URL を残して文言を出す
// - 取り直しの途中の新しい確定は、古い要求を止める（AbortController）
// - 限界等級だけの変更は取り直さず、すぐに条件と URL を替える（6.3）。取り直しの途中でも要求は止めず、成功した結果に残す
// 全天図（SkyView）は Canvas と星表を使うので、サーバで描かない（next/dynamic の ssr: false）
import type { MessageKey } from '@menehune/i18n';
import type { MagnitudeLimit } from '@menehune/star-catalog';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useFormatDate, useT } from '../../platform/i18n-client';
import { LoadError } from '../astronomy-events/LoadError';
import { toSearchParams, type ChartConditions, type ConditionField } from './conditions';
import { ConditionsForm } from './ConditionsForm';
import { placeLabelOf } from './describe';
import { fetchSky, type LoadResult, type SkyData } from './fetch-sky';
import styles from './StarChart.module.css';

function SkyLoading() {
  const t = useT();
  return (
    <p className={styles.status} role="status">
      {t('sky.loading')}
    </p>
  );
}

const SkyView = dynamic(() => import('./SkyView').then((m) => m.SkyView), { ssr: false, loading: () => <SkyLoading /> });

export interface StarChartInitial {
  readonly conditions: ChartConditions;
  /** Server で読み込んだ初期の空（失敗は文言のキー） */
  readonly sky: LoadResult<SkyData>;
  /** URL にあったが使わなかった項目（4.4） */
  readonly invalid: readonly ConditionField[];
}

/** 描いている空。ready は前の全天図を残したまま、読み込み中と取り直しの失敗を表せる */
type SkyState =
  | { readonly status: 'ready'; readonly data: SkyData; readonly refreshing: boolean; readonly error?: MessageKey }
  | { readonly status: 'error'; readonly messageKey: MessageKey; readonly refreshing: boolean };

/** 星図が URL に書くパラメータ（ほかのパラメータは残す） */
const CONDITION_PARAMS = ['at', 'lat', 'lon', 'mag', 'preset', 'name'] as const;

/** 条件を URL に書く（読み込み直さない）。Next.js の App Router は history.replaceState を自分のルーターに反映する */
function writeConditionsToUrl(conditions: ChartConditions): void {
  const url = new URL(window.location.href);
  for (const name of CONDITION_PARAMS) url.searchParams.delete(name);
  for (const [name, value] of toSearchParams(conditions)) url.searchParams.set(name, value);
  window.history.replaceState(null, '', url);
}

const sameSky = (a: ChartConditions, b: ChartConditions): boolean => a.at === b.at && a.latitude === b.latitude && a.longitude === b.longitude;

export function StarChart({ initial }: { readonly initial: StarChartInitial }) {
  const t = useT();
  const formatDate = useFormatDate();
  const conditionsHeadingId = useId();
  const skyHeadingId = useId();
  const [conditions, setConditions] = useState(initial.conditions);
  const [sky, setSky] = useState<SkyState>(() =>
    initial.sky.ok ? { status: 'ready', data: initial.sky.data, refreshing: false } : { status: 'error', messageKey: initial.sky.messageKey, refreshing: false },
  );
  const [invalidFromUrl, setInvalidFromUrl] = useState(initial.invalid);
  const conditionsRef = useRef(conditions);
  const requestRef = useRef<AbortController | null>(null);

  const commitConditions = useCallback((next: ChartConditions) => {
    conditionsRef.current = next;
    setConditions(next);
    writeConditionsToUrl(next);
  }, []);

  // 開いたときに初期の条件を URL に書き込む（1.6, 4.3）
  useEffect(() => {
    writeConditionsToUrl(initial.conditions);
  }, [initial.conditions]);

  // 閉じたら取り直しを止める
  useEffect(() => () => requestRef.current?.abort(), []);

  /** 限界等級だけの変更：取り直さず、進行中の取り直しも止めない（6.3） */
  const onLimitChange = useCallback(
    (limit: MagnitudeLimit) => {
      commitConditions({ ...conditionsRef.current, limit });
    },
    [commitConditions],
  );

  const onCommit = useCallback(
    (next: ChartConditions) => {
      const current = conditionsRef.current;
      if (sameSky(current, next)) {
        // 日時と地点が同じ（プリセットの名前だけの変更など）は取り直さない。新しい確定なので進行中の取り直しは止める
        requestRef.current?.abort();
        requestRef.current = null;
        setSky((state) => ({ ...state, refreshing: false }));
        commitConditions(next);
        return;
      }
      requestRef.current?.abort();
      const controller = new AbortController();
      requestRef.current = controller;
      setSky((state) => ({ ...state, refreshing: true }));
      void fetchSky({ at: next.at, latitude: next.latitude, longitude: next.longitude }, controller.signal).then((result) => {
        if (result === null || requestRef.current !== controller) return;
        requestRef.current = null;
        if (result.ok) {
          // 取り直しの間に替えた限界等級は残す
          commitConditions({ ...next, limit: conditionsRef.current.limit });
          setSky({ status: 'ready', data: result.data, refreshing: false });
          setInvalidFromUrl([]);
          return;
        }
        setSky((state) => (state.status === 'ready' ? { ...state, refreshing: false, error: result.messageKey } : { status: 'error', messageKey: result.messageKey, refreshing: false }));
      });
    },
    [commitConditions],
  );

  const dateTime = formatDate(conditions.at, 'datetime');
  const placeLabel = placeLabelOf(conditions, t);

  return (
    <>
      {invalidFromUrl.length > 0 && <p className={styles.note}>{t('screen.star-chart.url-invalid')}</p>}
      <section className="l-stack" aria-labelledby={conditionsHeadingId}>
        <h2 id={conditionsHeadingId}>{t('screen.star-chart.conditions')}</h2>
        <ConditionsForm conditions={conditions} onCommit={onCommit} onLimitChange={onLimitChange} />
      </section>
      <section className="l-stack" aria-labelledby={skyHeadingId} aria-busy={sky.refreshing || undefined}>
        <h2 id={skyHeadingId}>{t('screen.star-chart.sky')}</h2>
        {sky.refreshing && <SkyLoading />}
        {sky.status === 'ready' ? (
          <>
            {sky.error !== undefined && <LoadError messageKey={sky.error} />}
            {!sky.data.accuracy.verified && <p className={styles.note}>{t('sky.accuracy-unverified')}</p>}
            <SkyView sky={sky.data} limit={conditions.limit} dateTime={dateTime} placeLabel={placeLabel} />
          </>
        ) : (
          <LoadError messageKey={sky.messageKey} />
        )}
      </section>
    </>
  );
}
