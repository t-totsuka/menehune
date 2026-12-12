// 月のカレンダーと日の詳細の E2E（040 の 5.4。design.md の Testing Strategy の E2E）
// (6.3, 7.1–7.3, 7.5–7.9, 8.1–8.6, 10.2, 10.4, 12.1, 12.2)。
// 今日は実行した日によって変わるので、月を書き込まず、日本時間の今日から月を求める。暦の値は同じ期間を
// 窓口（/api/almanac/days）に問い合わせた結果と画面を照らし合わせる。文言は辞書（e2e/helpers/messages.ts）から
// 引き、日付の文はアプリの formatDate（packages/i18n の format-date.ts）と同じ組み立てで作る
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { msg } from './helpers/messages';

type Locale = 'ja' | 'en';

/** 窓口の 1 日（照らし合わせに使う項目） */
interface AlmanacDayDto {
  readonly date: string;
  readonly weekday: number;
  readonly sekki: string | null;
  readonly kou: { readonly id: string; readonly day: number; readonly start: boolean };
  readonly zassetsu: readonly string[];
  readonly holiday: { readonly id: string; readonly provisional: boolean } | null;
  readonly lunar: { readonly ambiguous: boolean };
}

const ALMANAC_API = '**/api/almanac/days**';
const NARROW = { width: 375, height: 900 };

// ---- 日付（YYYY-MM-DD の文字のまま、UTC の暦として扱う） ----

/** 日本時間の今日 */
function tokyoToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

const fromUtc = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** YYYY-MM を offset か月ずらす */
function shiftMonth(month: string, offset: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return fromUtc(Date.UTC(y, m - 1 + offset, 1)).slice(0, 7);
}

/** 月の 1 日と月末 */
function monthDays(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return { from: `${month}-01`, to: fromUtc(Date.UTC(y, m, 0)) };
}

/** 曜日の ID（DayCell の data-weekday。0 が日曜） */
const WEEKDAY_IDS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
/** 月曜始まりの列の曜日 */
const COLUMNS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

/**
 * アプリの formatDate と同じ文（日付だけの値は UTC の 0 時を UTC で読む）。
 * date-long：2027年3月20日(土)／Sat, Mar 20, 2027。month-year：2027年3月／March 2027。weekday：土／Sat
 */
function formatDate(date: string, style: 'date-long' | 'month-year' | 'weekday', locale: Locale = 'ja'): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const value = new Date(Date.UTC(y, m - 1, d));
  const part = (opts: Intl.DateTimeFormatOptions, type: Intl.DateTimeFormatPartTypes): string =>
    new Intl.DateTimeFormat(locale === 'ja' ? 'ja-JP' : 'en-US', { timeZone: 'UTC', calendar: 'gregory', ...opts })
      .formatToParts(value)
      .find((p) => p.type === type)?.value ?? '';
  const weekday = part({ weekday: 'short' }, 'weekday');
  if (style === 'weekday') return weekday;
  if (locale === 'ja') return style === 'date-long' ? `${y}年${m}月${d}日(${weekday})` : `${y}年${m}月`;
  return style === 'date-long' ? `${weekday}, ${part({ month: 'short' }, 'month')} ${d}, ${y}` : `${part({ month: 'long' }, 'month')} ${y}`;
}

/** 移動のボタンの名前（「次の月（2027年1月）」） */
function navName(labelKey: string, target: string, locale: Locale = 'ja'): string {
  return msg(labelKey, locale) + msg('calendar.nav.target', locale).replace('{month}', formatDate(`${target}-01`, 'month-year', locale));
}

// ---- 窓口 ----

async function fetchAlmanac(request: APIRequestContext, from: string, to: string): Promise<AlmanacDayDto[]> {
  const res = await request.get(`/api/almanac/days?${new URLSearchParams({ from, to }).toString()}`);
  expect(res.status(), await res.text()).toBe(200);
  return ((await res.json()) as { days: AlmanacDayDto[] }).days;
}

// ---- 画面の部品 ----

