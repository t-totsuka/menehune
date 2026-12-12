// 「天文現象」の画面の E2E（030 の 5.3。design.md の Testing Strategy の E2E）(6.1, 6.3–6.6, 6.8, 6.9, 11.1, 11.2)。
// 日付は実行した日によって変わるので、月や件数を書き込まず、日本時間の今日から期間を求め、
// 同じ期間を窓口（/api/astronomy/events）に問い合わせた結果と画面を照らし合わせる。
// 文言は辞書（e2e/helpers/messages.ts）から引き、テストに書き写さない
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { collectLayoutIssues, pageHorizontalOverflow } from './helpers/layout-checks';
import { msg } from './helpers/messages';

type Locale = 'ja' | 'en';

/** 窓口の 1 件（API の EventDto のうち、照らし合わせに使う項目） */
interface EventDto {
  readonly id: string;
  readonly kind: string;
  readonly type: string;
  readonly date: string;
  readonly bodies: readonly string[];
}

const PATH = '/astro-events';
const EVENTS_API = '**/api/astronomy/events**';

// ---- 日付（YYYY-MM-DD の文字のまま、UTC の暦として足し引きする） ----

/** 日本時間の今日 */
function tokyoToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

const toUtc = (date: string): number => Date.parse(`${date}T00:00:00Z`);
const fromUtc = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const DAY_MS = 86_400_000;

function addDays(date: string, days: number): string {
  return fromUtc(toUtc(date) + days * DAY_MS);
}

/** その日を含む月の 1 日と月末。offset で前後の月にずらす */
function monthRange(date: string, offset = 0): { from: string; to: string } {
  const [y, m] = date.split('-').map(Number) as [number, number];
  const first = Date.UTC(y, m - 1 + offset, 1);
  const last = Date.UTC(y, m + offset, 0);
  return { from: fromUtc(first), to: fromUtc(last) };
}

/** 同じ月日の翌年（2 月 29 日は 3 月 1 日になる。どちらでも 1 年より長い） */
function nextYearSameDay(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return fromUtc(Date.UTC(y + 1, m - 1, d));
}

// ---- 期待する表示 ----

/** 期間（と種類）の現象を窓口から受け取る */
async function fetchEvents(request: APIRequestContext, from: string, to: string, kinds?: readonly string[]): Promise<EventDto[]> {
  const params = new URLSearchParams({ from, to });
  if (kinds !== undefined) params.set('kinds', kinds.join(','));
  const res = await request.get(`/api/astronomy/events?${params.toString()}`);
  expect(res.status(), await res.text()).toBe(200);
  const body = (await res.json()) as { events: EventDto[] };
  return body.events;
}

/** 現象の名前（Web の eventTitle と同じく、{body}／{body1}／{body2} に天体の名前を入れる） */
function eventTitle(event: EventDto, locale: Locale): string {
  const [first, second] = event.bodies;
  const name = (body: string | undefined) => (body === undefined ? '' : msg(`astro.body.${body}`, locale));
  return msg(`astro.event.${event.type}`, locale)
    .replaceAll('{body1}', name(first))
    .replaceAll('{body2}', name(second))
    .replaceAll('{body}', name(first));
}

function countText(count: number, locale: Locale): string {
  return count === 1 ? msg('event-list.result-count-one', locale) : msg('event-list.result-count', locale).replace('{count}', String(count));
}

function daysText(days: number, locale: Locale): string {
  if (days === 0) return msg('event-list.today', locale);
  return days === 1 ? msg('event-list.days-later-one', locale) : msg('event-list.days-later', locale).replace('{count}', String(days));
}

// ---- 画面の部品 ----

function screen(page: Page, locale: Locale) {
  const main = page.getByRole('main');
  return {
    from: main.getByLabel(msg('event-list.from', locale), { exact: true }),
    to: main.getByLabel(msg('event-list.to', locale), { exact: true }),
    kinds: main.getByRole('group', { name: msg('event-list.kinds', locale) }),
    count: main.getByRole('status'),
    list: main.getByRole('list', { name: msg('screen.astro-events.list', locale) }),
    rows: main.getByRole('list', { name: msg('screen.astro-events.list', locale) }).getByRole('listitem'),
    alert: main.getByRole('alert'),
  };
}

/** 一覧と件数が、窓口の結果と同じ並びと名前で出ていることを確かめる (6.1, 6.2, 6.9) */
async function expectEvents(page: Page, locale: Locale, events: readonly EventDto[]) {
  const s = screen(page, locale);
  await expect(s.count).toHaveText(countText(events.length, locale));
  await expect(s.rows).toHaveCount(events.length);
  // 各行の現象の名前と種類の名前（日時の昇順は窓口の並びのまま）
  await expect(s.rows).toContainText(events.map((e) => eventTitle(e, locale)));
  await expect(s.rows).toContainText(events.map((e) => msg(`astro.kind.${e.kind}`, locale)));
}

