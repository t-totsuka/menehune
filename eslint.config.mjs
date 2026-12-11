// ESLint flat config for the workspace. mockups/ keeps its own checks and is not linted here.
//
// Dependency direction (design.md "Allowed Dependencies"; violations are errors):
//   packages/shared                  -> nothing
//   packages/i18n, design-tokens, db -> packages/shared only
//   apps/api                         -> shared, db, i18n (types only)
//   apps/web                         -> shared, i18n, design-tokens, api (`import type` of the app only)
//   packages/* never import apps/*; apps/api never imports apps/web.
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

const APPS_BY_PATH = { group: ['**/apps/**', '@menehune/api', '@menehune/api/*', '@menehune/web', '@menehune/web/*'], message: 'packages/* must not depend on apps/*.' };
const onlyShared = { group: ['@menehune/*', '!@menehune/shared'], message: 'This package may depend on @menehune/shared only.' };

export default defineConfig(
  {
    ignores: ['mockups/**', '**/node_modules/**', '**/.next/**', '**/dist/**', '**/coverage/**', '**/test-results/**', '**/playwright-report/**'],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    // Every package, including ones later specs add (packages/astro-core, ...). The per-package
    // blocks below replace this rule's options, so each of them repeats APPS_BY_PATH.
    files: ['packages/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [APPS_BY_PATH] }],
    },
  },
  {
    files: ['packages/shared/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [APPS_BY_PATH, { group: ['@menehune/*'], message: '@menehune/shared must not depend on other workspace packages.' }] }],
    },
  },
  {
    files: ['packages/i18n/**', 'packages/design-tokens/**', 'packages/db/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [APPS_BY_PATH, onlyShared] }],
    },
  },
  {
    files: ['apps/api/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ group: ['**/apps/web/**', '../../web/**', '../web/**', '@menehune/web', '@menehune/web/*'], message: 'apps/api must not depend on apps/web.' }, { group: ['@menehune/design-tokens', '@menehune/design-tokens/*'], message: 'apps/api must not depend on design tokens (UI only).' }] }],
      '@typescript-eslint/no-restricted-imports': ['error', { paths: [{ name: '@menehune/i18n', message: 'apps/api may import types only from @menehune/i18n.', allowTypeImports: true }] }],
    },
  },
  {
    files: ['apps/web/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ group: ['@menehune/db', '@menehune/db/*', '**/apps/api/**', '**/api/src/**'], message: 'apps/web must not depend on the DB or on API sources; use the typed client.' }] }],
      '@typescript-eslint/no-restricted-imports': ['error', { patterns: [{ group: ['@menehune/api', '@menehune/api/*'], message: 'apps/web may only `import type` the API app (AppType).', allowTypeImports: true }] }],
    },
  },
);
