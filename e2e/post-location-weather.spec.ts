// 投稿の位置と天気の E2E（080 の 8.1。design.md の「Testing Strategy」の E2E、「System Flows」）
// (1.3, 1.7, 1.10, 2.6, 4.5, 4.6, 5.1–5.3, 6.1, 6.2, 7.1, 7.3, 8.1, 8.2, 8.4, 9.1)。
// - 区域は fixture（Compose の migrate が GEO_FIXTURE=enabled で入れる。packages/db/geo/fixtures）、天気は固定の値の
//   提供元（.env の WEATHER_PROVIDER=fixed。晴れ、12.3°C、55%、2.4 m/s）を使う
// - 地図の画像（MAP_TILE_URL。既定は地理院タイル）など、ベースの URL の外への要求はネットワークに出さない：
//   画像は 1 px の PNG で返し、ほかは止める（helpers/offline-map.ts）
// - 天気は保存のあとの kick で処理されるが、詳細の画面が先に描かれると「取得中」になるので、出るまで読み直す
// 文言は辞書（helpers/messages.ts）から引き、テストに書き写さない
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { loginAs } from './helpers/auth';
import { msg } from './helpers/messages';
import { blockExternalRequests } from './helpers/offline-map';
import { pickEmptyDateNextYear } from './helpers/posts';

/** 辞書の文言の {name} などを埋める */
function text(key: string, vars: Record<string, string | number> = {}): string {
  return Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), msg(key));
}

// コンソールのエラーと警告、ページの例外を集める。テストの終わりに空であることを確かめる
function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(`${message.type()}: ${message.text()}`);
  });
  page.on('pageerror', (err) => problems.push(`pageerror: ${err.message}`));
  return problems;
}

function origin(): string {
  const value = process.env['E2E_BASE_URL'];
  if (!value) throw new Error('E2E_BASE_URL is required');
  return new URL(value).origin;
}

/** fixture の南牧村（20305）の形の中ほどの地点（GEO_FIXTURE_POINTS.minamimaki の近く） */
const MINAMIMAKI = { latitude: 35.95, longitude: 138.51 } as const;
/** fixture の南牧村の形を囲む範囲（星図の地点が区域の代表点であることの粗い確かめ） */
const MINAMIMAKI_BOUNDS = { south: 35.86, north: 36.03, west: 138.4, east: 138.62 } as const;
/** fixture の区域の名前から組み立てた地名（place-format の日本語の形「{都道府県} {市区町村}」）と国名 */
const PLACE = '長野県 南牧村';
const COUNTRY = '日本';

/**
 * 入力の地図をキーボードだけで南牧村へ動かす (1.7)。初めの表示は日本の全体（map-view.ts の JAPAN_VIEW：
 * 北緯 36.2°、東経 138.25°、縮尺 5）。Leaflet のキーボードの操作は、=（+ のキー。Shift を押すと 3 段になるので押さない）で
 * 中心を保って 1 段拡大し、矢印で 80 px 動かす。
 * 縮尺 9 で右と下に 1 回ずつ（北緯 36.0225°、東経 138.4697°）、縮尺 10 で下に 1 回（北緯 35.9336°）動かすと、
 * 中心が fixture の南牧村の形の中に入る（Web メルカトルで計算した値）
 */
const KEYS_TO_MINAMIMAKI = ['Equal', 'Equal', 'Equal', 'Equal', 'ArrowRight', 'ArrowDown', 'Equal', 'ArrowDown'] as const;

/**
 * 地図の動き（Leaflet のアニメーション）が止まるまで待つ。動いているあいだのキーは Leaflet が無視する。
 * 拡大の最中は地図の面（.leaflet-map-pane）に leaflet-zoom-anim が付き、移動の最中は面の transform が毎フレーム変わる。
 * どちらもキーを押した次のフレームから始まるので、少し待ってから、止まった状態が 2 回続けて同じになるのを待つ
 */
async function waitForMapToSettle(map: Locator): Promise<void> {
  const snapshot = () =>
    map.evaluate((element) => {
      const pane = element.querySelector<HTMLElement>('.leaflet-map-pane');
      if (pane === null) return 'missing';
      return pane.classList.contains('leaflet-zoom-anim') ? 'zooming' : `still|${pane.style.transform}`;
    });
  const page = map.page();
  await page.waitForTimeout(100);
  await expect
    .poll(
      async () => {
        const before = await snapshot();
        await page.waitForTimeout(200);
        const after = await snapshot();
        return before.startsWith('still|') && before === after;
      },
      { timeout: 5_000 },
    )
    .toBe(true);
}

