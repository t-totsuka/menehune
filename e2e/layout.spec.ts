// 共通レイアウトとエラーのページの E2E（5.2。7.1–7.4、7.8、7.9、7.11、10.1、10.2）。
// 未ログインの状態（Cookie なし）で、日本語（設定の既定の locale）で確かめる。
// 最後の「閲覧の画面」だけは、060-auth-users の 5.3（9.8、2.4、2.5）で、未ログインと会員を比べる
import { expect, test, type Page } from '@playwright/test';
import { loginAs } from './helpers/auth';
import { msg } from './helpers/messages';

const DESKTOP = { width: 1280, height: 800 };
const NARROW = { width: 375, height: 800 };

// ヘッダーの中のリンクとボタンを、DOM の順に、名前（aria-hidden の飾りを除いた文字）で並べる
async function headerControls(page: Page): Promise<string[]> {
  return page.locator('header').evaluate((header) =>
    [...header.querySelectorAll('a, button')].map((el) => {
      const clone = el.cloneNode(true) as Element;
      for (const hidden of clone.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
      return (clone.textContent ?? '').trim();
    }),
  );
}

test.describe('共通レイアウト（広い幅）', () => {
  test.use({ viewport: DESKTOP });

  test('最初の Tab はスキップリンクで、押すと本文に移る (7.3)', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: msg('nav.skip-to-content') });
    await expect(skip).toBeFocused();
    await expect(skip).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('main#main-content')).toBeFocused();
  });

  test('ヘッダーの順はモック集と同じ (7.1)', async ({ page }) => {
    await page.goto('/');
    expect(await headerControls(page)).toEqual([
      msg('nav.skip-to-content'),
      msg('site.name'),
      msg('header.menu'),
      msg('nav.calendar'),
      msg('nav.astro-events'),
      msg('nav.star-chart'),
      msg('nav.my-posts'),
      msg('toggle.lang.ja'),
      msg('toggle.lang.en'),
      msg('toggle.theme.system'),
      msg('toggle.theme.light'),
      msg('toggle.theme.dark'),
      msg('nav.login'),
    ]);
    // 広い幅ではメニューのボタンを出さず、メニューと切り替えをそのまま出す
    await expect(page.getByRole('button', { name: msg('header.menu') })).toBeHidden();
    await expect(page.getByRole('navigation', { name: msg('nav.main') })).toBeVisible();
    await expect(page.getByRole('link', { name: msg('site.name') })).toHaveAttribute('href', '/');
  });

  test('今いるページのメニューの項目に aria-current と、色以外の印がある (7.2)', async ({ page }) => {
    await page.goto('/star-chart');
    const nav = page.getByRole('navigation', { name: msg('nav.main') });
    const current = nav.getByRole('link', { name: msg('nav.star-chart') });
    await expect(current).toHaveAttribute('aria-current', 'page');
    await expect(nav.locator('[aria-current]')).toHaveCount(1);
    const other = nav.getByRole('link', { name: msg('nav.calendar') });
    const style = (el: Element) => {
      const cs = getComputedStyle(el);
      return { line: cs.textDecorationLine, weight: cs.fontWeight };
    };
    const [currentStyle, otherStyle] = [await current.evaluate(style), await other.evaluate(style)];
    // 下線か太さのどちらかが、ほかの項目と違う（色だけに頼らない）
    expect(currentStyle).not.toEqual(otherStyle);
  });

  test('未ログインでは、ヘッダーの直下に帯が出て、ヘッダーにログインのリンクがある (7.4)', async ({ page }) => {
    await page.goto('/');
    const band = page.getByRole('region', { name: msg('guest-notice.band-label') });
    await expect(band).toBeVisible();
    await expect(band).toContainText(msg('guest-notice.read-only'));
    await expect(band.getByRole('link', { name: msg('guest-notice.login') })).toHaveAttribute('href', '/login');
    expect(await band.evaluate((el) => el.previousElementSibling?.tagName)).toBe('HEADER');
    await expect(page.locator('header').getByRole('link', { name: msg('nav.login'), exact: true })).toHaveAttribute(
      'href',
      '/login',
    );
  });

  test('ログインのページでは帯を出さない (7.4)', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(msg('screen.login.title'));
    await expect(page.getByRole('region', { name: msg('guest-notice.band-label') })).toHaveCount(0);
  });

  test('フッターに出典表示とプライバシーポリシーへのリンクがある (7.8)', async ({ page }) => {
    await page.goto('/');
    const footer = page.getByRole('contentinfo').getByRole('navigation', { name: msg('footer.links') });
    await expect(footer.getByRole('link', { name: msg('screen.attribution.title') })).toHaveAttribute(
      'href',
      '/attribution',
    );
    await expect(footer.getByRole('link', { name: msg('screen.privacy.title') })).toHaveAttribute(
      'href',
      '/privacy',
    );
  });

  // メニューとヘッダーのリンクの行き先のうち、まだ準備中のもの（7.11）。暦と星図は 040 と 050 が、ログインと設定は
  // 060-auth-users が、トップと自分の投稿は 070-posts-comments が本物の画面にしたので、下の「本物の画面」で確かめる
  const PENDING: [string, string][] = [['/admin', 'screen.admin.title']];
  for (const [path, titleKey] of PENDING) {
    test(`${path} は共通レイアウトの中で準備中を示す (7.11)`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      await expect(page.locator('header')).toBeVisible();
      await expect(page.getByRole('contentinfo')).toBeVisible();
      const main = page.locator('main#main-content');
      await expect(main.getByRole('heading', { level: 1 })).toHaveText(msg(titleKey));
      await expect(main).toContainText(msg('pending.body'));
    });
  }

  // ログインと設定（060-auth-users の 1.8、5.5）、トップと自分の投稿（070-posts-comments の 6.10、9.12）。
  // 未ログインでも共通レイアウトの中に本物の画面を出し、準備中を出さない
  const REAL: [string, string, string][] = [
    ['/login', 'screen.login.title', 'screen.login.google'],
    ['/settings', 'screen.settings.title', 'screen.settings.login-required'],
    ['/', 'screen.top.title', 'screen.top.posts'],
    ['/my-posts', 'screen.my-posts.title', 'screen.my-posts.login-required'],
  ];
  for (const [path, titleKey, contentKey] of REAL) {
    test(`${path} は共通レイアウトの中で本物の画面を示し、準備中を出さない (7.11)`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      await expect(page.locator('header')).toBeVisible();
      await expect(page.getByRole('contentinfo')).toBeVisible();
      const main = page.locator('main#main-content');
      await expect(main.getByRole('heading', { level: 1 })).toHaveText(msg(titleKey));
      await expect(main).toContainText(msg(contentKey));
      await expect(main).not.toContainText(msg('pending.body'));
    });
  }

  test('/my-posts は会員には共通レイアウトの中で投稿の一覧とお知らせの節を示し、準備中を出さない (7.11)', async ({
    page,
    context,
  }) => {
    await loginAs(context);
    const response = await page.goto('/my-posts');
    expect(response?.status()).toBe(200);
    await expect(page.locator('header')).toBeVisible();
    await expect(page.getByRole('contentinfo')).toBeVisible();
    const main = page.locator('main#main-content');
    await expect(main.getByRole('heading', { level: 1 })).toHaveText(msg('screen.my-posts.title'));
    await expect(main.getByRole('heading', { level: 2, name: msg('screen.my-posts.posts-heading') })).toBeVisible();
    await expect(main.locator('section#notices')).toContainText(msg('screen.my-posts.notices-hint'));
    await expect(main).not.toContainText(msg('pending.body'));
  });

  test('ヘッダーのリンクをたどるとそのページが開く (7.11)', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('navigation', { name: msg('nav.main') }).getByRole('link', { name: msg('nav.astro-events') }).click();
    await expect(page).toHaveURL(/\/astro-events$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(msg('screen.astro-events.title'));
  });
});

