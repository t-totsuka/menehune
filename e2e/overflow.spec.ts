// はみ出しの E2E（5.4、7.10）。モック集の layout-overflow.spec.mjs と同じ作り。
// ページ × 言語 × テーマごとに 1 つのテスト（20 × 2 × 2 = 80）を作り、その中で 5 つの幅を
// それぞれ開き直して（その幅の端末で開いたのと同じに）確かめる。幅 × 言語 × テーマの 20 通りを
// 20 のページで、合わせて 400 通り。ログインと設定は、未ログインと会員の両方の画面を見る
// （060-auth-users の 5.3。会員の表示名は、ヘッダーで最も長くなる 30 文字にする）。
// 投稿とコメントの画面（070-posts-comments の 6.2。6.12、14.5）は、最初に長い本文（途中で折り返せない URL と
// 語を含む）の投稿と、字下げの上限を超える深さの返信の連なりを窓口で作ってから測る。トップ、投稿の詳細、作成、
// 自分の投稿は、その投稿者（表示名 30 文字）としてログインして開く。投稿の詳細は未ログインでも開く
// 投稿の位置と天気（080-post-location-weather の 8.2。13.5）は、位置つき（「市区町村」）の投稿の詳細を本人と
// 未ログインで、作成の画面を位置をオンにして公開精度の折りたたみを開いた状態で測る。地図の画像など外への要求は
// 1 px の画像で返すか止める（helpers/offline-map.ts）。区域は fixture（.env の GEO_FIXTURE=enabled）を使う
// 幅ごとの失敗は soft assertion で集め、全部を報告する：
//   1. ページが横にスクロールしない
//   2. はみ出している文字の要素がない（e2e/helpers/layout-checks.ts）
//   3. 抜けたキーの目印（⟦key⟧）がない
// 言語とテーマは、利用者が選んだときと同じ Cookie で決める
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { loginAs } from './helpers/auth';
import { collectLayoutIssues, collectMissingKeyMarkers, pageHorizontalOverflow } from './helpers/layout-checks';
import { msg } from './helpers/messages';
import { blockExternalRequests } from './helpers/offline-map';
import { createCommentViaApi, createPostViaApi, E2E_GEO_POINTS, pickEmptyDateNextYear } from './helpers/posts';

const WIDTHS = [360, 600, 960, 1280, 1920];
const LOCALES = ['ja', 'en'] as const;
const THEMES = ['light', 'dark'] as const;
const HEIGHT = 900;
// 表示名の上限（30 文字）ちょうどの、空白のない（途中で折り返せない）名前
const LONGEST_DISPLAY_NAME = 'W'.repeat(30);
// 投稿とコメントの本文に混ぜる、途中で折り返せない URL と語（折り返しの検査のため）
const LONG_URL = `https://example.com/${'very-long-path-segment-'.repeat(8)}end?query=${'x'.repeat(60)}`;
const LONG_WORD = 'Supercalifragilisticexpialidocious'.repeat(4);
const LONG_POST_BODY = [
  '今日は晴れて、夕方の西の空に細い月と金星が並んで見えました。'.repeat(6),
  `参考：${LONG_URL}`,
  LONG_WORD,
  'The thin crescent moon and Venus were side by side low in the western sky after sunset. '.repeat(4),
].join('\n\n');
// 位置つきの投稿の詳細で、地図に区域の形が塗られたこと（map-view.ts が SVG の path に付ける目印）
const AREA_SHAPE = 'main path[data-map-shape="area"]';
// 返信の連なりの深さ（字下げの上限 6 段を超える）
const REPLY_CHAIN_DEPTH = 8;

// 投稿とコメントの画面で使う、作っておいた投稿とその投稿者（beforeAll で作る）
const fixture = { authorSubject: '', postId: '', locatedPostId: '' };

