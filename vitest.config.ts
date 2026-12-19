// テストのプロジェクト（design.md の「Testing Strategy」）:
// - unit:        *.test.ts(x)。コードの隣に置き、外部のサービスを使わない
// - unit-dom:    apps/web の *.test.tsx。部品を jsdom の中で描画する（後片付けは setup で行う）
// - integration: *.int.test.ts。Compose のサービス（DB）が要る
import { defineConfig } from 'vitest/config';

const ignored = ['**/node_modules/**', 'mockups/**', '**/.next/**'];
const domTests = 'apps/web/**/*.test.tsx';

export default defineConfig({
  test: {
    // カバレッジ（--coverage のときだけ）。CI が coverage/lcov.info を Codecov に送る
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'lcov'],
      include: ['apps/*/src/**/*.{ts,tsx}', 'packages/*/src/**/*.{ts,tsx}'],
      exclude: ['**/*.test.{ts,tsx}', '**/*.test-d.ts', '**/test/**', '**/test-support.ts'],
    },
    projects: [
      {
        test: {
          name: 'unit',
          include: ['**/*.test.ts', '**/*.test.tsx'],
          exclude: [...ignored, '**/*.int.test.ts', domTests],
        },
      },
      {
        test: {
          name: 'unit-dom',
          include: [domTests],
          exclude: ignored,
          environment: 'jsdom',
          setupFiles: ['apps/web/src/test/setup.ts'],
        },
      },
      {
        test: {
          name: 'integration',
          include: ['**/*.int.test.ts'],
          exclude: ignored,
          // ファイルごとに一時の DB を作ってマイグレーションするので、並列の数が多いと準備に 10 秒を超える
          hookTimeout: 60_000,
          testTimeout: 15_000,
        },
      },
    ],
  },
});