function screen(page: Page, locale: Locale = 'ja') {
  const main = page.getByRole('main');
  return {
    main,
    h1: main.getByRole('heading', { level: 1 }),
    h2: main.getByRole('heading', { level: 2 }).first(),
    /** PC の表（広い幅で見える） */
    full: main.locator('table[data-layout="full"]'),
    /** 狭い幅の格子 */
    grid: main.getByRole('grid'),
    alert: main.getByRole('alert'),
    status: main.locator('[data-calendar-status]'),
    notice: main.getByText(msg('calendar.month-invalid', locale), { exact: true }),
  };
}

/** PC の表で、その日のマス（td） */
function fullCell(page: Page, date: string): Locator {
  return page.locator('table[data-layout="full"] td').filter({ has: page.locator(`a[href="/calendar/${date}"]`) });
}

/** PC の表の各マスの日付と列（0 が月曜）と data-weekday、祝日の印の有無を、表の並びで読む */
async function readFullGrid(page: Page) {
  return page.locator('table[data-layout="full"] tbody').evaluate((tbody) =>
    [...tbody.querySelectorAll('tr')].flatMap((tr) =>
      [...tr.querySelectorAll('td')].flatMap((td, column) => {
        const link = td.querySelector('a[href^="/calendar/"]');
        const cell = td.querySelector('[data-day-cell]');
        if (link === null || cell === null) return [];
        return [
          {
            date: (link.getAttribute('href') ?? '').slice('/calendar/'.length),
            column,
            weekday: cell.getAttribute('data-weekday'),
            holiday: cell.hasAttribute('data-holiday'),
          },
        ];
      }),
    ),
  );
}

/**
 * ページの読み込み直しを見張る（astro-events.spec.ts と同じ）。window に目印を置き、文書の読み込み（load）を数える。
 * 読み込み直すと目印が消え、load が数えられる
 */
async function watchReload(page: Page): Promise<() => Promise<void>> {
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
  };
}