// ready：あとから描かれる部分（Client で読み込む全天図など）。測る前に、これが見えるまで待つ
// member：テスト専用のログインで会員として開く。author：作っておいた投稿の投稿者として開く
// path：関数なら、beforeAll で作った投稿を使うので、テストの中で決める
// offline：外への要求（地図の画像）をネットワークに出さない。prepare：開いたあと、測る前の操作（ready を待つ前）
const PAGES: readonly {
  name: string;
  path: string | (() => string);
  ready?: string;
  member?: boolean;
  author?: boolean;
  offline?: boolean;
  prepare?: (page: Page, locale: (typeof LOCALES)[number]) => Promise<void>;
}[] = [
  { name: 'top', path: '/' },
  { name: 'attribution', path: '/attribution' },
  { name: 'privacy', path: '/privacy' },
  { name: 'astro-events', path: '/astro-events' },
  { name: 'calendar', path: '/calendar' },
  { name: 'day-detail', path: '/calendar/2027-03-20' },
  // 050 の 13.2。夜の空（名前が多い）の条件に固定する
  { name: 'star-chart', path: '/star-chart?at=2026-11-16T20:00&lat=35.6895&lon=139.6917', ready: 'main [role="img"] svg text[data-label]' },
  { name: 'not-found', path: '/no-such-page' },
  { name: 'login (guest)', path: '/login' },
  { name: 'login (member)', path: '/login', member: true },
  { name: 'settings (guest)', path: '/settings' },
  { name: 'settings (member)', path: '/settings', member: true },
  // 070-posts-comments の 6.2
  // ready で、作っておいた投稿や返信の連なり（いちばん深い返信）が描かれていることも確かめる
  { name: 'top (member)', path: '/', ready: 'main a[href^="/posts/"]', member: true, author: true },
  { name: 'post-detail (guest)', path: () => `/posts/${fixture.postId}`, ready: `[data-depth="${REPLY_CHAIN_DEPTH}"]` },
  {
    name: 'post-detail (member)',
    path: () => `/posts/${fixture.postId}`,
    ready: `[data-depth="${REPLY_CHAIN_DEPTH}"]`,
    member: true,
    author: true,
  },
  { name: 'post-new (member)', path: '/posts/new', ready: 'main form textarea', member: true, author: true },
  { name: 'my-posts (member)', path: '/my-posts', ready: 'section#notices li', member: true, author: true },
  // 080-post-location-weather の 8.2。ready で、「場所と空のようす」の地図に区域の形が塗られたことを確かめる
  { name: 'post-detail with location (guest)', path: () => `/posts/${fixture.locatedPostId}`, ready: AREA_SHAPE, offline: true },
  {
    name: 'post-detail with location (member)',
    path: () => `/posts/${fixture.locatedPostId}`,
    ready: AREA_SHAPE,
    member: true,
    author: true,
    offline: true,
  },
  {
    name: 'post-new with location (member)',
    path: '/posts/new',
    ready: 'main form .leaflet-container',
    member: true,
    author: true,
    offline: true,
    prepare: turnLocationOn,
  },
];

/** 作成の画面で位置をオンにし、公開精度の折りたたみを開く（いちばん広がった状態で測る） */
async function turnLocationOn(page: Page, locale: (typeof LOCALES)[number]): Promise<void> {
  const form = page.locator('main form');
  await form.getByRole('checkbox', { name: msg('screen.post-edit.location-on', locale) }).check();
  const summary = form.locator('summary', { hasText: msg('location.label', locale) });
  await summary.click();
  await expect(form.getByRole('radio', { name: msg('location.precision.municipality', locale), exact: true })).toBeVisible();
}

