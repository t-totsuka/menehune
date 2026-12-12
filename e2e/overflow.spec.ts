// はみ出しの E2E（5.4、7.10）。モック集の layout-overflow.spec.mjs と同じ作り。
// ページ × 言語 × テーマごとに 1 つのテスト（7 × 2 × 2 = 28）を作り、その中で 5 つの幅を
// それぞれ開き直して（その幅の端末で開いたのと同じに）確かめる。幅 × 言語 × テーマの 20 通りを
// 7 つのページで、合わせて 140 通り。幅ごとの失敗は soft assertion で集め、全部を報告する：
//   1. ページが横にスクロールしない
//   2. はみ出している文字の要素がない（e2e/helpers/layout-checks.ts）
//   3. 抜けたキーの目印（⟦key⟧）がない
// 言語とテーマは、利用者が選んだときと同じ Cookie で決める
import { expect, test } from '@playwright/test';
import { collectLayoutIssues, collectMissingKeyMarkers, pageHorizontalOverflow } from './helpers/layout-checks';

const WIDTHS = [360, 600, 960, 1280, 1920];
const LOCALES = ['ja', 'en'] as const;
const THEMES = ['light', 'dark'] as const;
const HEIGHT = 900;
const PAGES = [
  { name: 'top', path: '/' },
  { name: 'attribution', path: '/attribution' },
  { name: 'privacy', path: '/privacy' },
  { name: 'astro-events', path: '/astro-events' },
  { name: 'calendar', path: '/calendar' },
  { name: 'day-detail', path: '/calendar/2027-03-20' },
  { name: 'not-found', path: '/no-such-page' },
];

for (const target of PAGES) {
  for (const locale of LOCALES) {
    for (const theme of THEMES) {
      test(`${target.name} / ${locale} / ${theme} は 360–1920px で横にはみ出さない (7.10)`, async ({
        page,
        context,
        baseURL,
      }, testInfo) => {
        await context.addCookies([
          { name: 'locale', value: locale, url: baseURL! },
          { name: 'theme', value: theme, url: baseURL! },
        ]);
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: HEIGHT });
          await page.goto(target.path);
          await expect(page.locator('html')).toHaveAttribute('lang', locale);
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          // フォントの読み込みと、そのあとの描画が落ち着くのを待ってから測る（モック集の settle と同じ）
          await page.evaluate(async () => {
            await document.fonts.ready;
            await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          });

          const where = `${target.path} ${locale} ${theme} ${width}px`;
          const overflow = await page.evaluate(pageHorizontalOverflow);
          const issues = await page.evaluate(collectLayoutIssues);
          const markers = await page.evaluate(collectMissingKeyMarkers);
          expect.soft(overflow, `${where}: page scrolls horizontally by ${overflow}px`).toBe(0);
          expect
            .soft(issues, `${where}: text overflows\n${issues.map((i) => `  ${i.kind} ${i.selector} "${i.text}" (${i.detail})`).join('\n')}`)
            .toEqual([]);
          expect.soft(markers, `${where}: missing message keys`).toEqual([]);
          if (overflow > 0 || issues.length > 0 || markers.length > 0) {
            await testInfo.attach(`${target.name}-${locale}-${theme}-${width}.png`, {
              body: await page.screenshot({ fullPage: true }),
              contentType: 'image/png',
            });
          }
        }
      });
    }
  }
}
