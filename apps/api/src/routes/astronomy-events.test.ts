// 3.1：GET /api/astronomy/events を app.request() で確かめる（DB なし）(6.8, 8.1, 8.3, 8.4, 8.5, 9.1–9.4)
// 3.2：GET /api/astronomy/rise-set を同じく確かめる (4.3–4.5, 8.2–8.4, 9.2, 9.4)
// 050 の 3.1：GET /api/astronomy/sky を同じく確かめる（050 の要件 1.3, 2.3, 2.5, 3.4, 7.4, 11.3, 13.1）
import { createDb } from '@menehune/db';
import { ERROR_HTTP_STATUS } from '@menehune/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { parseTrustedProxies } from '../http/client-ip';
import { createLogger } from '../http/logger';

// 計算できない日付（9.3）は実際の入力では起こせないので、findEvents、findRiseSet、computeSky の失敗だけを差し替えられるようにする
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
    findRiseSet: (...args: Parameters<typeof original.findRiseSet>) => {
      const error = failure.next;
      if (error) return { ok: false, error } as const;
      return original.findRiseSet(...args);
    },
    computeSky: (...args: Parameters<typeof original.computeSky>) => {
      const error = failure.next;
      if (error) return { ok: false, error } as const;
      return original.computeSky(...args);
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
// 性能の検査（8.5）の切り替え。カバレッジを測る実行（PERF_SKIP=1）では計測が遅くなるので飛ばす。
// 基準は既定で 1 秒（手元で要件の 3 秒に余裕があることを見る）。CI の test:perf は PERF_BUDGET_MS=3000（要件そのもの）
const PERF_SKIP = process.env['PERF_SKIP'] === '1';
const PERF_BUDGET_MS = Number(process.env['PERF_BUDGET_MS'] ?? '1000');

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

  it('1 年の全種類を返す (8.5)', async () => {
    const { status, body } = await getEvents('from=2027-01-01&to=2027-12-31');
    expect(status).toBe(200);
    expect(new Set((body as EventsJson).events.map((e) => e.kind)).size).toBe(8);
  }, 15_000);

  it.skipIf(PERF_SKIP)('1 年の全種類の応答が基準の時間未満 (perf 8.5)', async () => {
    // 最初の呼び出しの準備（JIT や計算ライブラリの表）を測る時間から外すため、短い期間で一度温めてから測る。
    // 並列の負荷で 1 回の測定がぶれるので、3 回測って最も短い時間を比べる
    await getEvents('from=2027-01-01&to=2027-01-07');
    let elapsed = Number.POSITIVE_INFINITY;
    for (let run = 0; run < 3; run += 1) {
      const started = performance.now();
      const { status } = await getEvents('from=2027-01-01&to=2027-12-31');
      elapsed = Math.min(elapsed, performance.now() - started);
      expect(status).toBe(200);
    }
    expect(elapsed).toBeLessThan(PERF_BUDGET_MS);
  }, 30_000);
});

interface BodyRiseSetJson {
  rise: string | null;
  set: string | null;
  aboveHorizonAtStart: boolean;
}
interface RiseSetJson {
  date: string;
  timeZone: string;
  sun: BodyRiseSetJson;
  moon: BodyRiseSetJson;
  accuracy: { verified: boolean };
}

async function getRiseSet(query: string): Promise<{ status: number; body: unknown }> {
  const res = await app().request(`/api/astronomy/rise-set?${query}`);
  return { status: res.status, body: await res.json() };
}

/** 国立天文台の東京の値（日本時間 HH:mm、最も近い分に丸めた値）との差（分） */
const minutesFromNaoj = (at: string | null, jst: string) => (Date.parse(at ?? 'invalid') - Date.parse(`${jst}:00+09:00`)) / 60_000;

const TOKYO = 'lat=35.6581&lon=139.7414';

