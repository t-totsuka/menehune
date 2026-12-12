'use client';
// 天文現象の一覧と絞り込み（design.md「EventList」）(6.1, 6.3, 6.4, 6.7, 7.1, 9.2, 11.1–11.3)。
// サーバで読み込んだ最初の結果を出し、期間（開始日と終了日）と種類（はじめはすべて）の絞り込みを変えると、
// 期間を検証してから、ページを読み込み直さずにブラウザ用のクライアントで窓口を呼び、一覧と件数を更新する。
// 重なった要求は前のものを止め、最後に送った要求の結果だけを出す。
// 構造とクラスの意味はモック集の mk-event-list（絞り込みの 2 つの fieldset、件数、ol、空、警告）に合わせる。
// load.ts はサーバ専用（getServerApiClient）なので、型だけを読む
import { ASTRO_EVENT_KINDS, type AstroEventKind } from '@menehune/astro-core/contract';
import type { MessageKey, Translator } from '@menehune/i18n';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { getBrowserApiClient } from '../../platform/api-client';
import { readApiErrorMessageKey } from '../../platform/api-error';
import { useT } from '../../platform/i18n-client';
import { AccuracyNote } from './AccuracyNote';
import { validatePeriod, type PeriodProblem } from './dates';
import { EventItem } from './EventItem';
import type { EventsData, LoadResult } from './load';
import { LoadError } from './LoadError';
import itemStyles from './EventItem.module.css';
import styles from './EventList.module.css';

export interface EventListProps {
  /** サーバで読み込んだ最初の結果 */
  readonly initial: LoadResult<EventsData>;
  readonly initialFrom: string;
  readonly initialTo: string;
  /** 日本時間の今日 YYYY-MM-DD（サーバで決める） */
  readonly today: string;
  /** collapsed は絞り込みを閉じた details の中に置く (7.1) */
  readonly filters: 'open' | 'collapsed';
  /** 一覧の名前に使う見出しの id */
  readonly headingId?: string;
}

type EventsView =
  | { readonly status: 'ready'; readonly events: EventsData['events']; readonly accuracy: EventsData['accuracy'] }
  | { readonly status: 'error'; readonly messageKey: MessageKey };

type DateField = 'from' | 'to';

/** 期間の誤りと、誤りの印を付ける欄 (6.4) */
interface PeriodError {
  readonly problem: PeriodProblem;
  readonly fields: readonly DateField[];
}

/** 通信の失敗（API に届かない）のキー (11.1) */
const FETCH_FAILED: MessageKey = 'error.fetch';

/** 種類を外して何も選ばれていないときの表示（窓口を呼ばない。Implementation Notes 4.2） */
const NO_KINDS_VIEW: EventsView = { status: 'ready', events: [], accuracy: { verified: true } };

function viewOf(result: LoadResult<EventsData>): EventsView {
  return result.ok
    ? { status: 'ready', events: result.data.events, accuracy: result.data.accuracy }
    : { status: 'error', messageKey: result.messageKey };
}

const isInvalidDate = (value: string): boolean => validatePeriod(value, value) === 'invalid-date';

/** 期間を検証し、誤りがあれば誤りと印を付ける欄を返す */
function checkPeriod(from: string, to: string): PeriodError | null {
  const problem = validatePeriod(from, to);
  if (problem === null) return null;
  if (problem !== 'invalid-date') return { problem, fields: ['from', 'to'] };
  return { problem, fields: (['from', 'to'] as const).filter((field) => isInvalidDate(field === 'from' ? from : to)) };
}

/** 期間の誤りの案内の文。空の欄は既存の error.required に欄の名前を差し込む（Implementation Notes 4.1） */
function periodErrorText(error: PeriodError, t: Translator): string {
  switch (error.problem) {
    case 'from-after-to':
      return t('event-list.period-invalid');
    case 'longer-than-year':
      return t('event-list.period-too-long');
    case 'invalid-date':
      return t('error.required', { field: t(error.fields[0] === 'to' ? 'event-list.to' : 'event-list.from') });
  }
}

/**
 * 窓口を呼ぶ。止めた要求は null（結果を使わない）。エラーの応答は readApiErrorMessageKey のキー
 * （429 は error.rate-limited、400 は error.validation など、500 は error.server）、通信の失敗は error.fetch
 */
async function fetchEvents(from: string, to: string, kinds: readonly AstroEventKind[], signal: AbortSignal): Promise<EventsView | null> {
  // すべての種類なら kinds を送らない（サーバの最初の読み込みと同じ形）
  const query = kinds.length === ASTRO_EVENT_KINDS.length ? { from, to } : { from, to, kinds: kinds.join(',') };
  try {
    const res = await getBrowserApiClient().api.astronomy.events.$get({ query }, { init: { signal } });
    if (!res.ok) {
      const messageKey = await readApiErrorMessageKey(res);
      return signal.aborted ? null : { status: 'error', messageKey };
    }
    const data = await res.json();
    return signal.aborted ? null : { status: 'ready', events: data.events, accuracy: data.accuracy };
  } catch {
    return signal.aborted ? null : { status: 'error', messageKey: FETCH_FAILED };
  }
}

