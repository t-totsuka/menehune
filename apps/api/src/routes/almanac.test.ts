// 040 の 3.1：GET /api/almanac/days を app.request() で確かめる（DB なし）(6.3, 8.7, 9.1–9.5, 10.1)
import { createDb } from '@menehune/db';
import { ERROR_HTTP_STATUS } from '@menehune/shared';
import { Hono } from 'hono';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { parseTrustedProxies } from '../http/client-ip';
import { errorHandler } from '../http/errors';
import { createLogger } from '../http/logger';
import { almanacRoute } from './almanac';

// 計算できない期間は対象期間の中では起こせないので、findAlmanacDays の失敗だけを差し替えられるようにする
const failure = vi.hoisted(() => ({ next: null as null | { code: 'invalid-input' | 'not-computable'; detail: string } }));
vi.mock('@menehune/almanac-core', async (importOriginal) => {
  const original = await importOriginal<typeof import('@menehune/almanac-core')>();
  return {
    ...original,
    findAlmanacDays: (...args: Parameters<typeof original.findAlmanacDays>) => {
      const error = failure.next;
      if (error) return { ok: false, error } as const;
      return original.findAlmanacDays(...args);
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

/** 今日を差し替えたルートだけのアプリ（app.ts と同じく /api/almanac の下に置き、誤りを共通の形にする） */
function appAt(now: string) {
  const logger = createLogger((line) => logs.push(line));
  const testApp = new Hono().basePath('/api');
  testApp.onError(errorHandler(logger));
  return testApp.route('/almanac', almanacRoute({ logger, now: () => new Date(now) }));
}

interface DayJson {
  date: string;
  weekday: number;
  lunar: { month: number; leap: boolean; day: number; ambiguous: boolean };
  rokuyo: string;
  moonAge: number;
  moonPhase: string | null;
  sekki: string | null;
  kou: { id: string; day: number; start: boolean };
  zassetsu: string[];
  holiday: { id: string; provisional: boolean } | null;
}
interface DaysJson {
  days: DayJson[];
  accuracy: { verified: boolean };
}

async function getDays(query: string): Promise<{ status: number; body: unknown }> {
  const res = await app().request(`/api/almanac/days?${query}`);
  return { status: res.status, body: await res.json() };
}

/** 期間の各日の日付（from から to まで 1 日ずつ） */
function datesBetween(from: string, to: string): string[] {
  const dates: string[] = [];
  for (let at = Date.parse(`${from}T00:00:00Z`); at <= Date.parse(`${to}T00:00:00Z`); at += 86_400_000) dates.push(new Date(at).toISOString().slice(0, 10));
  return dates;
}

const holidaysOf = (json: DaysJson) => json.days.filter((day) => day.holiday !== null).map((day) => [day.date, day.holiday]);

// 性能の検査（9.4）の切り替え。カバレッジを測る実行（PERF_SKIP=1）では計測が遅くなるので飛ばす。
// 基準は既定で 1 秒（手元で要件の 3 秒に余裕があることを見る）。CI の test:perf は PERF_BUDGET_MS=3000（要件そのもの）
const PERF_SKIP = process.env['PERF_SKIP'] === '1';
const PERF_BUDGET_MS = Number(process.env['PERF_BUDGET_MS'] ?? '1000');

describe('GET /api/almanac/days', () => {
  it('1 か月の期間で 200 と、期間の各日の暦を日付の昇順で返す (9.1)', async () => {
    const { status, body } = await getDays('from=2027-01-01&to=2027-01-31');
    expect(status).toBe(200);
    const json = body as DaysJson;
    expect(json.days.map((day) => day.date)).toEqual(datesBetween('2027-01-01', '2027-01-31'));
    expect(json.accuracy).toEqual({ verified: true });
    // 2027-01-01 は金曜で元日（暦要項）
    const first = json.days[0] as DayJson;
    expect(first).toMatchObject({ date: '2027-01-01', weekday: 5, holiday: { id: 'ganjitsu' } });
    expect(Object.keys(first).sort()).toEqual(['date', 'holiday', 'kou', 'lunar', 'moonAge', 'moonPhase', 'rokuyo', 'sekki', 'weekday', 'zassetsu']);
    // 2027 年 1 月の祝日は元日と成人の日（第 2 月曜の 1 月 11 日）だけ
    expect(holidaysOf(json).map(([date]) => date)).toEqual(['2027-01-01', '2027-01-11']);
    // 小寒（1 月 5 日）と大寒（1 月 20 日）の節気、冬の土用の入り（1 月 17 日）。暦要項 2027 年
    expect(json.days.filter((day) => day.sekki !== null).map((day) => [day.date, day.sekki])).toEqual([
      ['2027-01-05', 'shokan'],
      ['2027-01-20', 'daikan'],
    ]);
    expect(json.days.find((day) => day.zassetsu.includes('doyo-winter'))?.date).toBe('2027-01-17');
  });

  it('年をまたぐ期間も、各日をそろえて昇順で返す (9.1)', async () => {
    const { status, body } = await getDays('from=2027-12-20&to=2028-01-10');
    expect(status).toBe(200);
    expect((body as DaysJson).days.map((day) => day.date)).toEqual(datesBetween('2027-12-20', '2028-01-10'));
  });

  it('1 年（終了日が開始日の 1 年後の前日）までは受け付け、全日を返す。閏年の 366 日も 1 年に入る (9.1, 9.2)', async () => {
    const year = await getDays('from=2027-01-01&to=2027-12-31');
    expect(year.status).toBe(200);
    expect((year.body as DaysJson).days).toHaveLength(365);
    const leap = await getDays('from=2028-01-01&to=2028-12-31');
    expect(leap.status).toBe(200);
    expect((leap.body as DaysJson).days).toHaveLength(366);
    const fromLeapDay = await getDays('from=2028-02-29&to=2029-02-28');
    expect(fromLeapDay.status).toBe(200);
    expect((fromLeapDay.body as DaysJson).days).toHaveLength(366);
  });

  it('対象期間の両端の日を含む期間を返す (9.2)', async () => {
    const start = await getDays('from=1900-01-01&to=1900-01-31');
    expect(start.status).toBe(200);
    expect((start.body as DaysJson).days[0]?.date).toBe('1900-01-01');
    const end = await getDays('from=2100-12-01&to=2100-12-31');
    expect(end.status).toBe(200);
    expect((end.body as DaysJson).days.at(-1)?.date).toBe('2100-12-31');
  });

  it.each([
    ['期間の向きが逆', 'from=2027-02-01&to=2027-01-31', 'to'],
    ['366 日', 'from=2026-01-01&to=2027-01-01', 'to'],
    ['閏日からの 1 年超', 'from=2028-02-29&to=2029-03-01', 'to'],
    ['実在しない日付', 'from=2027-02-30&to=2027-03-01', 'from'],
    ['日付の形の誤り', 'from=2027-1-1&to=2027-01-31', 'from'],
    ['終了日がない', 'from=2027-01-01', 'to'],
    ['対象期間より前にかかる', 'from=1899-12-31&to=1900-01-10', 'from'],
    ['対象期間より後にかかる', 'from=2100-12-31&to=2101-01-01', 'to'],
    ['対象期間のまったく外', 'from=2101-01-01&to=2101-01-31', 'from'],
  ])('%s は 400 bad_request と項目名を返す (9.2)', async (_label, query, field) => {
    const { status, body } = await getDays(query);
    expect(status).toBe(ERROR_HTTP_STATUS.bad_request);
    expect(body).toMatchObject({ error: { code: 'bad_request', messageKey: 'error.validation', fields: { [field]: 'error.validation' } } });
  });

  it('認証なしで 200 を返す (8.7, 9.3)', async () => {
    const res = await app().request('/api/almanac/days?from=2027-01-01&to=2027-01-07', { headers: {} });
    expect(res.status).toBe(200);
  });

  it('期間のすべての日が照合した範囲に入るかを返す。範囲の外では確かめていない旨を返す (10.1)', async () => {
    const verified = async (query: string) => ((await getDays(query)).body as DaysJson).accuracy.verified;
    expect(await verified('from=2004-01-01&to=2004-01-31')).toBe(true);
    expect(await verified('from=2027-12-01&to=2027-12-31')).toBe(true);
    // 範囲の外の期間と、範囲をまたぐ期間
    expect(await verified('from=2003-12-01&to=2003-12-31')).toBe(false);
    expect(await verified('from=2003-12-15&to=2004-01-15')).toBe(false);
    expect(await verified('from=2027-12-15&to=2028-01-15')).toBe(false);
    expect(await verified('from=2033-12-01&to=2033-12-31')).toBe(false);
  });

  it('同じ期間には同じ暦を返す (9.5)', async () => {
    const first = await getDays('from=2033-08-01&to=2034-03-31');
    const second = await getDays('from=2033-08-01&to=2034-03-31');
    expect(first.status).toBe(200);
    expect((first.body as DaysJson).days).toHaveLength(243);
    expect(second.body).toEqual(first.body);
  });

  it('計算できない期間は bad_request と専用の文言のキーで返し、warn で記録する', async () => {
    failure.next = { code: 'not-computable', detail: 'no new moon in window' };
    const { status, body } = await getDays('from=2027-01-01&to=2027-01-31');
    expect(status).toBe(ERROR_HTTP_STATUS.bad_request);
    expect(body).toEqual({ error: { code: 'bad_request', messageKey: 'error.almanac-not-computable' } });
    const warning = logs.map((l) => JSON.parse(l) as Record<string, unknown>).find((l) => l['msg'] === 'almanac not computable');
    expect(warning).toMatchObject({ level: 'warn', from: '2027-01-01', to: '2027-01-31', detail: 'no new moon in window' });
  });

  it('almanac-core の入力の誤りは bad_request の error.validation にする (9.2)', async () => {
    failure.next = { code: 'invalid-input', detail: 'bad range' };
    const { status, body } = await getDays('from=2027-01-01&to=2027-01-31');
    expect(status).toBe(ERROR_HTTP_STATUS.bad_request);
    expect(body).toEqual({ error: { code: 'bad_request', messageKey: 'error.validation' } });
  });

  it('既定の今日は実行時の時計で、今日の年より後の祝日だけに「予定」の印を付ける (6.3)', async () => {
    // 日本時間の今年と翌年の元日を、実行時の時計から求める
    const thisYear = Number(new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 4));
    const ganjitsu = async (year: number) => {
      const { status, body } = await getDays(`from=${year}-01-01&to=${year}-01-01`);
      expect(status).toBe(200);
      return (body as DaysJson).days[0]?.holiday;
    };
    expect(await ganjitsu(thisYear)).toEqual({ id: 'ganjitsu', provisional: false });
    expect(await ganjitsu(thisYear + 1)).toEqual({ id: 'ganjitsu', provisional: true });
  });

  it.skipIf(PERF_SKIP)('1 年の応答が基準の時間未満 (perf 9.4)', async () => {
    // 最初の呼び出しの準備（JIT や計算ライブラリの表）を測る時間から外すため、短い期間で一度温めてから測る。
    // 並列の負荷で 1 回の測定がぶれるので、3 回測って最も短い時間を比べる。年をまたぐ 1 年（2 年分の計算）を測る
    await getDays('from=2027-01-01&to=2027-01-07');
    let elapsed = Number.POSITIVE_INFINITY;
    for (let run = 0; run < 3; run += 1) {
      const started = performance.now();
      const { status } = await getDays('from=2027-07-01&to=2028-06-30');
      elapsed = Math.min(elapsed, performance.now() - started);
      expect(status).toBe(200);
    }
    expect(elapsed).toBeLessThan(PERF_BUDGET_MS);
  }, 30_000);
});

describe('almanacRoute の今日の差し替え', () => {
  const holidaysAt = async (now: string, query: string) => {
    const res = await appAt(now).request(`/api/almanac/days?${query}`);
    expect(res.status).toBe(200);
    return holidaysOf((await res.json()) as DaysJson);
  };

  it('日付の年が今日（日本時間）の年より後の祝日に「予定」の印を付ける (6.3, 9.5)', async () => {
    // 2027 年 12 月〜2028 年 1 月。2027 年の今日では 2028 年の祝日だけが予定
    expect(await holidaysAt('2027-06-15T03:00:00Z', 'from=2027-11-01&to=2028-01-31')).toEqual([
      ['2027-11-03', { id: 'bunka-no-hi', provisional: false }],
      ['2027-11-23', { id: 'kinro-kansha-no-hi', provisional: false }],
      ['2028-01-01', { id: 'ganjitsu', provisional: true }],
      ['2028-01-10', { id: 'seijin-no-hi', provisional: true }],
    ]);
    // 今日を 2028 年にすると、2028 年の祝日も予定でなくなる。今日より前の年は予定でない
    expect(await holidaysAt('2028-03-01T00:00:00Z', 'from=2027-11-01&to=2028-01-31')).toEqual([
      ['2027-11-03', { id: 'bunka-no-hi', provisional: false }],
      ['2027-11-23', { id: 'kinro-kansha-no-hi', provisional: false }],
      ['2028-01-01', { id: 'ganjitsu', provisional: false }],
      ['2028-01-10', { id: 'seijin-no-hi', provisional: false }],
    ]);
  });

  it('今日の年は日本時間で決める。UTC の大晦日 15 時は日本時間の元日 (6.3)', async () => {
    const ganjitsu2027 = async (now: string) => (await holidaysAt(now, 'from=2027-01-01&to=2027-01-01'))[0]?.[1];
    expect(await ganjitsu2027('2026-12-31T14:59:59Z')).toEqual({ id: 'ganjitsu', provisional: true });
    expect(await ganjitsu2027('2026-12-31T15:00:00Z')).toEqual({ id: 'ganjitsu', provisional: false });
  });

  it('祝日でない日は holiday が null のまま (6.3)', async () => {
    const res = await appAt('2020-01-01T00:00:00Z').request('/api/almanac/days?from=2027-01-02&to=2027-01-02');
    const json = (await res.json()) as DaysJson;
    expect(json.days[0]?.holiday).toBeNull();
  });
});
