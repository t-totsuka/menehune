// 投稿とコメントの E2E（070 の 6.1、design.md の「Testing Strategy」の E2E）。どのテストも、テスト専用のログイン
// （helpers/auth.ts の loginAs）で毎回新しい会員を作り、対象日は実行ごとに翌年の投稿のない日付を選ぶ
// （helpers/posts.ts の pickEmptyDateNextYear）。同じシナリオを日本語と英語のブラウザで動かす（文言は辞書の値と照らす）
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { loginAs, type TestMember } from './helpers/auth';
import { msg } from './helpers/messages';
import { createCommentViaApi, createPostViaApi, pickEmptyDateNextYear } from './helpers/posts';

type Locale = 'ja' | 'en';

const BROWSER_LOCALES: Record<Locale, string> = { ja: 'ja-JP', en: 'en-US' };

/** 辞書の文言の {name} などを埋める */
function text(key: string, locale: Locale, vars: Record<string, string | number> = {}): string {
  return Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), msg(key, locale));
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

interface Actor {
  context: BrowserContext;
  page: Page;
  member: TestMember;
  problems: string[];
}

/** その言語の Cookie を付けて、コンテキストを言語にそろえる（会員の言語の初期値も、この Cookie から決まる） */
async function useLocale(context: BrowserContext, locale: Locale): Promise<void> {
  const base = process.env['E2E_BASE_URL'];
  if (!base) throw new Error('E2E_BASE_URL is required');
  await context.addCookies([{ name: 'locale', value: locale, url: base }]);
}

/** 新しい会員を、新しいブラウザのコンテキスト（別の端末）で作ってログインする */
async function newMember(browser: Browser, locale: Locale, label: string, opened: BrowserContext[]): Promise<Actor> {
  const context = await browser.newContext({ locale: BROWSER_LOCALES[locale] });
  opened.push(context);
  await useLocale(context, locale);
  const member = await loginAs(context, { name: `${label} ${Math.random().toString(36).slice(2, 8)}` });
  const page = await context.newPage();
  return { context, page, member, problems: watchConsole(page) };
}

/** 投稿の詳細への導線（PostCard と自分の投稿の一覧は、どちらも /posts/{id} への a を持つ） */
function postLink(page: Page, postId: string) {
  return page.locator(`main a[href="/posts/${postId}"]`);
}

function headerNotices(page: Page) {
  return page.locator('header a[href="/my-posts#notices"]');
}

/** コメントの木の中の、そのコメントの li */
function commentItem(page: Page, commentId: string) {
  return page.locator(`li[data-comment-id="${commentId}"]`);
}

/** その li の直下の返信の li（入れ子の形を確かめる） */
function childCommentIds(page: Page, commentId: string): Promise<string[]> {
  return commentItem(page, commentId)
    .locator(':scope > ol > li')
    .evaluateAll((items) => items.map((item) => item.getAttribute('data-comment-id') ?? ''));
}

/** 投稿の作成の画面で投稿し、移った詳細の画面の URL から投稿の id を返す */
async function submitNewPost(page: Page, locale: Locale, body: string, guestVisible: boolean): Promise<string> {
  const form = page.locator('main form');
  await form.getByLabel(msg('screen.post-edit.body', locale), { exact: true }).fill(body);
  await form.getByRole('checkbox', { name: msg('screen.post-edit.guest-visible', locale) }).setChecked(guestVisible);
  await form.getByRole('button', { name: msg('button.post', locale), exact: true }).click();
  await expect(page).toHaveURL(/\/posts\/[0-9a-f-]{36}$/);
  return new URL(page.url()).pathname.split('/').pop() ?? '';
}

/** コメントの入力欄（先頭）か返信の入力欄に書いて送り、新しいコメントの id を返す */
async function sendComment(page: Page, locale: Locale, label: string, body: string): Promise<string> {
  const field = page.getByLabel(label, { exact: true });
  await field.fill(body);
  const form = page.locator('form').filter({ has: field });
  const response = page.waitForResponse(
    (res) => res.request().method() === 'POST' && /\/api\/posts\/[^/]+\/comments$/.test(new URL(res.url()).pathname),
  );
  await form.getByRole('button', { name: msg('button.submit', locale), exact: true }).click();
  const res = await response;
  expect(res.status()).toBe(201);
  const { id } = (await res.json()) as { id: string };
  // 送ったコメントはツリーの中に出て、その位置へ移る (7.6)
  await expect(page).toHaveURL(new RegExp(`#comment-${id}$`));
  await expect(page.locator(`#comment-${id}`)).toBeFocused();
  return id;
}

