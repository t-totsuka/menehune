// 会員とログインの E2E（design.md の「Testing Strategy」の E2E）。どのテストも Cookie のない新しい
// ブラウザのコンテキストから始め、ログインはテスト専用のログイン（helpers/auth.ts の loginAs）で行う。
// Google には接続しない（ログインのボタンの移動は遮断して URL だけを調べる）
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { loginAs, type TestMember } from './helpers/auth';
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
    // Next.js のページの移動の読み上げ（#__next-route-announcer__ も role="alert"）と区別するため、本文の中で探す
    await expect(page.locator('main').getByRole('alert')).toHaveText(msg('auth.login.canceled'));
    await expect(loginButton(page)).toBeVisible();
    await expect(page.locator('header').getByRole('link', { name: msg('nav.login'), exact: true })).toBeVisible();
    expect(problems).toEqual([]);
  });

  test('ログインが失敗して戻ると、失敗の表示が出て、もう一度押せる (1.7)', async ({ page }) => {
    const problems = watchConsole(page);
    await page.goto('/login?error=state_mismatch');
    await expect(page.locator('main').getByRole('alert')).toHaveText(msg('auth.login.failed'));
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

// ---- 設定、言語、ログアウト、退会（5.2） ----

type Locale = 'ja' | 'en';

interface SecondDevice {
  context: BrowserContext;
  page: Page;
  problems: string[];
}

// 同じ会員の別の端末（新しいブラウザのコンテキスト）を作り、同じ subject でログインする（2 つ目のセッション。3.3）
async function openAs(browser: Browser, member: TestMember): Promise<SecondDevice> {
  const context = await browser.newContext();
  await loginAs(context, member);
  const page = await context.newPage();
  return { context, page, problems: watchConsole(page) };
}

function header(page: Page) {
  return page.locator('header');
}

function signedInAs(page: Page, name: string, locale: Locale = 'ja') {
  return header(page).getByText(msg('header.signed-in-as', locale).replace('{name}', name), { exact: true });
}

function headerLoginLink(page: Page, locale: Locale = 'ja') {
  return header(page).getByRole('link', { name: msg('nav.login', locale), exact: true });
}

function headerLocaleButton(page: Page, target: Locale, locale: Locale) {
  return header(page)
    .getByRole('group', { name: msg('toggle.lang.label', locale) })
    .getByRole('button', { name: msg(`toggle.lang.${target}`) });
}

async function sessionToken(context: BrowserContext): Promise<string | undefined> {
  return (await context.cookies()).find((cookie) => cookie.name.endsWith('session_token'))?.value;
}

async function cookieValue(context: BrowserContext, name: string): Promise<string | undefined> {
  return (await context.cookies()).find((cookie) => cookie.name === name)?.value;
}

/** API から会員を読む（GET /api/me。コンテキストの Cookie で送る） */
async function fetchMe(context: BrowserContext): Promise<{ displayName: string; locale: string } | null> {
  const response = await context.request.get('/api/me');
  expect(response.status()).toBe(200);
  return ((await response.json()) as { member: { displayName: string; locale: string } | null }).member;
}

/** 言語の保存（PUT /api/me/locale）の応答を待つ */
function waitForLocaleSaved(page: Page) {
  return page.waitForResponse((res) => res.request().method() === 'PUT' && new URL(res.url()).pathname === '/api/me/locale');
}

interface SettingsValues {
  displayName: string;
  guestVisible: boolean;
  precision: 'exact' | 'fuzzed-1km' | 'municipality' | 'prefecture' | 'country';
  replyNotices: boolean;
}

function settingsForm(page: Page, locale: Locale = 'ja') {
  return {
    displayName: page.getByLabel(msg('screen.settings.display-name', locale), { exact: true }),
    guestVisible: (visible: boolean) =>
      page.getByRole('radio', {
        name: msg(visible ? 'screen.settings.guest-visible-yes' : 'screen.settings.guest-visible-no', locale),
      }),
    precision: (precision: SettingsValues['precision']) =>
      page.getByRole('radio', { name: msg(`location.precision.${precision}`, locale), exact: true }),
    replyNotices: page.getByRole('checkbox', { name: msg('screen.settings.reply-notices', locale) }),
    save: page.getByRole('button', { name: msg('button.save', locale) }),
    status: page.locator('form').getByRole('status'),
  };
}

async function fillSettings(page: Page, values: SettingsValues): Promise<void> {
  const form = settingsForm(page);
  await form.displayName.fill(values.displayName);
  await form.guestVisible(values.guestVisible).check();
  await form.precision(values.precision).check();
  await form.replyNotices.setChecked(values.replyNotices);
}

async function expectSettings(page: Page, values: SettingsValues, locale: Locale = 'ja'): Promise<void> {
  const form = settingsForm(page, locale);
  await expect(form.displayName).toHaveValue(values.displayName);
  await expect(form.guestVisible(values.guestVisible)).toBeChecked();
  await expect(form.guestVisible(!values.guestVisible)).not.toBeChecked();
  await expect(form.precision(values.precision)).toBeChecked();
  if (values.replyNotices) await expect(form.replyNotices).toBeChecked();
  else await expect(form.replyNotices).not.toBeChecked();
}

/** 会員が初めて作られたときの設定（6.2、8.2、8.4、8.6） */
function initialSettings(member: TestMember): SettingsValues {
  return { displayName: member.name, guestVisible: true, precision: 'municipality', replyNotices: true };
}

function changedSettings(member: TestMember): SettingsValues {
  return { displayName: `新しい名前 ${member.subject.slice(-6)}`, guestVisible: false, precision: 'country', replyNotices: false };
}

// 退会の区画のボタン（確認の dialog の確認のボタンと同じ文言なので、区画の中に絞る）
function withdrawButton(page: Page) {
  return page.getByRole('group', { name: msg('account.withdraw.title') }).getByRole('button', { name: msg('account.withdraw.button') });
}

function confirmDialog(page: Page) {
  return page.getByRole('dialog', { name: msg('account.withdraw.confirm-title') });
}

test.describe('設定の保存と同じ会員の別の端末', () => {
  const devices: SecondDevice[] = [];
  test.afterEach(async () => {
    for (const device of devices.splice(0)) await device.context.close();
  });

  test('表示名と既定値は保存のボタンでだけ保存され、再読み込みと別の端末でも同じ値になり、ヘッダーの表示名が変わる (6.8、6.9、3.3)', async ({
    page,
    context,
    browser,
  }) => {
    const problems = watchConsole(page);
    const member = await loginAs(context);
    const other = await openAs(browser, member);
    devices.push(other);

    // 端末ごとに別のセッション（3.3）
    const [mine, theirs] = await Promise.all([sessionToken(context), sessionToken(other.context)]);
    expect(mine).toBeTruthy();
    expect(theirs).toBeTruthy();
    expect(mine).not.toBe(theirs);

    await page.goto('/settings');
    await expectSettings(page, initialSettings(member));
    await expect(signedInAs(page, member.name)).toBeVisible();

    // 保存の前は、ほかの端末に反映しない（6.9）。表示名は前後に空白を付けて入れる（6.5）
    const changed = changedSettings(member);
    await fillSettings(page, { ...changed, displayName: `  ${changed.displayName} ` });
    await other.page.goto('/settings');
    await expectSettings(other.page, initialSettings(member));
    expect((await fetchMe(context))?.displayName).toBe(member.name);

    // 保存すると、保存したことを表示し、前後の空白を除いた値になり、ヘッダーの表示名が変わる（6.5、6.8）
    const form = settingsForm(page);
    await form.save.click();
    await expect(form.status).toHaveText(msg('status.saved'));
    await expectSettings(page, changed);
    await expect(signedInAs(page, changed.displayName)).toBeVisible();

    // 再読み込みでも同じ値
    await page.reload();
    await expectSettings(page, changed);
    await expect(signedInAs(page, changed.displayName)).toBeVisible();

    // 別の端末（2 つ目のセッション）でも同じ値
    await other.page.reload();
    await expectSettings(other.page, changed);
    await expect(signedInAs(other.page, changed.displayName)).toBeVisible();

    expect(problems).toEqual([]);
    expect(other.problems).toEqual([]);
  });

  test('ヘッダーで英語に切り替えると、設定の画面のラジオも英語になり、別の端末でログインすると英語で表示される (7.1、7.3、7.4)', async ({
    page,
    context,
    browser,
  }) => {
    const problems = watchConsole(page);
    const member = await loginAs(context);
    await page.goto('/settings');
    await expect(page.getByRole('radio', { name: msg('toggle.lang.ja') })).toBeChecked();
    await expect(headerLocaleButton(page, 'ja', 'ja')).toHaveAttribute('aria-pressed', 'true');

    // ヘッダーで切り替えると、保存のボタンを待たずに英語になり、会員の言語にも保存する（7.1）
    const saved = waitForLocaleSaved(page);
    await headerLocaleButton(page, 'en', 'ja').click();
    expect((await saved).status()).toBe(204);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('main').getByRole('heading', { level: 1 })).toHaveText(msg('screen.settings.title', 'en'));
    // 設定の画面のラジオとヘッダーが同じ値（7.3）
    await expect(headerLocaleButton(page, 'en', 'en')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('radio', { name: msg('toggle.lang.en') })).toBeChecked();
    await expect(page.getByRole('radio', { name: msg('toggle.lang.ja') })).not.toBeChecked();
    expect((await fetchMe(context))?.locale).toBe('en');

    // 別の端末（言語の Cookie がなく、ブラウザは日本語を優先）でログインすると、会員の言語の英語で表示し、
    // その端末の言語も英語にする（7.4）
    const other = await openAs(browser, member);
    devices.push(other);
    await other.page.goto('/login/complete?next=%2Fsettings');
    await expect(other.page).toHaveURL(/\/settings$/);
    await expect(other.page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(other.page.locator('main').getByRole('heading', { level: 1 })).toHaveText(msg('screen.settings.title', 'en'));
    expect(await cookieValue(other.context, 'locale')).toBe('en');
    await expect(headerLocaleButton(other.page, 'en', 'en')).toHaveAttribute('aria-pressed', 'true');
    await expect(other.page.getByRole('radio', { name: msg('toggle.lang.en') })).toBeChecked();
    await expect(signedInAs(other.page, member.name, 'en')).toBeVisible();

    expect(problems).toEqual([]);
    expect(other.problems).toEqual([]);
  });
});

test.describe('ログアウト', () => {
  const devices: SecondDevice[] = [];
  test.afterEach(async () => {
    for (const device of devices.splice(0)) await device.context.close();
  });

  test('ログアウトするとトップに移って未ログインの表示になり、言語とテーマは保たれ、別の端末のセッションは残る (4.2–4.4)', async ({
    page,
    context,
    browser,
  }) => {
    const problems = watchConsole(page);
    const member = await loginAs(context);
    const other = await openAs(browser, member);
    devices.push(other);
    await other.page.goto('/');
    await expect(signedInAs(other.page, member.name)).toBeVisible();

    // この端末で英語とダークを選ぶ
    await page.goto('/settings');
    const saved = waitForLocaleSaved(page);
    await headerLocaleButton(page, 'en', 'ja').click();
    expect((await saved).status()).toBe(204);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await header(page)
      .getByRole('group', { name: msg('toggle.theme.label', 'en') })
      .getByRole('button', { name: msg('toggle.theme.dark', 'en') })
      .click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect.poll(() => cookieValue(context, 'theme')).toBe('dark');

    // ログアウト：トップに移り、ヘッダーと帯が未ログインの表示（4.3）
    await page.getByRole('button', { name: msg('nav.logout', 'en') }).click();
    await expect(page).toHaveURL(/^[^?#]*:\/\/[^/]+\/$/);
    await expect(headerLoginLink(page, 'en')).toBeVisible();
    await expect(page.getByRole('region', { name: msg('guest-notice.band-label', 'en') })).toBeVisible();
    await expect(signedInAs(page, member.name, 'en')).toHaveCount(0);
    expect(await sessionToken(context)).toBeUndefined();
    expect(await fetchMe(context)).toBeNull();

    // 言語とテーマは保たれる（4.4）
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await cookieValue(context, 'locale')).toBe('en');
    expect(await cookieValue(context, 'theme')).toBe('dark');

    // 別の端末のセッションは残る（4.2）
    await other.page.reload();
    await expect(signedInAs(other.page, member.name)).toBeVisible();
    await expect(headerLoginLink(other.page)).toHaveCount(0);
    expect((await fetchMe(other.context))?.displayName).toBe(member.name);

    expect(problems).toEqual([]);
    expect(other.problems).toEqual([]);
  });
});

test.describe('退会', () => {
  const devices: SecondDevice[] = [];
  test.afterEach(async () => {
    for (const device of devices.splice(0)) await device.context.close();
  });

  test('退会の確認は背景を操作できない dialog で、キャンセルのボタンと Escape では何も起きない (10.2)', async ({ page, context }) => {
    const problems = watchConsole(page);
    const member = await loginAs(context);
    const deletes: string[] = [];
    page.on('request', (req) => {
      if (req.method() === 'DELETE') deletes.push(req.url());
    });

    await page.goto('/settings');
    const dialog = confirmDialog(page);
    await expect(dialog).toBeHidden();

    // キャンセルのボタン
    await withdrawButton(page).click();
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(msg('account.withdraw.confirm-body'));
    await expect(dialog.getByRole('button', { name: msg('button.cancel') })).toBeFocused();
    // showModal で開いた dialog で、背景（ヘッダーの設定へのリンク）にはフォーカスを移せない（inert）
    expect(await dialog.evaluate((element) => element.matches(':modal'))).toBe(true);
    const settingsLink = header(page).getByRole('link', { name: msg('nav.settings'), exact: true });
    expect(
      await settingsLink.evaluate((element) => {
        (element as HTMLElement).focus();
        return document.activeElement === element;
      }),
    ).toBe(false);
    await dialog.getByRole('button', { name: msg('button.cancel') }).click();
    await expect(dialog).toBeHidden();
    await expect(withdrawButton(page)).toBeFocused();

    // Escape
    await withdrawButton(page).click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(withdrawButton(page)).toBeFocused();

    // 退会の窓口は呼ばれず、会員のまま
    expect(deletes).toEqual([]);
    await page.reload();
    await expect(signedInAs(page, member.name)).toBeVisible();
    expect((await fetchMe(context))?.displayName).toBe(member.name);
    expect(problems).toEqual([]);
  });

  test('退会に失敗すると、dialog を閉じて退会できなかったことを出し、ログインのまま残る (10.10)', async ({ page, context }) => {
    const problems = watchConsole(page);
    const member = await loginAs(context);
    await page.route('**/api/me', (route) =>
      route.request().method() === 'DELETE'
        ? route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ error: { code: 'internal', message: 'error.internal' } }),
          })
        : route.continue(),
    );

    await page.goto('/settings');
    await withdrawButton(page).click();
    const dialog = confirmDialog(page);
    await dialog.getByRole('button', { name: msg('account.withdraw.confirm') }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByRole('alert').filter({ hasText: msg('account.withdraw.failed') })).toBeVisible();
    await expect(withdrawButton(page)).toBeEnabled();
    await expect(withdrawButton(page)).toBeFocused();
    await expect(page).toHaveURL(/\/settings$/);
    await page.reload();
    await expect(signedInAs(page, member.name)).toBeVisible();
    expect((await fetchMe(context))?.displayName).toBe(member.name);
    // 差し替えた 500 の応答による、ブラウザの読み込みの失敗の記録だけは除く
    expect(problems.filter((problem) => !/Failed to load resource: .*500/.test(problem))).toEqual([]);
  });

  test('退会を確かめると、トップに知らせが出て、すべての端末が未ログインになり、同じ識別子でログインし直すと初期値の会員になる (10.6–10.8)', async ({
    page,
    context,
    browser,
  }) => {
    const problems = watchConsole(page);
    const member = await loginAs(context, { name: `退会 ${randomSuffix()}` });
    const other = await openAs(browser, member);
    devices.push(other);

    // 退会の前に、表示名と設定と言語を初期値から変えておく
    await page.goto('/settings');
    await fillSettings(page, changedSettings(member));
    await settingsForm(page).save.click();
    await expect(settingsForm(page).status).toHaveText(msg('status.saved'));
    await other.page.goto('/');
    const saved = waitForLocaleSaved(other.page);
    await headerLocaleButton(other.page, 'en', 'ja').click();
    expect((await saved).status()).toBe(204);
    expect((await fetchMe(context))?.locale).toBe('en');

    // 確かめると、トップに移って退会したことを出し、この端末は未ログイン（10.7）
    await withdrawButton(page).click();
    await confirmDialog(page).getByRole('button', { name: msg('account.withdraw.confirm') }).click();
    await expect(page).toHaveURL(/\/\?account=withdrawn$/);
    await expect(page.locator('main').getByRole('status')).toHaveText(msg('account.withdrawn'));
    await expect(headerLoginLink(page)).toBeVisible();
    await expect(guestBand(page)).toBeVisible();
    expect(await sessionToken(context)).toBeUndefined();
    // 知らせは最初の HTML から role="status" で描かれる
    const html = await (await context.request.get('/?account=withdrawn')).text();
    expect(html).toMatch(new RegExp(`<p[^>]*\\srole="status"[^>]*>${msg('account.withdrawn')}</p>`));

    // ほかの端末のセッションも終わる（10.6）
    await other.page.reload();
    await expect(headerLoginLink(other.page, 'en')).toBeVisible();
    await expect(signedInAs(other.page, changedSettings(member).displayName, 'en')).toHaveCount(0);
    expect(await fetchMe(other.context)).toBeNull();

    // 同じ識別子でログインし直すと、新しい会員として初期値になる（10.8）。言語は、退会の前の英語ではなく、
    // この端末の言語（日本語）が初期値になる（7.5）
    await loginAs(context, member);
    await page.goto('/login/complete?next=%2Fsettings');
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
    await expectSettings(page, initialSettings(member));
    await expect(signedInAs(page, member.name)).toBeVisible();
    await expect(page.getByRole('radio', { name: msg('toggle.lang.ja') })).toBeChecked();
    expect(await fetchMe(context)).toMatchObject({ displayName: member.name, locale: 'ja' });

    expect(problems).toEqual([]);
    expect(other.problems).toEqual([]);
  });
});

test.describe('セッションの延長', () => {
  test('会員のページでは、描画のときとページの移動のときに延長の窓口を呼ぶ (3.2)', async ({ page, context }) => {
    const problems = watchConsole(page);
    await loginAs(context);
    // 呼んだときに開いていたページのパス
    const calls: string[] = [];
    page.on('request', (req) => {
      if (req.method() === 'GET' && new URL(req.url()).pathname === '/api/me/session') calls.push(new URL(page.url()).pathname);
    });

    await page.goto('/');
    await expect.poll(() => calls).toContain('/');
    await page.getByRole('navigation', { name: msg('nav.main') }).getByRole('link', { name: msg('nav.calendar') }).click();
    await expect(page).toHaveURL(/\/calendar$/);
    await expect.poll(() => calls).toContain('/calendar');
    expect(problems).toEqual([]);
  });
});

function randomSuffix(): string {
  return Math.random().toString(36).slice(2, 8);
}
