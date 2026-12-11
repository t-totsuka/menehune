// E2E の枠の最小の確認（5.1）：Compose の中のブラウザから Web のトップページが開き、
// 共通レイアウトの中にトップの見出しが出る。Next の開発サーバは、ほかのホスト（web）からの
// 開発用の資源（/_next/*）を既定で拒むので、それが読み込めて JavaScript が動くことも確かめる
import { expect, test } from '@playwright/test';
import {
  collectLayoutIssues,
  collectMissingKeyMarkers,
  pageHorizontalOverflow,
} from './helpers/layout-checks';

test('トップページが開く', async ({ page }) => {
  const failures: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') failures.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => failures.push(`pageerror: ${err.message}`));
  page.on('requestfailed', (req) => failures.push(`requestfailed: ${req.url()}`));
  page.on('response', (res) => {
    if (res.status() >= 400) failures.push(`${res.status()}: ${res.url()}`);
  });

  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('banner')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('トップ');
  await page.waitForLoadState('networkidle');
  expect(failures).toEqual([]);
});

// はみ出しの検査の補助が、ブラウザの中で動くことを確かめる（幅ごとの確認は 5.4）
test('はみ出しの検査の補助が動く', async ({ page }) => {
  await page.goto('/');
  expect(await page.evaluate(pageHorizontalOverflow)).toBe(0);
  expect(await page.evaluate(collectLayoutIssues)).toEqual([]);
  expect(await page.evaluate(collectMissingKeyMarkers)).toEqual([]);
  // わざと画面の外にはみ出す文字を足すと、検査がそれを見つける
  await page.evaluate(() => {
    const p = document.createElement('p');
    p.id = 'overflow-probe';
    p.style.cssText = 'position: absolute; left: 0; width: max-content; white-space: nowrap;';
    p.textContent = 'x'.repeat(800);
    document.body.append(p);
  });
  expect(await page.evaluate(pageHorizontalOverflow)).toBeGreaterThan(0);
  const issues = await page.evaluate(collectLayoutIssues);
  expect(issues.map((i) => [i.id, i.kind])).toContainEqual(['overflow-probe', 'outside-viewport']);
});
