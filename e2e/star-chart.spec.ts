// 「星図」の画面の E2E（050 の 6.3。design.md の Testing Strategy の E2E）(1.1, 1.6, 2.2, 3.2, 4.3, 6.3, 8.3)。
// 指定の日時の期待値は、実装のときに窓口（/api/astronomy/sky）の応答で確かめた値：
//   東京都庁の 2026-11-16 20:00（日本時間）は夜で、地平線の上は月、土星、天王星、海王星
//   同じ日の 12:00 は昼（太陽の高度 35°）
// 文言は辞書（e2e/helpers/messages.ts）から引き、テストに書き写さない。
// はみ出しの検査は overflow.spec.ts の一覧に星図を足して確かめる
import { expect, test, type Page } from '@playwright/test';
import { msg } from './helpers/messages';

type Locale = 'ja' | 'en';

const PATH = '/star-chart';
const SKY_API = '/api/astronomy/sky';
const NIGHT_URL = `${PATH}?at=2026-11-16T20:00&lat=35.6895&lon=139.6917`;
const TOKYO = { lat: '35.6895', lon: '139.6917', preset: '13' };

/** 日本時間の今の分（YYYY-MM-DDTHH:mm） */
function tokyoNowMinute(): string {
  return new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 16);
}

function screen(page: Page, locale: Locale = 'ja') {
  const main = page.getByRole('main');
  return {
    dateTime: main.getByLabel(msg('screen.star-chart.datetime', locale), { exact: true }),
    latitude: main.getByLabel(msg('screen.star-chart.latitude', locale), { exact: true }),
    longitude: main.getByLabel(msg('screen.star-chart.longitude', locale), { exact: true }),
    preset: main.getByLabel(msg('screen.star-chart.preset', locale), { exact: true }),
    limit: main.getByLabel(msg('screen.star-chart.limit', locale), { exact: true }),
    submit: main.getByRole('button', { name: msg('screen.star-chart.submit', locale) }),
    chart: main.getByRole('img'),
    caption: main.locator('figcaption'),
    cardinals: main.locator('svg text[data-direction]'),
    daytimeNote: main.getByText(msg('sky.daytime-note', locale)),
  };
}

const params = (page: Page): URLSearchParams => new URL(page.url()).searchParams;

/** コンソールの警告と誤り、ページの例外を集める（終わりに空であることを確かめる） */
function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(`${message.type()}: ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  return problems;
}

/** 空の様子の要求の数を数える */
function countSkyRequests(page: Page): { readonly count: () => number } {
  let count = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === SKY_API) count += 1;
  });
  return { count: () => count };
}

test.describe('星図', () => {
  test('URL なしで開くと東京と今の日時が入り、全天図と方位の文字が出て、URL に条件が入る (1.1, 4.3)', async ({ page, context }) => {
    const problems = watchConsole(page);
    const before = tokyoNowMinute();
    await page.goto(PATH);
    const after = tokyoNowMinute();
    // 認証を見ない（Cookie なしで開ける、1.3）
    expect(await context.cookies()).toEqual([]);
    const s = screen(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(msg('screen.star-chart.title'));
    await expect(s.chart).toBeVisible();
    await expect(s.cardinals).toHaveText(['n', 'e', 's', 'w'].map((d) => msg(`sky.direction.${d}`)));
    expect([before, after]).toContain(await s.dateTime.inputValue());
    await expect(s.latitude).toHaveValue(TOKYO.lat);
    await expect(s.longitude).toHaveValue(TOKYO.lon);
    await expect(s.preset).toHaveValue(TOKYO.preset);
    await expect(s.caption).toContainText(msg('place.capital.13'));
    await expect.poll(() => params(page).get('preset')).toBe(TOKYO.preset);
    expect([before, after]).toContain(params(page).get('at'));
    expect(params(page).get('lat')).toBe(TOKYO.lat);
    expect(params(page).get('mag')).toBe('5');
    expect(problems).toEqual([]);
  });

  test('指定の URL で開くと、代替テキストにその時刻に地平線の上の天体が入る。日時を昼に変えると昼間の注記が出て URL が変わる (2.2, 4.3, 8.3)', async ({ page }) => {
    const problems = watchConsole(page);
    await page.goto(NIGHT_URL);
    const s = screen(page);
    const label = await s.chart.getAttribute('aria-label');
    for (const body of ['moon', 'saturn', 'uranus', 'neptune']) expect(label).toContain(msg(`astro.body.${body}`));
    expect(label).not.toContain(msg('astro.body.sun'));
    await expect(s.daytimeNote).toHaveCount(0);

    await s.dateTime.fill('2026-11-16T12:00');
    await s.submit.click();
    await expect(s.daytimeNote).toBeVisible();
    await expect.poll(() => params(page).get('at')).toBe('2026-11-16T12:00');
    await expect(s.chart).toHaveAttribute('aria-label', new RegExp(msg('astro.body.sun')));
    expect(problems).toEqual([]);
  });

  test('プリセットで北海道を選ぶと、地点の表示と URL が変わる (3.2, 4.3)', async ({ page }) => {
    const problems = watchConsole(page);
    await page.goto(NIGHT_URL);
    const s = screen(page);
    await expect(s.chart).toBeVisible();
    await s.preset.selectOption('01');
    await expect(s.caption).toContainText(msg('place.capital.01'));
    await expect.poll(() => params(page).get('preset')).toBe('01');
    expect(params(page).get('lat')).toBe('43.0642');
    expect(params(page).get('lon')).toBe('141.3469');
    await expect(s.latitude).toHaveValue('43.0642');
    expect(problems).toEqual([]);
  });

  test('限界等級を 6.5 等にすると、空の様子の要求なしで描き直し、URL が変わる (6.3)', async ({ page }) => {
    const problems = watchConsole(page);
    await page.goto(NIGHT_URL);
    const s = screen(page);
    await expect(s.chart).toBeVisible();
    await page.waitForLoadState('networkidle');
    const requests = countSkyRequests(page);
    await s.limit.selectOption('6.5');
    await expect.poll(() => params(page).get('mag')).toBe('6.5');
    await expect(s.limit).toHaveValue('6.5');
    await expect(s.chart).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(requests.count()).toBe(0);
    expect(problems).toEqual([]);
  });

  test('URL なしで開いてから英語に切り替えても、日時と地点は変わらず、方位と天体の名前が英語になる (1.6)', async ({ page }) => {
    const problems = watchConsole(page);
    await page.goto(PATH);
    const s = screen(page);
    await expect(s.chart).toBeVisible();
    await expect.poll(() => params(page).get('at')).not.toBeNull();
    const dateTime = await s.dateTime.inputValue();
    const url = new URL(page.url());

    await page.getByRole('group', { name: msg('toggle.lang.label', 'ja') }).getByRole('button', { name: msg('toggle.lang.en') }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    const en = screen(page, 'en');
    await expect(en.cardinals).toHaveText(['n', 'e', 's', 'w'].map((d) => msg(`sky.direction.${d}`, 'en')));
    await expect(en.dateTime).toHaveValue(dateTime);
    await expect(en.latitude).toHaveValue(TOKYO.lat);
    await expect(en.preset).toHaveValue(TOKYO.preset);
    await expect(en.caption).toContainText(msg('place.capital.13', 'en'));
    const after = new URL(page.url());
    for (const name of ['at', 'lat', 'lon', 'mag', 'preset']) expect(after.searchParams.get(name)).toBe(url.searchParams.get(name));
    expect(problems).toEqual([]);
  });
});
