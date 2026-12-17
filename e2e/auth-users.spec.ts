// 会員とログインの E2E（design.md の「Testing Strategy」の E2E）。どのテストも Cookie のない新しい
// ブラウザのコンテキストから始め、ログインはテスト専用のログイン（helpers/auth.ts の loginAs）で行う。
// Google には接続しない（ログインのボタンの移動は遮断して URL だけを調べる）
import { expect, test, type Page } from '@playwright/test';
import { loginAs } from './helpers/auth';
import { msg } from './helpers/messages';

const GOOGLE_AUTHORIZE = /^https:\/\/accounts\.google\.com\//;

// コンソールのエラーと警告、ページの例外を集める。テストの終わりに空であることを確かめる
function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(`${message.type()}: ${message.text()}`);
  });
  page.on('pageerror', (err) => problems.push(`pageerror: ${err.message}`));
  return problems;
}

function guestBand(page: Page) {
  return page.getByRole('region', { name: msg('guest-notice.band-label') });
}

function loginButton(page: Page) {
  return page.getByRole('button', { name: msg('screen.login.google') });
}

test.describe('ログイン', () => {
  test('ボタンを押すと Google の同意の画面に移り、スコープは openid と profile だけで email を求めない (1.1、2.2)', async ({
    page,
  }) => {
    const problems = watchConsole(page);
    // Google への移動を遮断し、空のページを返す（外へは出ない）
    await page.route(GOOGLE_AUTHORIZE, (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>google</title>' }),
    );

    await page.goto('/login?next=/settings');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(msg('screen.login.title'));
    const start = page.waitForRequest((req) => req.method() === 'POST' && req.url().endsWith('/api/auth/sign-in/social'));
    const navigation = page.waitForRequest(GOOGLE_AUTHORIZE);
    await loginButton(page).click();
    // 完了のあとは戻り先（next）に戻り、失敗は戻り先を保ったままログインの画面に戻る (1.5、1.7、5.6)
    expect((await start).postDataJSON()).toMatchObject({
      provider: 'google',
      callbackURL: '/login/complete?next=%2Fsettings',
      errorCallbackURL: '/login?next=%2Fsettings',
    });
    const authorize = new URL((await navigation).url());

    expect(authorize.pathname).toMatch(/\/o\/oauth2\//);
    const scopes = (authorize.searchParams.get('scope') ?? '').split(/[\s,]+/).filter((s) => s !== '');
    expect([...scopes].sort()).toEqual(['openid', 'profile']);
    expect(scopes).not.toContain('email');
    expect(authorize.searchParams.get('response_type')).toBe('code');
    // Google から戻る先は Web の origin の /api/auth/callback/google（WEB_ORIGIN が元になる）
    const redirect = new URL(authorize.searchParams.get('redirect_uri') ?? '');
    expect(redirect.pathname).toBe('/api/auth/callback/google');
    expect(redirect.search).toBe('');
    expect(problems).toEqual([]);
  });

  test('Google の画面で取り消して戻ると、取り消しの表示が出て、未ログインのまま (1.6)', async ({ page }) => {
    const problems = watchConsole(page);
    await page.goto('/login?error=access_denied');
    await expect(page.getByRole('alert')).toHaveText(msg('auth.login.canceled'));
    await expect(loginButton(page)).toBeVisible();
    await expect(page.locator('header').getByRole('link', { name: msg('nav.login'), exact: true })).toBeVisible();
    expect(problems).toEqual([]);
  });

  test('ログインが失敗して戻ると、失敗の表示が出て、もう一度押せる (1.7)', async ({ page }) => {
    const problems = watchConsole(page);
    await page.goto('/login?error=state_mismatch');
    await expect(page.getByRole('alert')).toHaveText(msg('auth.login.failed'));
    await expect(loginButton(page)).toBeEnabled();
    await expect(page.locator('header').getByRole('link', { name: msg('nav.login'), exact: true })).toBeVisible();
    expect(problems).toEqual([]);
  });

  test('ログインの画面には未ログインの案内の帯とモック集の注記がない (1.9)', async ({ page }) => {
    const problems = watchConsole(page);
    await page.goto('/login');
    await expect(loginButton(page)).toBeVisible();
    await expect(guestBand(page)).toHaveCount(0);
    // モック集の注記（「このモックアップでは…」）は辞書から消してあるので、本文にその言い回しがないことを見る
    await expect(page.locator('main')).not.toContainText('モックアップ');
    expect(problems).toEqual([]);
  });
});

test.describe('会員向けの画面と戻り先', () => {
  test('未ログインで設定を開くと理由の 1 行とログインへの導線だけが出て、ログインすると設定に戻り、表示名と設定が出て帯がない (5.1–5.6、1.5)', async ({
    page,
    context,
  }) => {
    const problems = watchConsole(page);

    // 未ログイン：ヘッダーにログインへの導線、帯がある、設定の入力や操作はない (5.1、5.3、5.5)
    await page.goto('/settings');
    const main = page.locator('main');
    await expect(main.getByRole('heading', { level: 1 })).toHaveText(msg('screen.settings.title'));
    await expect(main.getByText(msg('screen.settings.login-required'), { exact: true })).toBeVisible();
    const toLogin = main.getByRole('link', { name: msg('guest-notice.login') });
    await expect(toLogin).toHaveAttribute('href', '/login?next=%2Fsettings');
    await expect(main.getByRole('link')).toHaveCount(1);
    await expect(main.locator('input, button, select, textarea, form')).toHaveCount(0);
    await expect(main.getByRole('heading', { level: 2 })).toHaveCount(0);
    await expect(guestBand(page)).toBeVisible();
    const header = page.locator('header');
    await expect(header.getByRole('link', { name: msg('nav.login'), exact: true })).toHaveAttribute('href', '/login');

    // ログインの画面へ進む。戻り先は next に入り、帯は出ない (1.9、5.6)
    await toLogin.click();
    await expect(page).toHaveURL(/\/login\?next=%2Fsettings$/);
    await expect(loginButton(page)).toBeVisible();
    await expect(guestBand(page)).toHaveCount(0);

    // Google の代わりにテスト専用のログインで Cookie を作り、Google から戻ったときと同じ完了の URL を開く
    // （ボタンの callbackURL は /login/complete?next={戻り先}）
    const member = await loginAs(context);
    await page.goto('/login/complete?next=%2Fsettings');

    // 設定に戻る (1.5、5.6)。ヘッダーに表示名と設定、ログインの導線と帯はない (5.2、5.4)
    await expect(page).toHaveURL(/\/settings$/);
    await expect(main.getByRole('heading', { level: 1 })).toHaveText(msg('screen.settings.title'));
    await expect(main.getByText(msg('screen.settings.login-required'), { exact: true })).toHaveCount(0);
    await expect(header.getByText(msg('header.signed-in-as').replace('{name}', member.name), { exact: true })).toBeVisible();
    await expect(header.getByRole('link', { name: msg('nav.settings'), exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(header.getByRole('link', { name: msg('nav.login'), exact: true })).toHaveCount(0);
    await expect(guestBand(page)).toHaveCount(0);

    // ほかの画面でも帯はない (5.4)
    await page.goto('/calendar');
    await expect(header.getByText(msg('header.signed-in-as').replace('{name}', member.name), { exact: true })).toBeVisible();
    await expect(guestBand(page)).toHaveCount(0);
    expect(problems).toEqual([]);
  });

  test('戻り先がわからないときは、ログインの完了のあとトップに移る (1.5)', async ({ page, context }) => {
    const problems = watchConsole(page);
    await loginAs(context);
    await page.goto('/login/complete?next=https%3A%2F%2Fexample.com%2F');
    await expect(page).toHaveURL(/^[^?#]*:\/\/[^/]+\/$/);
    await expect(guestBand(page)).toHaveCount(0);
    expect(problems).toEqual([]);
  });

  test('会員がログインの画面を開くと、ボタンの代わりにすでにログインしていることと、トップと設定への導線が出る (1.8)', async ({
    page,
    context,
  }) => {
    const problems = watchConsole(page);
    const member = await loginAs(context);
    await page.goto('/login');
    const note = page.getByRole('note');
    await expect(note).toContainText(msg('screen.login.already').replace('{name}', member.name));
    await expect(note.getByRole('link', { name: msg('screen.login.to-top') })).toHaveAttribute('href', '/');
    await expect(note.getByRole('link', { name: msg('nav.settings') })).toHaveAttribute('href', '/settings');
    await expect(loginButton(page)).toHaveCount(0);
    await expect(guestBand(page)).toHaveCount(0);
    expect(problems).toEqual([]);
  });
});
