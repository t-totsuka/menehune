// 3.1：GET /api/astronomy/events を app.request() で確かめる（DB なし）(6.8, 8.1, 8.3, 8.4, 8.5, 9.1–9.4)
import { createDb } from '@menehune/db';
import { ERROR_HTTP_STATUS } from '@menehune/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { parseTrustedProxies } from '../http/client-ip';
import { createLogger } from '../http/logger';

// 計算できない日付（9.3）は実際の入力では起こせないので、findEvents の失敗だけを差し替えられるようにする
const failure = vi.hoisted(() => ({ next: null as null | { code: 'invalid-input' | 'not-computable'; detail: string } }));
vi.mock('@menehune/astro-core', async (importOriginal) => {
  const original = await importOriginal<typeof import('@menehune/astro-core')>();
  return {
    ...original,
    findEvents: (...args: Parameters<typeof original.findEvents>) => {
      const error = failure.next;
      if (error) return { ok: false, error } as const;
      return original.findEvents(...args);
    },
  };
});

// ルートは DB を使わない。つながらない先を渡して、DB なしで動くことも確かめる
const db = createDb('postgres://app:secret@127.0.0.1:1/never');
const logs: string[] = [];

afterEach(() => {
  logs.length = 0;
  failure.next = null;
});

function app() {
  return createApp({
    db,
    logger: createLogger((line) => logs.push(line)),
    rateLimit: { read: { limit: 1000, windowSeconds: 60 }, write: { limit: 1000, windowSeconds: 60 } },
    trustedProxies: parseTrustedProxies(''),
  });
}

interface EventDtoJson {
  id: string;
  kind: string;
  type: string;
  at: string;
  date: string;
  bodies: string[];
}
interface EventsJson {
  from: string;
  to: string;
  events: EventDtoJson[];
  accuracy: { verified: boolean };
}

async function getEvents(query: string): Promise<{ status: number; body: unknown }> {
  const res = await app().request(`/api/astronomy/events?${query}`);
  return { status: res.status, body: await res.json() };
}

/** 日本時間（UTC+9、夏時間なし）の日付 */
const jstDate = (iso: string) => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(0, 10);

