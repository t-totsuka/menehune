// 言語とテーマの E2E（5.3。4.1–4.4、4.6、8.1–8.4）。どのテストも Cookie のない新しい
// ブラウザのコンテキストから始める
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { msg } from './helpers/messages';

// 見出しと <html lang> が、どちらもその言語であることを確かめる (4.4)
async function expectLocale(page: Page, locale: 'ja' | 'en', titleKey: string) {
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(msg(titleKey, locale));
}

// body の背景色と、パレットの色（CSS の変数）を、どちらも計算済みの rgb(...) で返す
async function backgroundAndPalette(page: Page, paletteVar: string) {
  return page.evaluate((name) => {
    const probe = document.createElement('div');
    probe.style.backgroundColor = `var(${name})`;
    document.body.append(probe);
    const palette = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return { body: getComputedStyle(document.body).backgroundColor, palette };
  }, paletteVar);
}

// 保存できなかったときの表示 (4.6)：言語の切り替えの中に案内が出て、表示は英語のまま、URL も Cookie も変わらない
async function expectNotSaved(page: Page, context: BrowserContext) {
  const group = page.getByRole('group', { name: msg('toggle.lang.label', 'en') });
  await expect(group.getByRole('status')).toHaveText(msg('toggle.lang.not-saved', 'en'));
  await expectLocale(page, 'en', 'screen.calendar-month.title');
  await expect(group.getByRole('button', { name: msg('toggle.lang.en') })).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/\/calendar$/);
  expect((await context.cookies()).map((c) => c.name)).not.toContain('locale');
}

test.describe('言語', () => {
  test.use({ locale: 'en-US' });

  test('英語を優先するブラウザでは英語で開き、切り替えると URL が同じまま日本語になり、それが続く (4.1–4.4)', async ({
    page,
    context,
  }) => {
    await page.goto('/calendar');
    await expectLocale(page, 'en', 'screen.calendar-month.title');

    await page.getByRole('group', { name: msg('toggle.lang.label', 'en') }).getByRole('button', { name: msg('toggle.lang.ja') }).click();
    await expectLocale(page, 'ja', 'screen.calendar-month.title');
    await expect(page).toHaveURL(/\/calendar$/);
    await expect(page.getByRole('button', { name: msg('toggle.lang.ja') })).toHaveAttribute('aria-pressed', 'true');

    // 別のページに移っても日本語 (4.3)
    await page.getByRole('navigation', { name: msg('nav.main') }).getByRole('link', { name: msg('nav.astro-events') }).click();
    await expect(page).toHaveURL(/\/astro-events$/);
    await expectLocale(page, 'ja', 'screen.astro-events.title');

    // 開き直しても（同じブラウザの新しいページ）、ブラウザの言語の設定より選んだ言語を優先する (4.3)
    await page.close();
    const reopened = await context.newPage();
    await reopened.goto('/calendar');
    await expectLocale(reopened, 'ja', 'screen.calendar-month.title');
  });

  test('Cookie を保存させないと、案内が出て、表示の言語は変わらない (4.6)', async ({ page, context }) => {
    // 言語を保存する Server Action（POST）の応答から Set-Cookie を落とし、ブラウザに保存させない。
    // ほかの要求は差し替えずに通す。文書を route.fulfill で差し替えると、Chrome は文書の出どころを
    // 判断できず、開発サーバの HMR の接続を止め、ページの JavaScript が動き出さない
    await context.route('**/*', async (route) => {
      if (route.request().method() !== 'POST') {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      // route.fetch() はブラウザのコンテキストと Cookie を共有し、応答の Set-Cookie をその場で保存する。
      // 応答のヘッダーから消すだけでは残るので、保存された言語の Cookie も消す
      await context.clearCookies({ name: 'locale' });
      const headers = response.headers();
      delete headers['set-cookie'];
      await route.fulfill({ response, headers });
    });
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/calendar');
    await expectLocale(page, 'en', 'screen.calendar-month.title');
    await page.getByRole('button', { name: msg('toggle.lang.ja') }).click();

    await expectNotSaved(page, context);
    expect(pageErrors).toEqual([]);
  });

  test('ブラウザが Cookie を書けないと、保存を試さずに案内を出し、表示の言語は変わらない (4.6)', async ({
    page,
    context,
  }) => {
    // Cookie を拒むブラウザと同じに、navigator.cookieEnabled を false にし、document.cookie への書き込みを捨てる
    await context.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'cookieEnabled', { get: () => false });
      Object.defineProperty(Document.prototype, 'cookie', { get: () => '', set: () => {} });
    });
    const posts: string[] = [];
    page.on('request', (req) => {
      if (req.method() === 'POST') posts.push(req.url());
    });
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/calendar');
    await expectLocale(page, 'en', 'screen.calendar-month.title');
    await page.getByRole('button', { name: msg('toggle.lang.ja') }).click();

    await expectNotSaved(page, context);
    // 保存の Server Action を呼ばない（呼ぶと、その応答で選んだ言語に描き直されてしまう）
    expect(posts).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});