/** 地図にフォーカスしてキーボードで動かし、Tab で「地図の中心を地点にする」へ移って押す */
async function placePointAtMapCenterByKeyboard(map: Locator, centerButton: Locator): Promise<void> {
  const page = map.page();
  await map.focus();
  await expect(map).toBeFocused();
  for (const key of KEYS_TO_MINAMIMAKI) {
    await page.keyboard.press(key);
    await waitForMapToSettle(map);
  }
  // 地図の中の操作（拡大と縮小、出典のリンク）を越えて、中心のボタンまで Tab で進む
  for (let i = 0; i < 10; i += 1) {
    await page.keyboard.press('Tab');
    if (await centerButton.evaluate((element) => element === document.activeElement)) break;
  }
  await expect(centerButton).toBeFocused();
  await page.keyboard.press('Enter');
}

/** 詳細の画面の「場所と空のようす」の節 */
function placeAndSky(page: Page): Locator {
  return page.getByRole('region', { name: msg('screen.post-detail.location'), exact: true });
}

/** 節の中の Leaflet の地点の印（公開の「正確な地点」と本人の地点の印だけが使う） */
function markers(section: Locator): Locator {
  return section.locator('.leaflet-marker-icon');
}

/** 天気が取得済みになるまで詳細の画面を読み直す（kick のあとの処理は非同期なので、最初は「取得中」がありうる） */
async function waitForWeather(page: Page): Promise<void> {
  const condition = placeAndSky(page).getByText(msg('weather.condition.clear'), { exact: true });
  await expect(async () => {
    if (!(await condition.isVisible())) {
      await page.reload();
      await expect(condition).toBeVisible({ timeout: 2_000 });
    }
  }).toPass({ timeout: 60_000, intervals: [1_000, 2_000, 3_000] });
}

/** 「国」以外の節の中身：地名、出没の 4 つ、固定の天気、星図への導線 (5.2, 6.1, 7.1, 8.1) */
async function expectSkyDetails(section: Locator): Promise<void> {
  await expect(section).toContainText(text('map.caption', { region: PLACE, precision: msg('location.precision.municipality') }));
  // 地図が描けている（Leaflet、1 px の地図の画像、区域の形を読めた）：説明文は地図に重ねず、読み上げだけに残す (5.5)
  await expect(section.locator('.leaflet-container')).toBeVisible();
  await expect(section.locator('p[data-state]')).toHaveCount(0);
  await expect(section.getByRole('heading', { name: msg('location.panel.rise-set'), exact: true })).toBeVisible();
  for (const key of ['sunrise', 'sunset', 'moonrise', 'moonset']) {
    await expect(section).toContainText(msg(`astro.riseset.${key}`));
  }
  const weather = section.locator('[data-block="weather"]');
  await expect(weather.getByText(msg('weather.condition.clear'), { exact: true })).toBeVisible();
  await expect(weather).toContainText(text('weather.temperature', { value: '12.3' }));
  await expect(weather).toContainText(text('weather.humidity', { value: '55' }));
  await expect(weather).toContainText(text('weather.wind', { value: '2.4' }));
  await expect(weather.getByRole('link', { name: msg('weather.credit') })).toBeVisible();
  await expect(section.getByRole('link', { name: msg('location.star-chart-link'), exact: true })).toBeVisible();
}

