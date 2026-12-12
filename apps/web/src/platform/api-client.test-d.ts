// 型テスト (2.4)：API の応答の形と Web での使い方が合わないと、型検査（pnpm typecheck）が失敗する。
// このファイルは実行しない。tsc が検査する
import type { ApiClient } from './api-client';

export async function readHealth(client: ApiClient): Promise<string> {
  const res = await client.api.health.$get();
  if (res.status === 200) {
    const body = await res.json();
    // @ts-expect-error 稼働の確認の応答に uptime はない
    void body.uptime;
    return `${body.status}/${body.db}`;
  }
  const body = await res.json();
  // @ts-expect-error エラーの応答は共通の形で、status はない
  void body.status;
  return body.error.messageKey;
}

export async function readMissingRoute(client: ApiClient): Promise<void> {
  // @ts-expect-error API にない窓口は呼べない
  await client.api.nothing.$get();
}

// 030 の 3.2：天文の 2 つの窓口の 200 の応答の型が、AppType から推論できる (8.1, 8.2)
export async function readAstronomyEvents(client: ApiClient): Promise<string> {
  const res = await client.api.astronomy.events.$get({ query: { from: '2027-01-01', to: '2027-01-31', kinds: 'moon-phase' } });
  // エラーの応答は ApiError を投げて返すので型に現れない（Web は readApiErrorMessageKey で読む）
  if (!res.ok) return 'failed';
  const body = await res.json();
  const verified: boolean = body.accuracy.verified;
  const first = body.events[0];
  if (first === undefined) return `${body.from}/${body.to}/${String(verified)}`;
  const bodies: readonly string[] = first.bodies;
  // @ts-expect-error 現象の時刻は文字列（UTC の ISO 8601）
  const at: number = first.at;
  return `${first.id}/${first.kind}/${first.type}/${first.date}/${bodies.join('-')}/${String(at)}`;
}

export async function readAstronomyRiseSet(client: ApiClient): Promise<string> {
  // tz は省略できる（日本時間）
  const res = await client.api.astronomy['rise-set'].$get({ query: { date: '2027-01-10', lat: '35.6581', lon: '139.7414' } });
  // エラーの応答は ApiError を投げて返すので型に現れない（Web は readApiErrorMessageKey で読む）
  if (!res.ok) return 'failed';
  const body = await res.json();
  // 起こらない項目は null
  const sunrise: string | null = body.sun.rise;
  // @ts-expect-error 起こらない項目があるので、時刻は string だけではない
  const moonset: string = body.moon.set;
  const above: boolean = body.sun.aboveHorizonAtStart && body.moon.aboveHorizonAtStart;
  return `${body.date}/${body.timeZone}/${String(sunrise)}/${moonset}/${String(above)}/${String(body.accuracy.verified)}`;
}

export async function readRiseSetWithoutLocation(client: ApiClient): Promise<void> {
  // @ts-expect-error 緯度と経度は必須（東京を既定にしない）
  await client.api.astronomy['rise-set'].$get({ query: { date: '2027-01-10' } });
}

// 040 の 3.1：暦の窓口の 200 の応答の型が、AppType から推論できる (9.1, 6.3, 10.1)
export async function readAlmanacDays(client: ApiClient): Promise<string> {
  const res = await client.api.almanac.days.$get({ query: { from: '2027-01-01', to: '2027-01-31' } });
  // エラーの応答は ApiError を投げて返すので型に現れない（Web は readApiErrorMessageKey で読む）
  if (!res.ok) return 'failed';
  const body = await res.json();
  const verified: boolean = body.accuracy.verified;
  const first = body.days[0];
  if (first === undefined) return String(verified);
  // 祝日のない日は null。祝日は ID と「予定」の印
  const provisional: boolean | undefined = first.holiday?.provisional;
  // @ts-expect-error 祝日は ID の文字列ではなく、ID と「予定」の印の組
  const holiday: string | null = first.holiday;
  const zassetsu: readonly string[] = first.zassetsu;
  const moonAge: number = first.moonAge;
  return `${first.date}/${String(first.weekday)}/${first.rokuyo}/${String(first.lunar.month)}/${first.kou.id}/${String(first.sekki)}/${zassetsu.join(',')}/${String(moonAge)}/${String(provisional)}/${String(holiday)}`;
}

export async function readAlmanacDaysWithoutTo(client: ApiClient): Promise<void> {
  // @ts-expect-error 終了日は必須
  await client.api.almanac.days.$get({ query: { from: '2027-01-01' } });
}