test.describe('狭い幅のメニュー (7.9)', () => {
  test.use({ viewport: NARROW });

  test('ボタンで開き、Escape で閉じて、フォーカスがボタンに戻る', async ({ page }) => {
    await page.goto('/');
    const toggle = page.getByRole('button', { name: msg('header.menu') });
    const nav = page.getByRole('navigation', { name: msg('nav.main') });
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(nav).toBeHidden();

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(nav).toBeVisible();
    await expect(page.getByRole('group', { name: msg('toggle.lang.label') })).toBeVisible();
    // メニューの中にフォーカスを移してから Escape を押す
    await nav.getByRole('link', { name: msg('nav.calendar') }).focus();
    await page.keyboard.press('Escape');

    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(nav).toBeHidden();
    await expect(toggle).toBeFocused();
  });
});

test.describe('エラーのページ', () => {
  test.use({ viewport: DESKTOP });

  test('存在しない URL は 404 で、共通レイアウトの中にトップへのリンクがある (10.1)', async ({ page }) => {
    const response = await page.goto('/no-such-page');
    expect(response?.status()).toBe(404);
    await expect(page.locator('header')).toBeVisible();
    await expect(page.getByRole('contentinfo')).toBeVisible();
    const main = page.locator('main#main-content');
    await expect(main.getByRole('heading', { level: 1 })).toHaveText(msg('error.not-found'));
    await main.getByRole('link', { name: msg('error.back-to-top') }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(msg('screen.top.title'));
  });

  test('描画中の例外は、共通レイアウトの中にサーバのエラーの文を出し、例外の文を出さない (10.2)', async ({
    page,
  }) => {
    const response = await page.goto('/test-only/throw');
    expect(response?.status()).toBe(500);
    // 開発のサーバでは、エラーのページは JavaScript が動いてから共通レイアウトの中に描かれる
    const main = page.locator('main#main-content');
    await expect(main.getByRole('heading', { level: 1 })).toHaveText(msg('error.server'));
    await expect(main.getByRole('link', { name: msg('error.back-to-top') })).toHaveAttribute('href', '/');
    await expect(page.locator('header')).toBeVisible();
    await expect(page.getByRole('contentinfo')).toBeVisible();
    // 例外の文は、ページ（ヘッダー、本文、フッター）に出さない。開発のサーバだけが出すエラーの
    // 案内（nextjs-portal の中）は、本番にはないので対象にしない
    for (const part of [page.locator('header'), main, page.getByRole('contentinfo')]) {
      await expect(part).not.toContainText('thrown on purpose');
    }
  });
});

// ---- 閲覧の画面（060-auth-users の 5.3。9.8、2.4、2.5） ----

// 本文（main）の見出しを、DOM の順に「h{レベル} 文字」で並べる
async function mainHeadings(page: Page): Promise<string[]> {
  return page
    .locator('main#main-content')
    .evaluate((main) =>
      [...main.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((h) => `${h.tagName.toLowerCase()} ${(h.textContent ?? '').trim()}`),
    );
}

// プライバシーポリシーの章：本 spec が文面を入れた 4 章 (2.4) と、080 が文面を入れた位置情報と第三者への提供の 2 章
// （080 の 12.3, 12.4）。お問い合わせの章だけ準備中のまま (2.5)
const PRIVACY_WITH_BODY = ['collected', 'purpose', 'location', 'sharing', 'retention', 'cookies'] as const;
const PRIVACY_PENDING = ['contact'] as const;

async function expectPrivacyChapters(page: Page) {
  const main = page.locator('main#main-content');
  for (const id of PRIVACY_WITH_BODY) {
    const section = main.getByRole('region', { name: msg(`screen.privacy.${id}`), exact: true });
    await expect(section).toContainText(msg(`privacy.${id}.body`));
    await expect(section).not.toContainText(msg('pending.section'));
  }
  for (const id of PRIVACY_PENDING) {
    const section = main.getByRole('region', { name: msg(`screen.privacy.${id}`), exact: true });
    await expect(section).toContainText(msg('pending.section'));
  }
}

test.describe('閲覧の画面は未ログインと会員で同じ (9.8)', () => {
  test.use({ viewport: DESKTOP });

  const BROWSING: [string, string][] = [
    ['/', 'screen.top.title'],
    ['/calendar', 'screen.calendar-month.title'],
    ['/astro-events', 'screen.astro-events.title'],
    ['/star-chart', 'screen.star-chart.title'],
    ['/attribution', 'screen.attribution.title'],
    ['/privacy', 'screen.privacy.title'],
  ];
  for (const [path, titleKey] of BROWSING) {
    test(`${path} は未ログインでも会員でも同じ見出しで表示される`, async ({ page, browser }) => {
      // 未ログイン（Cookie のない新しいコンテキスト）
      const guestResponse = await page.goto(path);
      expect(guestResponse?.status()).toBe(200);
      await expect(page.locator('main#main-content').getByRole('heading', { level: 1 })).toHaveText(msg(titleKey));
      await expect(page.getByRole('region', { name: msg('guest-notice.band-label') })).toBeVisible();
      const guestHeadings = await mainHeadings(page);
      if (path === '/privacy') await expectPrivacyChapters(page);

      // 会員（別のコンテキストでテスト専用のログイン）
      const memberContext = await browser.newContext();
      try {
        const member = await loginAs(memberContext);
        const memberPage = await memberContext.newPage();
        const memberResponse = await memberPage.goto(path);
        expect(memberResponse?.status()).toBe(200);
        // 会員として描かれている（ヘッダーに表示名、帯がない）ことを確かめてから比べる
        await expect(
          memberPage.locator('header').getByText(msg('header.signed-in-as').replace('{name}', member.name), { exact: true }),
        ).toBeVisible();
        await expect(memberPage.getByRole('region', { name: msg('guest-notice.band-label') })).toHaveCount(0);
        await expect(memberPage.locator('main#main-content').getByRole('heading', { level: 1 })).toHaveText(msg(titleKey));
        expect(await mainHeadings(memberPage)).toEqual(guestHeadings);
        if (path === '/privacy') await expectPrivacyChapters(memberPage);
      } finally {
        await memberContext.close();
      }
    });
  }
});