for (const locale of ['ja', 'en'] as const) {
  test.describe(`投稿とコメント（${locale}）`, () => {
    test.use({ locale: BROWSER_LOCALES[locale] });

    const opened: BrowserContext[] = [];
    test.afterEach(async () => {
      for (const context of opened.splice(0)) await context.close();
    });

    test('会員だけに公開の投稿は、未ログインではトップと日の詳細に出ず、詳細はログインの案内になり、ログインすると詳細に戻る (4.3、4.4)', async ({
      browser,
      page,
      context,
    }) => {
      const a = await newMember(browser, locale, 'A', opened);
      const date = await pickEmptyDateNextYear(a.context);
      const body = `会員だけの投稿 ${locale} ${date}`;

      // A が日の詳細の「投稿する」から、会員だけに公開で投稿する
      await a.page.goto(`/calendar/${date}`);
      await a.page.locator('main').getByRole('link', { name: msg('screen.day-detail.new-post', locale), exact: true }).click();
      await expect(a.page).toHaveURL(new RegExp(`/posts/new\\?date=${date}$`));
      await expect(a.page.getByLabel(msg('screen.post-edit.target-date', locale), { exact: true })).toHaveValue(date);
      const postId = await submitNewPost(a.page, locale, body, false);
      await expect(a.page.locator('main')).toContainText(body);
      await expect(a.page.locator('main')).toContainText(msg('post-card.visibility.members', locale));

      // 会員には、トップの新しい投稿と日の詳細に出る（未ログインの確かめの対照）
      await a.page.goto('/');
      await expect(postLink(a.page, postId)).toBeVisible();
      await a.page.goto(`/calendar/${date}`);
      await expect(postLink(a.page, postId)).toBeVisible();

      // 未ログイン：トップにも日の詳細にも出ない
      const problems = watchConsole(page);
      await useLocale(context, locale);
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      await expect(page.locator('main')).toBeVisible();
      await expect(postLink(page, postId)).toHaveCount(0);
      await page.goto(`/calendar/${date}`);
      await expect(page.locator('main').getByText(msg('empty.posts', locale), { exact: true })).toBeVisible();
      await expect(postLink(page, postId)).toHaveCount(0);

      // 詳細は、本文と投稿者を出さず、理由とログインへの導線を出す (4.3)
      await page.goto(`/posts/${postId}`);
      const main = page.locator('main');
      await expect(main.getByRole('heading', { level: 1 })).toHaveText(msg('screen.post-detail.title', locale));
      await expect(main.getByText(msg('guest-notice.private-post', locale), { exact: true })).toBeVisible();
      await expect(main).not.toContainText(body);
      await expect(main).not.toContainText(a.member.name);
      const toLogin = main.getByRole('link', { name: msg('guest-notice.login', locale) });
      await expect(toLogin).toHaveAttribute('href', `/login?next=%2Fposts%2F${postId}`);

      // ログインの画面へ進み、テスト専用のログインのあと、Google から戻ったときと同じ完了の URL を開くと詳細に戻る (4.4)
      await toLogin.click();
      await expect(page).toHaveURL(new RegExp(`/login\\?next=%2Fposts%2F${postId}$`));
      await loginAs(context);
      await page.goto(`/login/complete?next=%2Fposts%2F${postId}`);
      await expect(page).toHaveURL(new RegExp(`/posts/${postId}$`));
      await expect(main).toContainText(body);
      await expect(main).toContainText(a.member.name);
      expect(problems).toEqual([]);
      expect(a.problems).toEqual([]);
    });

    test('コメント、返信、返信の返信がツリーになり、お知らせの件数と「返信を見る」で位置へ移って既読になり、返信のある自分のコメントを消すと「削除されたコメント」が残る (7.6、7.7、8.5、10.6、10.9、10.10)', async ({
      browser,
    }) => {
      const a = await newMember(browser, locale, 'A', opened);
      const b = await newMember(browser, locale, 'B', opened);
      const date = await pickEmptyDateNextYear(a.context);
      const postId = await createPostViaApi(a.context, { targetDate: date, body: `ツリーの投稿 ${date}`, guestVisible: false });

      // お知らせがないとき、A のヘッダーは「お知らせ」 (10.6)
      await a.page.goto('/');
      await expect(headerNotices(a.page)).toHaveText(msg('notice.label', locale));

      // B が投稿にコメントする
      await b.page.goto(`/posts/${postId}`);
      const bComment = await sendComment(b.page, locale, msg('screen.post-detail.comment-label', locale), `B のコメント ${date}`);

      // A のヘッダーに「お知らせ（未読 1 件）」が出て、お知らせの節へ移れる (10.6)
      await a.page.reload();
      await expect(headerNotices(a.page)).toHaveText(text('notice.header-unread', locale, { count: 1 }));
      await headerNotices(a.page).click();
      await expect(a.page).toHaveURL(/\/my-posts#notices$/);
      const notices = a.page.locator('section#notices');
      const firstNotice = notices.locator('li').filter({ hasText: `B のコメント ${date}` });
      await expect(firstNotice).toHaveAttribute('data-read', 'false');
      await expect(firstNotice).toContainText(msg('notice.unread', locale));

      // 「返信を見る」でコメントの位置へ移って目立たせ (10.9)、既読になる (10.10)
      await firstNotice.locator('a', { hasText: msg('notice.open', locale) }).click();
      await expect(a.page).toHaveURL(new RegExp(`/posts/${postId}#comment-${bComment}$`));
      await expect(a.page.locator(`#comment-${bComment}`)).toBeFocused();
      await expect(a.page.locator(`#comment-${bComment}`)).toHaveAttribute('data-targeted', '');
      // ヘッダーの件数は次の読み直しで新しくなる（5.7 の注記）
      await a.page.goto('/my-posts');
      await expect(notices.locator('li').filter({ hasText: `B のコメント ${date}` })).toHaveAttribute('data-read', 'true');
      await expect(notices.locator('li').filter({ hasText: `B のコメント ${date}` })).toContainText(msg('notice.read', locale));
      await expect(headerNotices(a.page)).toHaveText(msg('notice.label', locale));

      // A が B のコメントに返信する（返信先の下に開く入力欄）
      await a.page.goto(`/posts/${postId}`);
      await commentItem(a.page, bComment)
        .getByRole('button', { name: text('comment.reply-open', locale, { name: b.member.name }) })
        .click();
      const aReply = await sendComment(a.page, locale, text('comment.reply-label', locale, { name: b.member.name }), `A の返信 ${date}`);

      // B が A の返信に返信する
      await b.page.reload();
      await commentItem(b.page, aReply)
        .getByRole('button', { name: text('comment.reply-open', locale, { name: a.member.name }) })
        .click();
      const bReply = await sendComment(b.page, locale, text('comment.reply-label', locale, { name: a.member.name }), `B の返信の返信 ${date}`);

      // ツリーの形：B のコメント > A の返信 > B の返信の返信（段は 1 から数える） (7.7)
      for (const page of [a.page, b.page]) {
        await page.goto(`/posts/${postId}`);
        const tree = page.getByRole('list', { name: msg('comment.tree-label', locale), exact: true });
        await expect(tree.locator(':scope > li')).toHaveCount(1);
        await expect(tree.locator(':scope > li')).toHaveAttribute('data-comment-id', bComment);
        expect(await childCommentIds(page, bComment)).toEqual([aReply]);
        expect(await childCommentIds(page, aReply)).toEqual([bReply]);
        await expect(commentItem(page, bComment)).toHaveAttribute('data-depth', '1');
        await expect(commentItem(page, aReply)).toHaveAttribute('data-depth', '2');
        await expect(commentItem(page, bReply)).toHaveAttribute('data-depth', '3');
        await expect(page.locator(`#comment-${aReply}`)).toContainText(`A の返信 ${date}`);
        await expect(page.locator(`#comment-${bReply}`)).toContainText(`B の返信の返信 ${date}`);
      }

      // A には返信のお知らせが 1 件だけ未読で来る
      await a.page.goto('/my-posts');
      await expect(headerNotices(a.page)).toHaveText(text('notice.header-unread', locale, { count: 1 }));
      const replyNotice = notices.locator('li').filter({ hasText: `B の返信の返信 ${date}` });
      await expect(replyNotice).toHaveAttribute('data-read', 'false');
      await expect(replyNotice).toContainText(text('notice.summary', locale, { name: b.member.name }));
      await replyNotice.locator('a', { hasText: msg('notice.open', locale) }).click();
      await expect(a.page).toHaveURL(new RegExp(`/posts/${postId}#comment-${bReply}$`));
      await expect(a.page.locator(`#comment-${bReply}`)).toBeFocused();
      await expect(a.page.locator(`#comment-${bReply}`)).toHaveAttribute('data-targeted', '');
      await a.page.goto('/my-posts');
      await expect(replyNotice).toHaveAttribute('data-read', 'true');
      await expect(headerNotices(a.page)).toHaveText(msg('notice.label', locale));

      // B が返信のある自分のコメントを消すと、その位置に「削除されたコメント」が出て、返信は残る (8.5)
      await b.page.goto(`/posts/${postId}`);
      await commentItem(b.page, bComment).locator(':scope > div').getByRole('button', { name: msg('button.delete', locale), exact: true }).click();
      const dialog = b.page.getByRole('dialog', { name: msg('comment.delete.confirm-title', locale) });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: msg('comment.delete.confirm', locale), exact: true }).click();
      await expect(dialog).toBeHidden();
      for (const page of [b.page, a.page]) {
        if (page === a.page) await page.goto(`/posts/${postId}`);
        await expect(page.locator(`#comment-${bComment}`)).toHaveText(msg('comment.removed', locale));
        await expect(page.locator(`#comment-${bComment}`)).not.toContainText(`B のコメント ${date}`);
        expect(await childCommentIds(page, bComment)).toEqual([aReply]);
        expect(await childCommentIds(page, aReply)).toEqual([bReply]);
        await expect(page.locator(`#comment-${aReply}`)).toContainText(msg('comment.reply-to-deleted', locale));
        await expect(page.locator(`#comment-${aReply}`)).toContainText(`A の返信 ${date}`);
      }
      expect(a.problems).toEqual([]);
      expect(b.problems).toEqual([]);
    });

    test('自分の投稿の画面で、状態とコメントの件数を出し、編集でき、投稿を削除すると詳細が削除済みの表示になる (9.5、3.4)', async ({
      browser,
    }) => {
      const a = await newMember(browser, locale, 'A', opened);
      const b = await newMember(browser, locale, 'B', opened);
      const date = await pickEmptyDateNextYear(a.context);
      const postId = await createPostViaApi(a.context, { targetDate: date, body: `自分の投稿 ${date}`, guestVisible: false });
      await createCommentViaApi(b.context, postId, 'コメント 1');
      await createCommentViaApi(b.context, postId, 'コメント 2');

      // 状態（会員だけ）、公開範囲、本文の冒頭、コメントの件数 (9.5)
      await a.page.goto('/my-posts');
      const list = a.page.getByRole('list', { name: msg('screen.my-posts.list-label', locale), exact: true });
      const item = list.locator('article').filter({ has: a.page.locator(`a[href="/posts/${postId}"]`) });
      await expect(item).toHaveAttribute('data-status', 'members-only');
      await expect(item).toContainText(`自分の投稿 ${date}`);
      await expect(item).toContainText(text('post-card.status-label', locale, { status: msg('post.status.members-only', locale) }));
      await expect(item).toContainText(text('post-card.comment-count', locale, { count: 2 }));

      // 編集：本文と公開範囲を変えて保存すると詳細へ移り、一覧の状態が公開中になる
      const formatted = await item.locator('time').textContent();
      await item.getByRole('link', { name: text('screen.my-posts.edit-label', locale, { date: formatted ?? '' }) }).click();
      await expect(a.page).toHaveURL(new RegExp(`/posts/${postId}/edit$`));
      const body = a.page.getByLabel(msg('screen.post-edit.body', locale), { exact: true });
      await expect(body).toHaveValue(`自分の投稿 ${date}`);
      await body.fill(`編集した投稿 ${date}`);
      await a.page.getByRole('checkbox', { name: msg('screen.post-edit.guest-visible', locale) }).check();
      await a.page.getByRole('button', { name: msg('button.save', locale), exact: true }).click();
      await expect(a.page).toHaveURL(new RegExp(`/posts/${postId}$`));
      await expect(a.page.locator('main')).toContainText(`編集した投稿 ${date}`);
      await expect(a.page.locator('main')).toContainText(msg('screen.post-detail.edited-at', locale));
      await a.page.goto('/my-posts');
      await expect(item).toHaveAttribute('data-status', 'public');
      await expect(item).toContainText(`編集した投稿 ${date}`);
      await expect(item).toContainText(text('post-card.status-label', locale, { status: msg('post.status.public', locale) }));

      // 削除すると、詳細はだれにも削除済みの表示になる (3.4)
      await a.page.goto(`/posts/${postId}`);
      await a.page.getByRole('button', { name: msg('screen.post-detail.delete', locale), exact: true }).click();
      const dialog = a.page.getByRole('dialog', { name: msg('post.delete.confirm-title', locale) });
      await dialog.getByRole('button', { name: msg('post.delete.confirm', locale), exact: true }).click();
      const main = a.page.locator('main');
      await expect(main.getByRole('note')).toContainText(msg('screen.post-detail.deleted', locale));
      await expect(main).not.toContainText(`編集した投稿 ${date}`);
      await expect(main).not.toContainText('コメント 1');
      await b.page.goto(`/posts/${postId}`);
      await expect(b.page.locator('main').getByRole('note')).toContainText(msg('screen.post-detail.deleted', locale));
      await expect(b.page.locator('main')).not.toContainText('コメント 1');

      // 自分の投稿の画面では削除済みになり、件数と編集の導線は出ない (9.5、9.9)
      await a.page.goto('/my-posts');
      await expect(item).toHaveAttribute('data-status', 'deleted');
      await expect(item).toContainText(msg('post.status.deleted', locale));
      await expect(item.getByRole('link', { name: msg('button.edit', locale) })).toHaveCount(0);
      await expect(item).not.toContainText(text('post-card.comment-count', locale, { count: 2 }));
      expect(a.problems).toEqual([]);
      expect(b.problems).toEqual([]);
    });

    test('日の詳細は 30 件までページ送りを出さず、4 人の会員の 31 件では 30 件ごとのページに分ける (6.3)', async ({ browser, page, context }) => {
      const members = await Promise.all(['P', 'Q', 'R', 'S'].map((label) => newMember(browser, locale, label, opened)));
      const date = await pickEmptyDateNextYear(members[0]!.context);
      // 1 人あたり 1 時間に 10 件まで（11.1）なので、4 人で 8、8、8、7 件に分ける
      const counts = [8, 8, 8, 6];
      await Promise.all(
        members.map(async (m, i) => {
          for (let n = 0; n < counts[i]!; n += 1) {
            await createPostViaApi(m.context, { targetDate: date, body: `ページ送り ${m.member.name} ${n + 1}`, guestVisible: true });
          }
        }),
      );

      const problems = watchConsole(page);
      await useLocale(context, locale);
      const main = page.locator('main');
      const nav = main.getByRole('navigation', { name: msg('pager.posts-label', locale), exact: true });
      const cards = main.locator('article').filter({ has: page.locator('a[href^="/posts/"]') });

      // 30 件ではページ送りを出さない
      await page.goto(`/calendar/${date}`);
      await expect(cards).toHaveCount(30);
      await expect(nav).toHaveCount(0);

      // 31 件目で 2 ページになる
      await createPostViaApi(members[3]!.context, { targetDate: date, body: `ページ送り ${members[3]!.member.name} 7`, guestVisible: true });
      await page.reload();
      await expect(cards).toHaveCount(30);
      await expect(nav).toBeVisible();
      await expect(nav).toContainText(text('pager.range', locale, { from: 1, to: 30, total: 31 }));
      await expect(nav.getByRole('button', { name: text('pager.page-label', locale, { page: 1 }) })).toHaveAttribute('aria-current', 'page');
      const firstPage = await cards.locator('a').evaluateAll((links) => links.map((link) => link.getAttribute('href')));

      await nav.getByRole('button', { name: text('pager.page-label', locale, { page: 2 }) }).click();
      await expect(cards).toHaveCount(1);
      await expect(nav).toContainText(text('pager.range', locale, { from: 31, to: 31, total: 31 }));
      await expect(nav.getByRole('button', { name: text('pager.page-label', locale, { page: 2 }) })).toHaveAttribute('aria-current', 'page');
      const secondPage = await cards.locator('a').getAttribute('href');
      expect(firstPage).not.toContain(secondPage);

      // 前へで 1 ページ目に戻る
      await nav.getByRole('button', { name: msg('pager.prev', locale), exact: true }).click();
      await expect(cards).toHaveCount(30);
      await expect(nav).toContainText(text('pager.range', locale, { from: 1, to: 30, total: 31 }));
      expect(problems).toEqual([]);
    });

    test('退会すると、退会者の投稿が一覧から消えて詳細は削除済みになり、返信のあるコメントは「削除されたコメント」になる (12.1、12.2)', async ({
      browser,
    }) => {
      const c = await newMember(browser, locale, 'C', opened);
      const d = await newMember(browser, locale, 'D', opened);
      const date = await pickEmptyDateNextYear(c.context);
      const cPost = await createPostViaApi(c.context, { targetDate: date, body: `残る投稿 ${date}`, guestVisible: true });
      const dPost = await createPostViaApi(d.context, { targetDate: date, body: `退会者の投稿 ${date}`, guestVisible: true });
      const dComment = await createCommentViaApi(d.context, cPost, `退会者のコメント ${date}`);
      const cReply = await createCommentViaApi(c.context, cPost, `C の返信 ${date}`, dComment);

      await c.page.goto(`/calendar/${date}`);
      await expect(postLink(c.page, cPost)).toBeVisible();
      await expect(postLink(c.page, dPost)).toBeVisible();

      // D が設定の画面から退会する
      await d.page.goto('/settings');
      await d.page
        .getByRole('group', { name: msg('account.withdraw.title', locale) })
        .getByRole('button', { name: msg('account.withdraw.button', locale) })
        .click();
      await d.page
        .getByRole('dialog', { name: msg('account.withdraw.confirm-title', locale) })
        .getByRole('button', { name: msg('account.withdraw.confirm', locale) })
        .click();
      await expect(d.page).toHaveURL(/\/\?account=withdrawn$/);

      // 退会者の投稿は日の詳細から消え、詳細は削除済みの表示になる (12.1)
      await c.page.reload();
      await expect(postLink(c.page, cPost)).toBeVisible();
      await expect(postLink(c.page, dPost)).toHaveCount(0);
      await c.page.goto(`/posts/${dPost}`);
      await expect(c.page.locator('main').getByRole('note')).toContainText(msg('screen.post-detail.deleted', locale));
      await expect(c.page.locator('main')).not.toContainText(`退会者の投稿 ${date}`);
      await expect(c.page.locator('main')).not.toContainText(d.member.name);

      // 返信のある退会者のコメントは「削除されたコメント」になり、返信のつながりは残る (12.2)
      await c.page.goto(`/posts/${cPost}`);
      await expect(c.page.locator(`#comment-${dComment}`)).toHaveText(msg('comment.removed', locale));
      expect(await childCommentIds(c.page, dComment)).toEqual([cReply]);
      await expect(c.page.locator(`#comment-${cReply}`)).toContainText(`C の返信 ${date}`);
      await expect(c.page.locator(`#comment-${cReply}`)).toContainText(msg('comment.reply-to-deleted', locale));
      await expect(c.page.locator('main')).not.toContainText(`退会者のコメント ${date}`);
      await expect(c.page.locator('main')).not.toContainText(d.member.name);
      expect(c.problems).toEqual([]);
      expect(d.problems).toEqual([]);
    });
  });
}