describe('GET /api/astronomy/events', () => {
  it('1 か月の期間で 200 と、分に丸めた昇順の時刻、日本時間の日付を返す (8.1, 9.4)', async () => {
    const { status, body } = await getEvents('from=2027-01-01&to=2027-01-31');
    expect(status).toBe(200);
    const json = body as EventsJson;
    expect(json.from).toBe('2027-01-01');
    expect(json.to).toBe('2027-01-31');
    expect(json.accuracy).toEqual({ verified: true });
    expect(json.events.length).toBeGreaterThan(10);
    const times = json.events.map((e) => Date.parse(e.at));
    expect(times).toEqual([...times].sort((a, b) => a - b));
    for (const event of json.events) {
      expect(event.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00Z$/);
      expect(event.date).toBe(jstDate(event.at));
      expect(event.date >= '2027-01-01' && event.date <= '2027-01-31').toBe(true);
      expect(event.id).toBe(`${event.type}:${event.bodies.join('-')}:${event.at}`);
    }
    // 月相は 1 か月に 4 つ前後。全種類の既定に月相が入る
    expect(json.events.filter((e) => e.kind === 'moon-phase').length).toBeGreaterThanOrEqual(3);
  });

  it('期間の端は日本時間の日付で切る。丸めた時刻の日本時間の日付が期間の外のものは返さない (8.1)', async () => {
    // 2027-01-08 の朔は日本時間 05:24（国立天文台。UTC では 1 月 7 日）。8 日だけの期間に入り、7 日だけの期間には入らない
    const day8 = (await getEvents('from=2027-01-08&to=2027-01-08&kinds=moon-phase')).body as EventsJson;
    expect(day8.events.map((e) => [e.type, e.date])).toEqual([['new-moon', '2027-01-08']]);
    expect(day8.events[0]?.at.startsWith('2027-01-07T20:2')).toBe(true);
    const day7 = (await getEvents('from=2027-01-07&to=2027-01-07&kinds=moon-phase')).body as EventsJson;
    expect(day7.events).toEqual([]);
  });

  it('種類を選ぶと、その種類だけを返す。重複してもよい (8.1)', async () => {
    const { status, body } = await getEvents('from=2027-01-01&to=2027-03-31&kinds=moon-phase,planet-elongation,moon-phase');
    expect(status).toBe(200);
    const kinds = new Set((body as EventsJson).events.map((e) => e.kind));
    expect(kinds).toEqual(new Set(['moon-phase', 'planet-elongation']));
  });

  it.each([
    ['期間の向きが逆', 'from=2027-02-01&to=2027-01-31', 'to'],
    ['366 日', 'from=2026-01-01&to=2027-01-01', 'to'],
    ['未知の種類', 'from=2027-01-01&to=2027-01-31&kinds=moon-phase,eclipse', 'kinds'],
    ['空の種類', 'from=2027-01-01&to=2027-01-31&kinds=', 'kinds'],
    ['実在しない日付', 'from=2027-02-30&to=2027-03-01', 'from'],
    ['日付の形の誤り', 'from=2027-1-1&to=2027-01-31', 'from'],
    ['終了日がない', 'from=2027-01-01', 'to'],
  ])('%s は 400 bad_request と項目名を返す (8.3)', async (_label, query, field) => {
    const { status, body } = await getEvents(query);
    expect(status).toBe(ERROR_HTTP_STATUS.bad_request);
    expect(body).toEqual({ error: { code: 'bad_request', messageKey: 'error.validation', fields: { [field]: 'error.validation' } } });
  });

  it('1 年（終了日が開始日の 1 年後の前日）までは受け付ける。閏年の 366 日も 1 年に入る (8.3)', async () => {
    for (const query of ['from=2026-01-01&to=2026-12-31&kinds=moon-phase', 'from=2028-01-01&to=2028-12-31&kinds=moon-phase', 'from=2028-02-29&to=2029-02-28&kinds=moon-phase']) {
      expect((await getEvents(query)).status).toBe(200);
    }
    expect((await getEvents('from=2028-02-29&to=2029-03-01&kinds=moon-phase')).status).toBe(ERROR_HTTP_STATUS.bad_request);
  });

  it('期間のすべての年が照合で確かめた範囲に入るかを返す (9.1, 9.2)', async () => {
    const outside = await getEvents('from=2030-01-01&to=2030-01-31');
    expect(outside.status).toBe(200);
    expect((outside.body as EventsJson).accuracy).toEqual({ verified: false });
    expect((outside.body as EventsJson).events.length).toBeGreaterThan(0);
    // 範囲をまたぐ期間も、確かめていない年を含むので false
    const straddle = (await getEvents('from=2027-12-01&to=2028-01-31&kinds=moon-phase')).body as EventsJson;
    expect(straddle.accuracy).toEqual({ verified: false });
    // 年の範囲を制限しない（9.1）
    expect((await getEvents('from=0001-01-01&to=0001-01-31')).status).toBe(200);
    expect((await getEvents('from=9999-12-01&to=9999-12-31')).status).toBe(200);
  });

  it('計算できない日付は bad_request と専用の文言のキーで返し、warn で記録する (9.3)', async () => {
    failure.next = { code: 'not-computable', detail: 'engine threw: date out of range' };
    const { status, body } = await getEvents('from=2027-01-01&to=2027-01-31');
    expect(status).toBe(ERROR_HTTP_STATUS.bad_request);
    expect(body).toEqual({ error: { code: 'bad_request', messageKey: 'error.astro-not-computable' } });
    const warning = logs.map((l) => JSON.parse(l) as Record<string, unknown>).find((l) => l['msg'] === 'astro not computable');
    expect(warning).toMatchObject({ level: 'warn', from: '2027-01-01', to: '2027-01-31', detail: 'engine threw: date out of range' });
  });

  it('astro-core の入力の誤りは bad_request の error.validation にする (8.3)', async () => {
    failure.next = { code: 'invalid-input', detail: 'bad window' };
    const { status, body } = await getEvents('from=2027-01-01&to=2027-01-31');
    expect(status).toBe(ERROR_HTTP_STATUS.bad_request);
    expect(body).toEqual({ error: { code: 'bad_request', messageKey: 'error.validation' } });
  });

  it('認証なしで 200 を返す (6.8, 8.4)', async () => {
    const res = await app().request('/api/astronomy/events?from=2027-01-01&to=2027-01-07', { headers: {} });
    expect(res.status).toBe(200);
  });

  it('1 年の全種類の応答が 1 秒未満 (8.5)', async () => {
    // 最初の呼び出しの準備（JIT や計算ライブラリの表）を測る時間から外すため、短い期間で一度温めてから測る
    await getEvents('from=2027-01-01&to=2027-01-07');
    const started = performance.now();
    const { status, body } = await getEvents('from=2027-01-01&to=2027-12-31');
    const elapsed = performance.now() - started;
    expect(status).toBe(200);
    expect(new Set((body as EventsJson).events.map((e) => e.kind)).size).toBe(8);
    expect(elapsed).toBeLessThan(1000);
  });
});