describe('GET /api/astronomy/rise-set', () => {
  it('東京の日付で 4 つの時刻を、分に丸めた UTC で返す。tz の省略は日本時間 (8.2, 9.4)', async () => {
    const { status, body } = await getRiseSet(`date=2027-01-10&${TOKYO}`);
    expect(status).toBe(200);
    const json = body as RiseSetJson;
    expect(json.date).toBe('2027-01-10');
    expect(json.timeZone).toBe('Asia/Tokyo');
    expect(json.accuracy).toEqual({ verified: true });
    for (const at of [json.sun.rise, json.sun.set, json.moon.rise, json.moon.set]) {
      expect(at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00Z$/);
    }
    // 国立天文台 暦計算室の東京 2027-01-10：日の出 06:51、日の入り 16:46、月の出 08:19、月の入り 18:55（丸めの違いで 1 分まで）
    expect(Math.abs(minutesFromNaoj(json.sun.rise, '2027-01-10T06:51'))).toBeLessThanOrEqual(1);
    expect(Math.abs(minutesFromNaoj(json.sun.set, '2027-01-10T16:46'))).toBeLessThanOrEqual(1);
    expect(Math.abs(minutesFromNaoj(json.moon.rise, '2027-01-10T08:19'))).toBeLessThanOrEqual(1);
    expect(Math.abs(minutesFromNaoj(json.moon.set, '2027-01-10T18:55'))).toBeLessThanOrEqual(1);
    // 日本時間の 0 時には太陽も月も地平線の下
    expect(json.sun.aboveHorizonAtStart).toBe(false);
    expect(json.moon.aboveHorizonAtStart).toBe(false);
  });

  it('北緯 70° の夏至は日の出と日の入りを「起こらない」（null）で返し、日の始まりに太陽は地平線の上 (4.4)', async () => {
    const { status, body } = await getRiseSet('date=2027-06-21&lat=70&lon=25&tz=Europe/Oslo');
    expect(status).toBe(200);
    const json = body as RiseSetJson;
    expect(json.timeZone).toBe('Europe/Oslo');
    expect(json.sun).toEqual({ rise: null, set: null, aboveHorizonAtStart: true });
  });

  it('月の出のない日は月の出を「起こらない」（null）で返す (4.3)', async () => {
    // 月の出は 1 日に約 50 分ずつ遅れるので、1 か月のうち 1 日は日付の中に月の出がない
    const nulls: string[] = [];
    for (let day = 1; day <= 31; day += 1) {
      const date = `2027-01-${String(day).padStart(2, '0')}`;
      const json = (await getRiseSet(`date=${date}&${TOKYO}`)).body as RiseSetJson;
      if (json.moon.rise === null) nulls.push(date);
    }
    expect(nulls.length).toBeGreaterThanOrEqual(1);
  });

  it.each([
    ['範囲の外の緯度', 'date=2027-01-10&lat=90.5&lon=139.7414', 'lat'],
    ['範囲の外の緯度（南）', 'date=2027-01-10&lat=-91&lon=139.7414', 'lat'],
    ['範囲の外の経度', 'date=2027-01-10&lat=35.6581&lon=180.1', 'lon'],
    ['数でない緯度', 'date=2027-01-10&lat=north&lon=139.7414', 'lat'],
    ['空の経度', 'date=2027-01-10&lat=35.6581&lon=', 'lon'],
    ['緯度がない', 'date=2027-01-10&lon=139.7414', 'lat'],
    ['不正なタイムゾーン', `date=2027-01-10&${TOKYO}&tz=Mars/Olympus`, 'tz'],
    ['空のタイムゾーン', `date=2027-01-10&${TOKYO}&tz=`, 'tz'],
    ['実在しない日付', `date=2027-02-30&${TOKYO}`, 'date'],
    ['日付がない', TOKYO, 'date'],
  ])('%s は 400 bad_request と項目名を返す (4.5, 8.3)', async (_label, query, field) => {
    const { status, body } = await getRiseSet(query);
    expect(status).toBe(ERROR_HTTP_STATUS.bad_request);
    expect(body).toEqual({ error: { code: 'bad_request', messageKey: 'error.validation', fields: { [field]: 'error.validation' } } });
  });

  it('緯度と経度の端（±90°、±180°）は受け付ける (4.5)', async () => {
    for (const query of ['date=2027-06-21&lat=90&lon=180&tz=UTC', 'date=2027-06-21&lat=-90&lon=-180&tz=UTC']) {
      expect((await getRiseSet(query)).status).toBe(200);
    }
  });

  it('日付の年が照合で確かめた範囲に入るかを返す (9.2)', async () => {
    const outside = await getRiseSet(`date=2030-01-10&${TOKYO}`);
    expect(outside.status).toBe(200);
    expect((outside.body as RiseSetJson).accuracy).toEqual({ verified: false });
    expect(((await getRiseSet(`date=2019-01-01&${TOKYO}`)).body as RiseSetJson).accuracy).toEqual({ verified: true });
  });

  it('計算できない日付は bad_request と専用の文言のキーで返し、地点を含めずに warn で記録する (9.3)', async () => {
    failure.next = { code: 'not-computable', detail: 'engine threw: date out of range' };
    const { status, body } = await getRiseSet(`date=2027-01-10&${TOKYO}`);
    expect(status).toBe(ERROR_HTTP_STATUS.bad_request);
    expect(body).toEqual({ error: { code: 'bad_request', messageKey: 'error.astro-not-computable' } });
    const warning = logs.map((l) => JSON.parse(l) as Record<string, unknown>).find((l) => l['msg'] === 'astro not computable');
    expect(warning).toMatchObject({ level: 'warn', date: '2027-01-10', detail: 'engine threw: date out of range' });
    expect(warning).not.toHaveProperty('lat');
    expect(warning).not.toHaveProperty('lon');
  });

  it('astro-core の入力の誤りは bad_request の error.validation にする (8.3)', async () => {
    failure.next = { code: 'invalid-input', detail: 'bad observer' };
    const { status, body } = await getRiseSet(`date=2027-01-10&${TOKYO}`);
    expect(status).toBe(ERROR_HTTP_STATUS.bad_request);
    expect(body).toEqual({ error: { code: 'bad_request', messageKey: 'error.validation' } });
  });

  it('認証なしで 200 を返す (8.4)', async () => {
    const res = await app().request(`/api/astronomy/rise-set?date=2027-01-10&${TOKYO}`, { headers: {} });
    expect(res.status).toBe(200);
  });
});