test.describe('月のカレンダー', () => {
  test('開くと今月が月曜始まりの格子で出て、曜日と祝日の印は実際の日に合う。次の月に移ると読み込み直さずに URL に月が付く (7.1, 7.3, 7.6)', async ({
    page,
    request,
  }) => {
    const today = tokyoToday();
    const month = today.slice(0, 7);
    const next = shiftMonth(month, 1);
    const { from, to } = monthDays(month);
    const days = await fetchAlmanac(request, from, to);

    await page.goto('/calendar');
    const s = screen(page);
    await expect(s.h1).toHaveText(msg('screen.calendar-month.title'));
    await expect(s.h2).toHaveText(formatDate(from, 'month-year'));
    await expect(s.notice).toHaveCount(0);
    // 曜日の見出しは月曜から（2024-01-01 は月曜）
    await expect(s.full.locator('thead th')).toHaveText(COLUMNS.map((_, i) => formatDate(`2024-01-0${i + 1}`, 'weekday')));

    // 月の全日が並び、列と data-weekday が実際の曜日に合い、祝日の印は窓口の祝日の日だけ (7.3)
    const cells = await readFullGrid(page);
    expect(cells.map((c) => c.date)).toEqual(days.map((d) => d.date));
    for (const [i, day] of days.entries()) {
      const cell = cells[i]!;
      const weekday = WEEKDAY_IDS[day.weekday]!;
      expect(cell.weekday, day.date).toBe(weekday);
      expect(COLUMNS[cell.column], day.date).toBe(weekday);
      expect(cell.holiday, day.date).toBe(day.holiday !== null);
    }
    // 今日のマスに aria-current と「今日」の印
    const todayCell = fullCell(page, today);
    await expect(todayCell).toHaveAttribute('aria-current', 'date');
    await expect(todayCell.getByText(msg('calendar.today'), { exact: true })).toBeVisible();
    // URL は初めの表示では書き換えない
    expect(new URL(page.url()).search).toBe('');

    // 次の月に移る (7.6)
    const assertNoReload = await watchReload(page);
    await s.main.getByRole('button', { name: navName('calendar.nav.next', next), exact: true }).click();
    await expect(s.h2).toHaveText(formatDate(`${next}-01`, 'month-year'));
    await expect(page).toHaveURL(new RegExp(`/calendar\\?month=${next}$`));
    await expect(s.status).toHaveText(msg('calendar.nav.shown').replace('{month}', formatDate(`${next}-01`, 'month-year')));
    expect((await readFullGrid(page)).map((c) => c.date)).toEqual(
      (await fetchAlmanac(request, monthDays(next).from, monthDays(next).to)).map((d) => d.date),
    );
    await assertNoReload();

    // 「今月」で戻る。ほかのパラメータは残る
    await s.main.getByRole('button', { name: navName('calendar.nav.this-month', month), exact: true }).click();
    await expect(s.h2).toHaveText(formatDate(from, 'month-year'));
    await expect(page).toHaveURL(new RegExp(`/calendar\\?month=${month}$`));
    await assertNoReload();
  });

  test('次の月に移ってから日の詳細へ行き、ブラウザの「戻る」で戻ると、URL の月を出す (7.6)', async ({ page }) => {
    const month = tokyoToday().slice(0, 7);
    const next = shiftMonth(month, 1);
    const first = `${next}-01`;

    await page.goto('/calendar');
    const s = screen(page);
    await expect(s.h2).toHaveText(formatDate(`${month}-01`, 'month-year'));
    await s.main.getByRole('button', { name: navName('calendar.nav.next', next), exact: true }).click();
    await expect(s.h2).toHaveText(formatDate(first, 'month-year'));
    await expect(page).toHaveURL(new RegExp(`/calendar\\?month=${next}$`));

    await fullCell(page, first).getByRole('link', { name: formatDate(first, 'date-long') }).click();
    await expect(page).toHaveURL(new RegExp(`/calendar/${first}$`));
    await expect(s.h1).toHaveText(formatDate(first, 'date-long'));

    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/calendar\\?month=${next}$`));
    await expect(s.h2).toHaveText(formatDate(first, 'month-year'));
    expect((await readFullGrid(page))[0]?.date).toBe(first);
  });

  test('翌年の 3 月は春分の日に祝日の名前と「予定」の印、二十四節気と雑節の印が名前とともに出る。今年の 3 月は「予定」が付かない (6.3, 7.2, 7.5)', async ({
    page,
    request,
  }) => {
    const year = Number(tokyoToday().slice(0, 4));
    for (const [month, provisional] of [
      [`${year + 1}-03`, true],
      [`${year}-03`, false],
    ] as const) {
      const { from, to } = monthDays(month);
      const days = await fetchAlmanac(request, from, to);
      const shunbunDay = days.find((d) => d.holiday?.id === 'shunbun-no-hi');
      expect(shunbunDay, `${month} has 春分の日`).toBeDefined();
      const shunbun = shunbunDay!;
      // 春分の日は春分の日と同じ日 (6.4)。予定の印は今日の年より後の年だけ (6.3)
      expect(shunbun.sekki).toBe('shunbun');
      expect(shunbun.holiday?.provisional).toBe(provisional);

      await page.goto(`/calendar?month=${month}`);
      const s = screen(page);
      await expect(s.h2).toHaveText(formatDate(from, 'month-year'));
      await expect(s.notice).toHaveCount(0);

      const cell = fullCell(page, shunbun.date);
      await expect(cell.locator('[data-day-cell]')).toHaveAttribute('data-holiday', '');
      const holiday = cell.locator('[data-holiday-name]');
      await expect(holiday).toContainText(msg('holiday.shunbun-no-hi'));
      await expect(holiday.getByText(msg('holiday.provisional'), { exact: true })).toHaveCount(provisional ? 1 : 0);
      // 二十四節気の印 (7.5)
      await expect(cell.locator('[data-mark="sekki"]')).toHaveText(`◆${msg('sekki.shunbun')}`);

      // 雑節の印は、窓口の雑節の日すべてに名前とともに出る（3 月は彼岸入りと春社日のどちらかが必ずある）
      const zassetsuDays = days.filter((d) => d.zassetsu.length > 0);
      expect(zassetsuDays.length).toBeGreaterThan(0);
      for (const day of zassetsuDays) {
        await expect(fullCell(page, day.date).locator('[data-mark="zassetsu"]')).toHaveText(day.zassetsu.map((id) => `■${msg(`zassetsu.${id}`)}`));
      }
      // 七十二候の始まりの日の印
      for (const day of days.filter((d) => d.kou.start)) {
        await expect(fullCell(page, day.date).locator('[data-mark="kou"]')).toHaveText(`◇${msg(`kou.${day.kou.id}`)}`);
      }
      // 凡例 (7.5)
      await expect(s.main.getByText(msg('calendar.legend.provisional'), { exact: true })).toBeVisible();
    }
  });

  for (const query of ['1899-12', '2101-01', '2027-13', 'abc']) {
    test(`月の指定が ${query} のときは、今月を出して案内する (7.9)`, async ({ page }) => {
      const month = tokyoToday().slice(0, 7);
      await page.goto(`/calendar?month=${query}`);
      const s = screen(page);
      await expect(s.h2).toHaveText(formatDate(`${month}-01`, 'month-year'));
      await expect(s.notice).toBeVisible();
      await expect(fullCell(page, tokyoToday())).toHaveAttribute('aria-current', 'date');
    });
  }

  // 初めの月はサーバで読むので、差し替えられない。ブラウザから送る月の移動の暦の要求だけを差し替える
  const FAILURES = [
    { status: 429, body: { error: { code: 'rate_limited', messageKey: 'error.rate-limited', retryAfterSeconds: 30 } }, key: 'error.rate-limited' },
    { status: 500, body: { error: { code: 'internal', messageKey: 'error.server' } }, key: 'error.server' },
  ] as const;
  for (const failure of FAILURES) {
    test(`月の移動の暦の要求が ${failure.status} を返すと、前の月の格子を残して警告を出し、URL は変えない (12.1, 12.2)`, async ({
      page,
    }) => {
      const month = tokyoToday().slice(0, 7);
      const next = shiftMonth(month, 1);
      await page.route(ALMANAC_API, (route) =>
        route.fulfill({ status: failure.status, contentType: 'application/json', body: JSON.stringify(failure.body) }),
      );
      await page.goto('/calendar');
      const s = screen(page);
      await expect(s.h2).toHaveText(formatDate(`${month}-01`, 'month-year'));
      await expect(s.alert).toHaveCount(0);
      const before = await readFullGrid(page);

      await s.main.getByRole('button', { name: navName('calendar.nav.next', next), exact: true }).click();
      await expect(s.alert).toHaveText(msg(failure.key));
      await expect(s.h2).toHaveText(formatDate(`${month}-01`, 'month-year'));
      expect(await readFullGrid(page)).toEqual(before);
      expect(new URL(page.url()).search).toBe('');
    });
  }

  test('狭い幅では小さなマスの格子で日を選べて、選んだ日の要約と日の詳細へのリンクが格子の下に出る (7.8)', async ({ page }) => {
    await page.setViewportSize(NARROW);
    const today = tokyoToday();
    const month = today.slice(0, 7);
    await page.goto('/calendar');
    const s = screen(page);
    const summary = s.main.getByRole('region', { name: msg('calendar.summary-label') });
    await expect(s.grid).toBeVisible();
    await expect(s.grid).toHaveAccessibleName(msg('calendar.grid-label').replace('{month}', formatDate(`${month}-01`, 'month-year')));
    await expect(s.full).toBeHidden();

    // 初めは今日を選んでいる
    const button = (date: string) => s.grid.locator(`button[data-date="${date}"]`);
    await expect(button(today)).toHaveAttribute('tabindex', '0');
    await expect(summary.getByRole('heading', { level: 3 })).toHaveText(formatDate(today, 'date-long'));

    // 今日でない日（今日が 1 日なら 2 日、ほかは 1 日）を押して選ぶ
    const picked = today.endsWith('-01') ? `${month}-02` : `${month}-01`;
    await button(picked).click();
    await expect(button(picked)).toHaveAttribute('tabindex', '0');
    await expect(button(today)).toHaveAttribute('tabindex', '-1');
    await expect(s.grid.locator('td[aria-selected="true"] button')).toHaveAttribute('data-date', picked);
    await expect(summary.getByRole('heading', { level: 3 })).toHaveText(formatDate(picked, 'date-long'));

    // 矢印キーで次の日へ（フォーカスも移る）
    const following = `${month}-${String(Number(picked.slice(8)) + 1).padStart(2, '0')}`;
    await page.keyboard.press('ArrowRight');
    await expect(button(following)).toBeFocused();
    await expect(summary.getByRole('heading', { level: 3 })).toHaveText(formatDate(following, 'date-long'));

    // 要約のリンクで日の詳細へ
    await summary.getByRole('link', { name: msg('calendar.open-day-detail') }).click();
    await expect(page).toHaveURL(new RegExp(`/calendar/${following}$`));
    await expect(s.h1).toHaveText(formatDate(following, 'date-long'));
  });

  test.describe('英語の表示', () => {
    test.use({ locale: 'en-US' });

    test('月のカレンダーと日の詳細が英語で出る (6.5, 10.4)', async ({ page, request }) => {
      const month = `${Number(tokyoToday().slice(0, 4)) + 1}-03`;
      const days = await fetchAlmanac(request, monthDays(month).from, monthDays(month).to);
      const shunbun = days.find((d) => d.holiday?.id === 'shunbun-no-hi')!;

      await page.goto(`/calendar?month=${month}`);
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      const s = screen(page, 'en');
      await expect(s.h1).toHaveText(msg('screen.calendar-month.title', 'en'));
      await expect(s.h2).toHaveText(formatDate(`${month}-01`, 'month-year', 'en'));
      await expect(s.full.locator('thead th').first()).toHaveText(formatDate('2024-01-01', 'weekday', 'en'));
      const cell = fullCell(page, shunbun.date);
      await expect(cell.locator('[data-holiday-name]')).toHaveText(`${msg('holiday.shunbun-no-hi', 'en')} ${msg('holiday.provisional', 'en')}`);
      await expect(cell.locator('[data-mark="sekki"]')).toHaveText(`◆${msg('sekki.shunbun', 'en')}`);
      await expect(
        s.main.getByRole('button', { name: navName('calendar.nav.next', shiftMonth(month, 1), 'en'), exact: true }),
      ).toBeVisible();

      await cell.getByRole('link', { name: formatDate(shunbun.date, 'date-long', 'en') }).click();
      await expect(page).toHaveURL(new RegExp(`/calendar/${shunbun.date}$`));
      await expect(s.h1).toHaveText(formatDate(shunbun.date, 'date-long', 'en'));
      await expect(s.main.getByRole('link', { name: msg('screen.day-detail.back-to-calendar', 'en') })).toBeVisible();
      await expect(s.main.getByRole('heading', { level: 2, name: msg('screen.day-detail.almanac', 'en') })).toBeVisible();
      await expect(s.main.locator('[data-item="kou"] dd')).toHaveText(
        msg('almanac.kou-period-day', 'en').replace('{name}', msg(`kou.${shunbun.kou.id}`, 'en')).replace('{day}', String(shunbun.kou.day)),
      );
    });
  });
});

test.describe('日の詳細', () => {
  test('月のカレンダーの日付から移ると、見出しが日付で、七十二候の n 日目と出没の 4 行が出て、月のカレンダーに戻れる (7.7, 8.1–8.5)', async ({
    page,
    request,
  }) => {
    // 翌年の 3 月で、候の 2 日目以降の日（春分の日の 2 日後。候の始まりの日ではなく、次の節気（清明）までの間なので節気の日でもない）
    const month = `${Number(tokyoToday().slice(0, 4)) + 1}-03`;
    const days = await fetchAlmanac(request, monthDays(month).from, monthDays(month).to);
    const index = days.findIndex((d) => d.holiday?.id === 'shunbun-no-hi');
    const day = days[index + 2]!;
    expect(day.kou.day).toBeGreaterThan(1);

    await page.goto(`/calendar?month=${month}`);
    await fullCell(page, day.date).getByRole('link', { name: formatDate(day.date, 'date-long') }).click();
    await expect(page).toHaveURL(new RegExp(`/calendar/${day.date}$`));
    const s = screen(page);
    await expect(s.h1).toHaveText(formatDate(day.date, 'date-long'));

    // 暦 (8.2, 8.3)：毎日の項目（六曜、旧暦、月齢、七十二候）と、値のある日だけの項目（二十四節気、雑節、祝日）。
    // 値のある項目は窓口のその日の値から決める（年によっては春社日や休日に当たる）。節気の日ではないので、
    // 少なくとも二十四節気の項目は見出しごと出ない
    expect(day.sekki).toBeNull();
    const expected: { id: string; label: string }[] = [
      { id: 'rokuyo', label: msg('rokuyo.label') },
      { id: 'lunar', label: msg('lunar-month.label') },
      { id: 'moon', label: msg('almanac.moon') },
      { id: 'kou', label: msg('kou.label') },
    ];
    if (day.zassetsu.length > 0) expected.push({ id: 'zassetsu', label: msg('zassetsu.label') });
    if (day.holiday !== null) expected.push({ id: 'holiday', label: msg('almanac.holiday') });
    const almanac = s.main.getByRole('region', { name: msg('screen.day-detail.almanac') });
    const items = almanac.locator('[data-item]');
    await expect(items).toHaveCount(expected.length);
    expect(await items.evaluateAll((els) => els.map((el) => el.getAttribute('data-item')))).toEqual(expected.map((item) => item.id));
    await expect(items.locator('dt')).toHaveText(expected.map((item) => item.label));
    await expect(almanac.locator('[data-item="sekki"]')).toHaveCount(0);
    await expect(almanac.getByText(msg('sekki.label'), { exact: true })).toHaveCount(0);
    if (day.zassetsu.length > 0) {
      await expect(almanac.locator('[data-item="zassetsu"] dd')).toHaveText(day.zassetsu.map((id) => msg(`zassetsu.${id}`)).join(msg('common.list-separator')));
    }
    await expect(almanac.locator('[data-item="kou"] dd')).toHaveText(
      msg('almanac.kou-period-day').replace('{name}', msg(`kou.${day.kou.id}`)).replace('{day}', String(day.kou.day)),
    );

    // 日月の出没の 4 行 (8.4)
    const riseSet = s.main.getByRole('region', { name: msg('screen.day-detail.rise-set') });
    await expect(riseSet.locator('dl > div dt')).toHaveText(
      ['astro.riseset.sunrise', 'astro.riseset.sunset', 'astro.riseset.moonrise', 'astro.riseset.moonset'].map((key) => msg(key)),
    );

    // 戻るリンク (8.5)
    await s.main.getByRole('link', { name: msg('screen.day-detail.back-to-calendar') }).click();
    await expect(page).toHaveURL(new RegExp(`/calendar\\?month=${month}$`));
    await expect(s.h2).toHaveText(formatDate(`${month}-01`, 'month-year'));
  });

  test('旧暦 2033 年問題の期間の日は注記が出て、期間の外の日は出ない (10.2)', async ({ page }) => {
    await page.goto('/calendar/2033-12-25');
    const note = page.getByRole('main').getByText(msg('almanac.note.lunar-2033'), { exact: true });
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(formatDate('2033-12-25', 'date-long'));
    await expect(note).toBeVisible();

    await page.goto('/calendar/2034-03-20');
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(formatDate('2034-03-20', 'date-long'));
    await expect(note).toHaveCount(0);
  });

  for (const date of ['2101-01-01', '1899-12-31', '2027-02-30', 'abc']) {
    test(`${date} は見つからないページ（404）になる (8.6)`, async ({ page }) => {
      const response = await page.goto(`/calendar/${date}`);
      expect(response?.status()).toBe(404);
      await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(msg('error.not-found'));
    });
  }
});