/** 会員のブラウザのコンテキストで、位置つきの投稿を窓口から作る（画面の操作を確かめないテストの下ごしらえ） */
async function createLocatedPost(context: BrowserContext, targetDate: string, body: string): Promise<string> {
  const response = await context.request.post('/api/posts', {
    headers: { origin: origin() },
    data: { targetDate, body, guestVisible: true, location: { ...MINAMIMAKI, precision: 'municipality' } },
  });
  expect(response.status(), `create post failed: ${await response.text()}`).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

test.describe('投稿の位置と天気', () => {
  const opened: BrowserContext[] = [];
  test.afterEach(async () => {
    for (const context of opened.splice(0)) await context.close();
  });

  test('キーボードで地図を動かし、地図の中心のボタンで地点を置き「市区町村」で投稿すると、詳細に地名、出没、天気、星図の導線が出て、未ログインには地点の印のない同じ公開の表示、本人には注記と地点の印が出て、トップと日の詳細のカードに地名が出て、星図の導線で地点と日時の入った星図が開く (1.3, 1.7, 2.6, 4.5, 4.6, 5.1–5.3, 6.1, 7.1, 8.1, 8.2, 9.1)', async ({
    browser,
    page,
    context,
  }) => {
    test.setTimeout(120_000);
    const member = await browser.newContext({ locale: 'ja-JP' });
    opened.push(member);
    await blockExternalRequests(member);
    await loginAs(member);
    const author = await member.newPage();
    const authorProblems = watchConsole(author);
    const date = await pickEmptyDateNextYear(member);
    const body = `位置つきの投稿 ${date}`;

    // 作成の画面で、位置をオンにし、キーボードだけで地図を動かして「地図の中心を地点にする」で地点を置く (1.3, 1.7)
    await author.goto(`/posts/new?date=${date}`);
    const form = author.locator('main form');
    await form.getByLabel(msg('screen.post-edit.body'), { exact: true }).fill(body);
    await form.getByRole('checkbox', { name: msg('screen.post-edit.guest-visible') }).setChecked(true);
    await form.getByRole('checkbox', { name: msg('screen.post-edit.location-on') }).check();
    const picker = form.getByRole('group', { name: msg('location.map.label'), exact: true });
    const center = form.getByRole('button', { name: msg('location.center'), exact: true });
    // オンのあいだは、地図、「現在地を使う」、公開精度、公開の説明を出す (1.3)
    await expect(form.getByRole('button', { name: msg('location.current'), exact: true })).toBeVisible();
    await expect(form.getByText(msg('screen.post-edit.location-hint'), { exact: true })).toBeVisible();
    await expect(form.locator('summary', { hasText: msg('location.label') })).toBeVisible();
    // Leaflet を読んで地図ができると、中心のボタンが押せるようになる
    await expect(center).toBeEnabled();
    await expect(picker).toHaveClass(/leaflet-container/);
    await placePointAtMapCenterByKeyboard(picker, center);
    // 地点の確かめの結果を、読み上げの領域に出す (13.4)
    await expect(form.getByRole('status').filter({ hasText: text('location.point.placed', { place: PLACE }) })).toBeVisible();
    // 置いた地点の印（入力の地図）
    await expect(picker.locator('.leaflet-marker-icon')).toHaveCount(1);

    // 公開精度の折りたたみを開き、「市区町村」を選ぶ (2.6)
    const summary = form.locator('summary', { hasText: msg('location.label') });
    await summary.click();
    await form.getByRole('radio', { name: msg('location.precision.municipality'), exact: true }).check();
    await expect(summary).toHaveText(
      text('location.summary', { label: msg('location.label'), precision: msg('location.precision.municipality') }),
    );

    await form.getByRole('button', { name: msg('button.post'), exact: true }).click();
    await expect(author).toHaveURL(/\/posts\/[0-9a-f-]{36}$/);
    const postId = new URL(author.url()).pathname.split('/').pop() ?? '';

    // 本人の詳細：節、地名、出没、天気（取得済みになるまで読み直す）、星図の導線、本人への注記と地点の印 (4.5, 5.1, 5.2, 6.1, 7.1, 8.1)
    await waitForWeather(author);
    const own = placeAndSky(author);
    await expectSkyDetails(own);
    await expect(own).toContainText(
      text('location.owner-note', { place: PLACE, precision: msg('location.precision.municipality') }),
    );
    // 区域の形を塗り、本人だけに地点の印を出す（地図が描けたら説明文は読み上げだけに残る）
    await expect(own.locator('path[class*="area"]')).toHaveCount(1);
    await expect(markers(own)).toHaveCount(1);

    // 未ログイン：同じ公開の表示で、本人への注記と地点の印がない (4.6, 5.3)
    const guestProblems = watchConsole(page);
    await blockExternalRequests(context);
    await page.goto(`/posts/${postId}`);
    const guest = placeAndSky(page);
    await expectSkyDetails(guest);
    await expect(guest).not.toContainText(
      text('location.owner-note', { place: PLACE, precision: msg('location.precision.municipality') }),
    );
    await expect(guest.locator('path[class*="area"]')).toHaveCount(1);
    await expect(markers(guest)).toHaveCount(0);

    // トップと日の詳細のカードに地名の 1 行が出る (9.1)
    await page.goto('/');
    const topCard = page.locator('main article').filter({ has: page.locator(`a[href="/posts/${postId}"]`) });
    await expect(topCard.getByText(PLACE, { exact: true })).toBeVisible();
    await page.goto(`/calendar/${date}`);
    const dayCard = page.locator('main article').filter({ has: page.locator(`a[href="/posts/${postId}"]`) });
    await expect(dayCard.getByText(PLACE, { exact: true })).toBeVisible();

    // 星図の導線で、公開位置の点（区域の代表点）と対象日の夜の日時の入った星図が開く (8.1, 8.2)
    await page.goto(`/posts/${postId}`);
    const link = placeAndSky(page).getByRole('link', { name: msg('location.star-chart-link'), exact: true });
    const href = new URL((await link.getAttribute('href')) ?? '', origin());
    const at = href.searchParams.get('at') ?? '';
    const lat = Number(href.searchParams.get('lat'));
    const lon = Number(href.searchParams.get('lon'));
    // 日の入りの 1 時間後（本州では一年を通して 17 時台〜20 時台）か、日の入りがなければ 21 時（star-chart-time）
    expect(at).toMatch(new RegExp(`^${date}T(1[7-9]|20):[0-5]\\d$|^${date}T21:00$`));
    expect(lat).toBeGreaterThan(MINAMIMAKI_BOUNDS.south);
    expect(lat).toBeLessThan(MINAMIMAKI_BOUNDS.north);
    expect(lon).toBeGreaterThan(MINAMIMAKI_BOUNDS.west);
    expect(lon).toBeLessThan(MINAMIMAKI_BOUNDS.east);
    await link.click();
    await expect(page).toHaveURL(/\/star-chart\?/);
    const main = page.getByRole('main');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(msg('screen.star-chart.title'));
    await expect(main.getByLabel(msg('screen.star-chart.datetime'), { exact: true })).toHaveValue(at);
    await expect(main.getByLabel(msg('screen.star-chart.latitude'), { exact: true })).toHaveValue(String(lat));
    await expect(main.getByLabel(msg('screen.star-chart.longitude'), { exact: true })).toHaveValue(String(lon));
    await expect(main.locator('figcaption')).toContainText(PLACE);

    expect(authorProblems).toEqual([]);
    expect(guestProblems).toEqual([]);
  });

  test('精度を「国」に変えると出没、天気、星図の導線が消え、位置を外すと節が消える (1.10, 2.6, 6.2, 7.3, 8.4)', async ({ browser, page, context }) => {
    test.setTimeout(90_000);
    const member = await browser.newContext({ locale: 'ja-JP' });
    opened.push(member);
    await blockExternalRequests(member);
    await loginAs(member);
    const author = await member.newPage();
    const problems = watchConsole(author);
    const date = await pickEmptyDateNextYear(member);
    const postId = await createLocatedPost(member, date, `精度を変える投稿 ${date}`);

    await author.goto(`/posts/${postId}`);
    await expect(placeAndSky(author).getByRole('link', { name: msg('location.star-chart-link'), exact: true })).toBeVisible();

    // 編集の画面：保存した地点と精度でオンになっている。精度を「国」に変えて保存する
    await author.goto(`/posts/${postId}/edit`);
    const form = author.locator('main form');
    const locationOn = form.getByRole('checkbox', { name: msg('screen.post-edit.location-on') });
    await expect(locationOn).toBeChecked();
    const summary = form.locator('summary', { hasText: msg('location.label') });
    await expect(summary).toHaveText(
      text('location.summary', { label: msg('location.label'), precision: msg('location.precision.municipality') }),
    );
    await summary.click();
    await form.getByRole('radio', { name: msg('location.precision.country'), exact: true }).check();
    await form.getByRole('button', { name: msg('button.save'), exact: true }).click();
    await expect(author).toHaveURL(new RegExp(`/posts/${postId}$`));

    // 「国」：国名と精度は出し、出没、天気、星図の導線は出さない (6.2, 7.3, 8.4)
    const countryText = text('map.caption', { region: COUNTRY, precision: msg('location.precision.country') });
    const section = placeAndSky(author);
    await expect(section).toContainText(countryText);
    await expect(section.getByRole('heading', { name: msg('location.panel.rise-set'), exact: true })).toHaveCount(0);
    await expect(section.locator('[data-block="weather"]')).toHaveCount(0);
    await expect(section.getByRole('link', { name: msg('location.star-chart-link'), exact: true })).toHaveCount(0);
    // 本人には地点の印が残る (4.5)
    await expect(markers(section)).toHaveCount(1);

    // 未ログインでも同じく出さず、地点の印もない (4.6)
    await blockExternalRequests(context);
    await page.goto(`/posts/${postId}`);
    const guest = placeAndSky(page);
    await expect(guest).toContainText(countryText);
    await expect(guest.locator('[data-block="weather"]')).toHaveCount(0);
    await expect(guest.getByRole('link', { name: msg('location.star-chart-link'), exact: true })).toHaveCount(0);
    await expect(markers(guest)).toHaveCount(0);

    // 位置を外して保存すると、節が消える (1.10, 5.2)
    await author.goto(`/posts/${postId}/edit`);
    await form.getByRole('checkbox', { name: msg('screen.post-edit.location-on') }).uncheck();
    await form.getByRole('button', { name: msg('button.save'), exact: true }).click();
    await expect(author).toHaveURL(new RegExp(`/posts/${postId}$`));
    await expect(author.locator('main')).toContainText(`精度を変える投稿 ${date}`);
    await expect(placeAndSky(author)).toHaveCount(0);
    await page.reload();
    await expect(page.locator('main')).toContainText(`精度を変える投稿 ${date}`);
    await expect(placeAndSky(page)).toHaveCount(0);

    expect(problems).toEqual([]);
  });
});