export function EventList({ initial, initialFrom, initialTo, today, filters, headingId }: EventListProps) {
  const t = useT();
  const baseId = useId();
  const periodErrorId = `${baseId}-period-error`;
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
  const [kinds, setKinds] = useState<readonly AstroEventKind[]>(ASTRO_EVENT_KINDS);
  const [periodError, setPeriodError] = useState<PeriodError | null>(null);
  const [view, setView] = useState<EventsView>(() => viewOf(initial));
  const [loading, setLoading] = useState(false);
  // 最後に送った要求の番号と、止めるための AbortController（最後の要求だけを出す）
  const requestRef = useRef<{ id: number; controller: AbortController | null }>({ id: 0, controller: null });

  // 部品を外したら、送っている要求を止める
  useEffect(() => {
    const request = requestRef.current;
    return () => request.controller?.abort();
  }, []);

  function update(next: { from: string; to: string; kinds: readonly AstroEventKind[] }): void {
    setFrom(next.from);
    setTo(next.to);
    setKinds(next.kinds);
    // 期間の誤りは送らない。一覧と件数はそのまま (6.4)
    const error = checkPeriod(next.from, next.to);
    setPeriodError(error);
    if (error !== null) return;

    const request = requestRef.current;
    request.controller?.abort();
    request.id += 1;
    const id = request.id;
    if (next.kinds.length === 0) {
      request.controller = null;
      setLoading(false);
      setView(NO_KINDS_VIEW);
      return;
    }
    const controller = new AbortController();
    request.controller = controller;
    setLoading(true);
    void fetchEvents(next.from, next.to, next.kinds, controller.signal).then((result) => {
      if (result === null || requestRef.current.id !== id) return;
      requestRef.current.controller = null;
      setLoading(false);
      setView(result);
    });
  }

  function toggleKind(kind: AstroEventKind, checked: boolean): void {
    const nextKinds = ASTRO_EVENT_KINDS.filter((k) => (k === kind ? checked : kinds.includes(k)));
    update({ from, to, kinds: nextKinds });
  }

  const dateField = (field: DateField, labelKey: MessageKey, value: string): ReactNode => {
    const invalid = periodError?.fields.includes(field) === true;
    return (
      <label className={`field ${styles.date}`}>
        <span>{t(labelKey)}</span>
        <input
          type="date"
          value={value}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={invalid ? periodErrorId : undefined}
          onChange={(e) => update({ from: field === 'from' ? e.target.value : from, to: field === 'to' ? e.target.value : to, kinds })}
        />
      </label>
    );
  };

  const filterFields = (
    <div className={styles.filters}>
      <fieldset className={styles.period}>
        <legend>{t('event-list.period')}</legend>
        <div className={styles.dates}>
          {dateField('from', 'event-list.from', from)}
          {dateField('to', 'event-list.to', to)}
        </div>
        {periodError !== null && (
          <p id={periodErrorId} className={`field-error ${styles.periodError}`}>
            {periodErrorText(periodError, t)}
          </p>
        )}
      </fieldset>
      <fieldset className={styles.kinds}>
        <legend>{t('event-list.kinds')}</legend>
        <div className={styles.kindOptions}>
          {ASTRO_EVENT_KINDS.map((kind) => (
            <label key={kind} className={styles.kindOption}>
              <input type="checkbox" value={kind} checked={kinds.includes(kind)} onChange={(e) => toggleKind(kind, e.target.checked)} />
              <span>{t(`astro.kind.${kind}` satisfies MessageKey)}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );

  let countText = '';
  if (view.status === 'ready') {
    countText = view.events.length === 1 ? t('event-list.result-count-one') : t('event-list.result-count', { count: view.events.length });
  }

  return (
    <div className={styles.list}>
      {filters === 'collapsed' ? (
        <details className={styles.filterToggle}>
          <summary className={styles.filterSummary}>{t('event-list.filters')}</summary>
          {filterFields}
        </details>
      ) : (
        filterFields
      )}
      <p className={styles.count} role="status" aria-live="polite">
        {countText}
      </p>
      <div className={styles.results} aria-busy={loading ? true : undefined}>
        {view.status === 'error' ? (
          <LoadError messageKey={view.messageKey} />
        ) : (
          <>
            <AccuracyNote accuracy={view.accuracy} />
            {view.events.length === 0 ? (
              <p className={styles.empty}>{t('empty.events')}</p>
            ) : (
              <ol className={itemStyles.items} aria-labelledby={headingId}>
                {view.events.map((event) => (
                  <EventItem key={event.id} event={event} today={today} />
                ))}
              </ol>
            )}
          </>
        )}
      </div>
    </div>
  );
}
