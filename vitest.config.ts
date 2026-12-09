// Two test projects (design.md "Testing Strategy"):
// - unit:        *.test.ts next to the code, no external services
// - integration: *.int.test.ts, needs the Compose services (DB)
import { defineConfig } from 'vitest/config';

const ignored = ['**/node_modules/**', 'mockups/**', '**/.next/**'];

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['**/*.test.ts', '**/*.test.tsx'],
          exclude: [...ignored, '**/*.int.test.ts'],
        },
      },
      {
        test: {
          name: 'integration',
          include: ['**/*.int.test.ts'],
          exclude: ignored,
        },
      },
    ],
  },
});