/** 種類の選択肢の値（画面の並び） */
async function kindValues(page: Page, locale: Locale): Promise<string[]> {
  return screen(page, locale).kinds.getByRole('checkbox').evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value));
}

/**
 * ページの読み込み直しを見張る。ブラウザの window に目印を置き、文書の読み込み（load）を数える。
 * 読み込み直すと目印が消え、load が数えられる。framenavigated は数えない（Next のルータが
 * history.replaceState で URL の状態を書き換えるだけの、同じ文書の中の移動でも起きるため）
 */
async function watchReload(page: Page): Promise<() => Promise<void>> {
  const url = page.url();
  await page.evaluate(() => {
    (window as unknown as { __noReload?: boolean }).__noReload = true;
  });
  let loads = 0;
  page.on('load', () => {
    loads += 1;
  });
  return async () => {
    expect(loads, 'page reloaded').toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload)).toBe(true);
    expect(page.url()).toBe(url);
  };
}

test.describe('天文現象の画面', () => {
  test('開くと今月の現象が全種類で並び、件数が出る。日英を切り替えると種類と現象の名前が変わる (6.1, 6.2, 6.9)', async ({
    page,
    request,
  }) => {
    const { from, to } = monthRange(tokyoToday());
    const events = await fetchEvents(request, from, to);
    // 月相だけでも毎月 3 件以上あるので、空の月はない
    expect(events.length).toBeGreaterThan(0);

    await page.goto(PATH);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(msg('screen.astro-events.title'));
    const ja = screen(page, 'ja');
    await expect(ja.from).toHaveValue(from);
    await expect(ja.to).toHaveValue(to);
    // 種類ははじめすべて選ばれている
    const kinds = await kindValues(page, 'ja');
    expect(kinds.length).toBeGreaterThan(0);
    for (const kind of kinds) {
      await expect(ja.kinds.getByRole('checkbox', { name: msg(`astro.kind.${kind}`, 'ja') })).toBeChecked();
    }
    await expectEvents(page, 'ja', events);

    // 英語に切り替える (6.9)
    await page.getByRole('group', { name: msg('toggle.lang.label', 'ja') }).getByRole('button', { name: msg('toggle.lang.en') }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(msg('screen.astro-events.title', 'en'));
    const en = screen(page, 'en');
    for (const kind of kinds) {
      await expect(en.kinds.getByRole('checkbox', { name: msg(`astro.kind.${kind}`, 'en') })).toBeChecked();
    }
    await expectEvents(page, 'en', events);
  });

  test('期間と種類を変えると読み込み直さずに一覧と件数が変わり、1 年より長い期間は案内が出て一覧は変わらない (6.3, 6.4)', async ({
    page,
    request,
  }) => {
    const today = tokyoToday();
    const next = monthRange(today, 1);
    await page.goto(PATH);
    const s = screen(page, 'ja');
    await expect(s.from).toHaveValue(monthRange(today).from);
    const assertNoReload = await watchReload(page);

    // 期間を翌月にする（終了日を先に動かし、途中で開始日が終了日より後にならないようにする）
    await s.to.fill(next.to);
    await s.from.fill(next.from);
    await expectEvents(page, 'ja', await fetchEvents(request, next.from, next.to));

    // 種類を 1 つ外す
    const kinds = await kindValues(page, 'ja');
    const removed = 'moon-phase';
    expect(kinds).toContain(removed);
    await s.kinds.getByRole('checkbox', { name: msg(`astro.kind.${removed}`) }).uncheck();
    const narrowed = await fetchEvents(
      request,
      next.from,
      next.to,
      kinds.filter((k) => k !== removed),
    );
    await expectEvents(page, 'ja', narrowed);
    expect(narrowed.some((e) => e.kind === removed)).toBe(false);
    await assertNoReload();

    // 終了日を 1 年と 1 日先にする（開始日から数えて 366 日以上）。要求を送らず、案内を出し、一覧はそのまま (6.4)
    const requests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/astronomy/events')) requests.push(req.url());
    });
    const before = await s.rows.allTextContents();
    await s.to.fill(nextYearSameDay(next.from));
    await expect(page.getByRole('main').getByText(msg('event-list.period-too-long'))).toBeVisible();
    await expect(s.from).toHaveAttribute('aria-invalid', 'true');
    await expect(s.to).toHaveAttribute('aria-invalid', 'true');
    await expect(s.count).toHaveText(countText(narrowed.length, 'ja'));
    expect(await s.rows.allTextContents()).toEqual(before);
    expect(requests).toEqual([]);
    await assertNoReload();
  });

  test('開始日を今日より前にすると、今日より前の現象に「過去」の印が出て日数は出ず、今日以降には日数が出る (6.5, 6.6)', async ({
    page,
    request,
  }) => {
    const today = tokyoToday();
    // 前月の 1 日から 30 日後まで（今日より前にも後にも、必ず月相がある）
    const from = monthRange(today, -1).from;
    const to = addDays(today, 30);
    const events = await fetchEvents(request, from, to);
    expect(events.some((e) => e.date < today)).toBe(true);
    expect(events.some((e) => e.date >= today)).toBe(true);

    await page.goto(PATH);
    const s = screen(page, 'ja');
    await expect(s.from).toHaveValue(monthRange(today).from);
    await s.to.fill(to);
    await s.from.fill(from);
    await expectEvents(page, 'ja', events);

    for (const [i, event] of events.entries()) {
      const row = s.rows.nth(i);
      if (event.date < today) {
        await expect(row.getByText(msg('event-list.past'), { exact: true })).toBeVisible();
        await expect(row.locator('[data-days]')).toHaveCount(0);
      } else {
        const days = Math.round((toUtc(event.date) - toUtc(today)) / DAY_MS);
        await expect(row.getByText(msg('event-list.past'), { exact: true })).toHaveCount(0);
        await expect(row.locator('[data-days]')).toHaveText(daysText(days, 'ja'));
      }
    }
  });

  // 020 から持ち越した「API のエラーを画面に出す」の E2E。ブラウザから送る絞り込みの要求だけを差し替える
  // （最初の一覧はサーバで読むので、差し替えの影響を受けない）
  const FAILURES = [
    { status: 429, body: { error: { code: 'rate_limited', messageKey: 'error.rate-limited', retryAfterSeconds: 30 } }, key: 'error.rate-limited' },
    { status: 500, body: { error: { code: 'internal', messageKey: 'error.server' } }, key: 'error.server' },
  ] as const;
  for (const locale of ['ja', 'en'] as const) {
    test.describe(`${locale} の表示`, () => {
      test.use({ locale: locale === 'ja' ? 'ja-JP' : 'en-US' });
      for (const failure of FAILURES) {
        test(`絞り込みの要求が ${failure.status} を返すと、${locale} の文言の警告が出る (11.1, 11.2)`, async ({ page }) => {
          await page.route(EVENTS_API, (route) =>
            route.fulfill({ status: failure.status, contentType: 'application/json', body: JSON.stringify(failure.body) }),
          );
          await page.goto(PATH);
          await expect(page.locator('html')).toHaveAttribute('lang', locale);
          const s = screen(page, locale);
          await expect(s.rows.first()).toBeVisible();
          await expect(s.alert).toHaveCount(0);

          await s.kinds.getByRole('checkbox', { name: msg('astro.kind.moon-phase', locale) }).uncheck();
          await expect(s.alert).toHaveText(msg(failure.key, locale));
          // 一覧と件数の代わりに警告を出す
          await expect(s.list).toHaveCount(0);
          await expect(s.count).toHaveText('');
        });
      }
    });
  }

  test('ログインしていなくても全体が見え、狭い幅でもはみ出さない (6.8)', async ({ page, context }) => {
    // Cookie のない新しいコンテキスト（未ログイン）。幅ごとのはみ出しは overflow.spec.ts の PAGES でも確かめる
    expect(await context.cookies()).toEqual([]);
    await page.setViewportSize({ width: 360, height: 900 });
    const response = await page.goto(PATH);
    expect(response?.status()).toBe(200);
    const s = screen(page, 'ja');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(msg('screen.astro-events.title'));
    await expect(page.getByRole('heading', { level: 2, name: msg('screen.astro-events.list') })).toBeVisible();
    await expect(page.getByText(msg('screen.astro-events.lead'))).toBeVisible();
    await expect(page.getByRole('main').getByRole('group', { name: msg('event-list.period') })).toBeVisible();
    await expect(s.kinds).toBeVisible();
    await expect(s.from).toBeVisible();
    await expect(s.to).toBeVisible();
    await expect(s.rows.first()).toBeVisible();
    await expect(s.count).not.toHaveText('');

    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    expect(await page.evaluate(pageHorizontalOverflow)).toBe(0);
    expect(await page.evaluate(collectLayoutIssues)).toEqual([]);
  });
});
