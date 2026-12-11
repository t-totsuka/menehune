// Playwright の設定（design.md の「Testing Strategy」の E2E、2.3）。Compose のプロファイル e2e の
// サービスの中で動かす（docker compose --profile e2e run --rm e2e、またはルートの pnpm test:e2e）。
// 開く先は環境変数 E2E_BASE_URL（Compose の中では http://web:3000）。ブラウザは Playwright の
// イメージに入っているものを使うので、@playwright/test の版はイメージの版とそろえる
import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env['E2E_BASE_URL'];
if (!baseURL) {
  throw new Error('E2E_BASE_URL is required (e.g. http://web:3000 inside Compose)');
}

export default defineConfig({
  testDir: './e2e',
  testMatch: '*.spec.ts',
  outputDir: './test-results',
  forbidOnly: !!process.env['CI'],
  retries: 0,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL,
    // 既定の表示の言語は日本語（Accept-Language）。英語を確かめるテストは、テストの中で locale を変える
    locale: 'ja-JP',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