test.describe('テーマ', () => {
  async function chooseDark(page: Page) {
    await page.getByRole('group', { name: msg('toggle.theme.label') }).getByRole('button', { name: msg('toggle.theme.dark') }).click();
  }

  test('初めて開いたときは「システム設定に合わせる」(8.1)', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: msg('toggle.theme.system') })).toHaveAttribute('aria-pressed', 'true');
    expect(await page.locator('html').getAttribute('data-theme')).toBeNull();
  });

  test('ダークを選ぶとすぐにダークになり、別のページでも、JavaScript を止めて開き直しても最初の HTML からダーク (8.3, 8.4)', async ({
    page,
    context,
    browser,
  }) => {
    await page.goto('/');
    await chooseDark(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    let colors = await backgroundAndPalette(page, '--palette-navy-900');
    expect(colors.body).toBe(colors.palette);
    // Cookie の保存（Server Action）が終わるのを待つ
    await expect.poll(async () => (await context.cookies()).find((c) => c.name === 'theme')?.value).toBe('dark');

    await page.getByRole('navigation', { name: msg('nav.main') }).getByRole('link', { name: msg('nav.calendar') }).click();
    await expect(page).toHaveURL(/\/calendar$/);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    // JavaScript を止めたブラウザに同じ Cookie を渡して開き直す。サーバが最初の HTML に
    // data-theme="dark" を付けているので、違うテーマの表示を一瞬も出さない (8.4)
    const noJs: BrowserContext = await browser.newContext({ javaScriptEnabled: false, colorScheme: 'light' });
    try {
      await noJs.addCookies(await context.cookies());
      const reopened = await noJs.newPage();
      const response = await reopened.goto('/');
      expect(await response?.text()).toMatch(/<html[^>]*\sdata-theme="dark"/);
      await expect(reopened.locator('html')).toHaveAttribute('data-theme', 'dark');
      colors = await backgroundAndPalette(reopened, '--palette-navy-900');
      expect(colors.body).toBe(colors.palette);
    } finally {
      await noJs.close();
    }
  });

  test.describe('端末がダークの外観', () => {
    test.use({ colorScheme: 'dark' });

    test('「システム設定に合わせる」ならダークの背景色 (8.2)', async ({ page }) => {
      await page.goto('/');
      expect(await page.locator('html').getAttribute('data-theme')).toBeNull();
      const colors = await backgroundAndPalette(page, '--palette-navy-900');
      expect(colors.body).toBe(colors.palette);
    });

    test('ライトを選ぶと、端末がダークでもライトの背景色 (8.1, 8.2)', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('group', { name: msg('toggle.theme.label') }).getByRole('button', { name: msg('toggle.theme.light') }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
      const colors = await backgroundAndPalette(page, '--palette-dawn-100');
      expect(colors.body).toBe(colors.palette);
    });
  });

  test.describe('端末がライトの外観', () => {
    test.use({ colorScheme: 'light' });

    test('「システム設定に合わせる」ならライトの背景色 (8.2)', async ({ page }) => {
      await page.goto('/');
      const colors = await backgroundAndPalette(page, '--palette-dawn-100');
      expect(colors.body).toBe(colors.palette);
    });
  });
});