// 長い本文の投稿（未ログインにも見せる）と、別の会員の長い返信の連なり（投稿者にお知らせが届く）を作る。
// beforeAll はワーカーごとに動くので、投稿者は毎回新しい会員にする（1 時間の回数の上限に当たらないため）
test.beforeAll(async ({ browser }) => {
  const authorContext = await browser.newContext();
  const commenterContext = await browser.newContext();
  try {
    const author = await loginAs(authorContext, { subject: `e2e-overflow-${randomUUID()}`, name: LONGEST_DISPLAY_NAME });
    await loginAs(commenterContext, { name: 'M'.repeat(30) });
    const targetDate = await pickEmptyDateNextYear(authorContext);
    const postId = await createPostViaApi(authorContext, { targetDate, body: LONG_POST_BODY, guestVisible: true });
    let parentId: string | null = null;
    for (let depth = 1; depth <= REPLY_CHAIN_DEPTH; depth += 1) {
      parentId = await createCommentViaApi(
        depth % 2 === 1 ? commenterContext : authorContext,
        postId,
        `${depth} 段目の返信です。${LONG_URL} ${LONG_WORD}`,
        parentId,
      );
    }
    // 位置つきの投稿（080）。長い本文と、地名、出没、天気、星図の導線の出る「市区町村」で作る
    const locatedPostId = await createPostViaApi(authorContext, {
      targetDate: await pickEmptyDateNextYear(authorContext),
      body: LONG_POST_BODY,
      guestVisible: true,
      location: { ...E2E_GEO_POINTS.minamimaki, precision: 'municipality' },
    });
    fixture.authorSubject = author.subject;
    fixture.postId = postId;
    fixture.locatedPostId = locatedPostId;
  } finally {
    await authorContext.close();
    await commenterContext.close();
  }
});

for (const target of PAGES) {
  for (const locale of LOCALES) {
    for (const theme of THEMES) {
      test(`${target.name} / ${locale} / ${theme} は 360–1920px で横にはみ出さない (7.10)`, async ({
        page,
        context,
        baseURL,
      }, testInfo) => {
        if (target.member) {
          await loginAs(
            context,
            target.author ? { subject: fixture.authorSubject, name: LONGEST_DISPLAY_NAME } : { name: LONGEST_DISPLAY_NAME },
          );
        }
        if (target.offline) await blockExternalRequests(context);
        const path = typeof target.path === 'function' ? target.path() : target.path;
        await context.addCookies([
          { name: 'locale', value: locale, url: baseURL! },
          { name: 'theme', value: theme, url: baseURL! },
        ]);
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: HEIGHT });
          await page.goto(path);
          await expect(page.locator('html')).toHaveAttribute('lang', locale);
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          // 会員の画面として描かれていることを確かめる（ヘッダーに表示名がある。狭い幅ではメニューの中で隠れている）
          if (target.member) await expect(page.locator('header')).toContainText(LONGEST_DISPLAY_NAME);
          if (target.prepare !== undefined) await target.prepare(page, locale);
          if (target.ready !== undefined) await expect(page.locator(target.ready).first()).toBeAttached();
          // フォントの読み込みと、そのあとの描画が落ち着くのを待ってから測る（モック集の settle と同じ）
          await page.evaluate(async () => {
            await document.fonts.ready;
            await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          });

          const where = `${path} ${locale} ${theme} ${width}px`;
          const overflow = await page.evaluate(pageHorizontalOverflow);
          const issues = await page.evaluate(collectLayoutIssues);
          const markers = await page.evaluate(collectMissingKeyMarkers);
          expect.soft(overflow, `${where}: page scrolls horizontally by ${overflow}px`).toBe(0);
          expect
            .soft(issues, `${where}: text overflows\n${issues.map((i) => `  ${i.kind} ${i.selector} "${i.text}" (${i.detail})`).join('\n')}`)
            .toEqual([]);
          expect.soft(markers, `${where}: missing message keys`).toEqual([]);
          if (overflow > 0 || issues.length > 0 || markers.length > 0) {
            await testInfo.attach(`${target.name.replace(/\W+/g, '-')}-${locale}-${theme}-${width}.png`, {
              body: await page.screenshot({ fullPage: true }),
              contentType: 'image/png',
            });
          }
        }
      });
    }
  }
}