interface SkyJson {
  at: string;
  bodies: { id: string; altitudeDeg: number; azimuthDeg: number }[];
  eqjToHor: number[];
  daytime: boolean;
  observer: { latitude: number; longitude: number };
  accuracy: { verified: boolean };
}

async function getSky(query: string): Promise<{ status: number; body: unknown }> {
  const res = await app().request(`/api/astronomy/sky?${query}`);
  return { status: res.status, body: await res.json() };
}

/** 星図の窓口の性能の予算（050 の design.md「Performance & Scalability」。要件 13.1 の 1 秒の内訳なので、共通の PERF_BUDGET_MS を使わない） */
const SKY_BUDGET_MS = 200;

describe('GET /api/astronomy/sky', () => {
  it('日時を地点によらず日本時間として読み、9 天体と行列の 9 要素と観測地点と精度の印を返す (2.3, 7.4, 11.3)', async () => {
    const { status, body } = await getSky(`at=2026-11-16T20:00&${TOKYO}`);
    expect(status).toBe(200);
    const json = body as SkyJson;
    expect(json.at).toBe('2026-11-16T11:00:00Z');
    expect(json.bodies.map((b) => b.id)).toEqual(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune']);
    expect(json.eqjToHor).toHaveLength(9);
    expect(json.eqjToHor.every((n) => Number.isFinite(n))).toBe(true);
    // 日本時間の 20 時の東京は夜
    expect(json.daytime).toBe(false);
    expect(json.observer).toEqual({ latitude: 35.6581, longitude: 139.7414 });
    expect(json.accuracy).toEqual({ verified: true });
    // 地点が西半球でも、日時は日本時間として読む
    const west = (await getSky('at=2026-11-16T20:00&lat=40.7&lon=-74')).body as SkyJson;
    expect(west.at).toBe('2026-11-16T11:00:00Z');
    expect(west.observer).toEqual({ latitude: 40.7, longitude: -74 });
  });

  it('日本時間の年が照合で確かめた範囲に入るかを返し、年の範囲を制限しない (11.3)', async () => {
    expect(((await getSky(`at=2030-01-01T00:00&${TOKYO}`)).body as SkyJson).accuracy).toEqual({ verified: false });
    // 日本時間の 2019 年の最初の分は UTC では 2018 年だが、日本時間の年で決める
    const first = (await getSky(`at=2019-01-01T00:00&${TOKYO}`)).body as SkyJson;
    expect(first.at).toBe('2018-12-31T15:00:00Z');
    expect(first.accuracy).toEqual({ verified: true });
    for (const at of ['0001-01-01T08:59', '9999-12-31T23:59']) {
      const { status, body } = await getSky(`at=${at}&${TOKYO}`);
      expect(status, at).toBe(200);
      expect((body as SkyJson).accuracy).toEqual({ verified: false });
    }
  });

  it.each([
    ['範囲の外の緯度', `at=2026-11-16T20:00&lat=100&lon=139.7414`, 'lat'],
    ['範囲の外の経度', `at=2026-11-16T20:00&lat=35.6581&lon=-180.5`, 'lon'],
    ['数でない経度', `at=2026-11-16T20:00&lat=35.6581&lon=east`, 'lon'],
    ['緯度がない', `at=2026-11-16T20:00&lon=139.7414`, 'lat'],
    ['実在しない日付', `at=2026-02-30T00:00&${TOKYO}`, 'at'],
    ['24 時', `at=2026-11-16T24:00&${TOKYO}`, 'at'],
    ['60 分', `at=2026-11-16T20:60&${TOKYO}`, 'at'],
    ['秒つき', `at=2026-11-16T20:00:00&${TOKYO}`, 'at'],
    ['タイムゾーンつき', `at=2026-11-16T20:00Z&${TOKYO}`, 'at'],
    ['年が 0000', `at=0000-01-01T00:00&${TOKYO}`, 'at'],
    ['5 桁の年', `at=10000-01-01T00:00&${TOKYO}`, 'at'],
    ['日時がない', TOKYO, 'at'],
  ])('%s は 400 bad_request と項目名を返す (2.3)', async (_label, query, field) => {
    const { status, body } = await getSky(query);
    expect(status).toBe(ERROR_HTTP_STATUS.bad_request);
    expect(body).toEqual({ error: { code: 'bad_request', messageKey: 'error.validation', fields: { [field]: 'error.validation' } } });
  });

  it('緯度と経度の端（±90°、±180°）は受け付ける', async () => {
    for (const query of ['at=2026-06-21T12:00&lat=90&lon=180', 'at=2026-06-21T12:00&lat=-90&lon=-180']) {
      expect((await getSky(query)).status).toBe(200);
    }
  });

  it('計算できない日時は bad_request と専用の文言のキーで返し、日時も地点もログに書かない (2.5, 3.4)', async () => {
    failure.next = { code: 'not-computable', detail: 'engine threw: date out of range' };
    const { status, body } = await getSky(`at=2026-11-16T20:00&${TOKYO}`);
    expect(status).toBe(ERROR_HTTP_STATUS.bad_request);
    expect(body).toEqual({ error: { code: 'bad_request', messageKey: 'error.astro-not-computable' } });
    const warning = logs.map((l) => JSON.parse(l) as Record<string, unknown>).find((l) => l['msg'] === 'astro not computable');
    expect(warning).toMatchObject({ level: 'warn', detail: 'engine threw: date out of range' });
    expect(logs.join('\n')).not.toMatch(/2026-11-16|35\.6581|139\.7414/);
  });

  it('astro-core の入力の誤りは bad_request の error.validation にする', async () => {
    failure.next = { code: 'invalid-input', detail: 'bad observer' };
    const { status, body } = await getSky(`at=2026-11-16T20:00&${TOKYO}`);
    expect(status).toBe(ERROR_HTTP_STATUS.bad_request);
    expect(body).toEqual({ error: { code: 'bad_request', messageKey: 'error.validation' } });
  });

  it('認証なしで 200 を返し、要求のログに検索の引数（日時と地点）を書かない (1.3, 3.4)', async () => {
    const res = await app().request(`/api/astronomy/sky?at=2026-11-16T20:00&${TOKYO}`, { headers: {} });
    expect(res.status).toBe(200);
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.join('\n')).not.toMatch(/2026-11-16|35\.6581|139\.7414/);
  });

  it.skipIf(PERF_SKIP)('応答が 200 ms の予算以内 (perf 13.1)', async () => {
    // 最初の呼び出しの準備を外すため一度温め、並列の負荷のぶれを除くため 3 回測って最も短い時間を比べる
    await getSky(`at=2026-11-16T20:00&${TOKYO}`);
    let elapsed = Number.POSITIVE_INFINITY;
    for (let run = 0; run < 3; run += 1) {
      const started = performance.now();
      const { status } = await getSky(`at=2026-11-16T2${run}:00&${TOKYO}`);
      elapsed = Math.min(elapsed, performance.now() - started);
      expect(status).toBe(200);
    }
    expect(elapsed).toBeLessThan(SKY_BUDGET_MS);
  });
});
