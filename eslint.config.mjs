// ESLint flat config for the workspace. mockups/ keeps its own checks and is not linted here.
//
// Dependency direction (design.md "Allowed Dependencies"; violations are errors):
//   packages/shared                  -> nothing
//   packages/i18n, design-tokens, db -> packages/shared only
//   packages/astro-core              -> astronomy-engine only (no workspace package); its src/ uses no Node
//                                       built-in modules or globals, so it runs the same on the server and
//                                       in the browser (030 requirement 5.3; scripts/ and tests may use Node)
//   apps/api                         -> shared, db, i18n (types only), astro-core
//   apps/web                         -> shared, i18n, design-tokens, astro-core/contract only (not the
//                                       computing entry), api (`import type` of the app only)
//   packages/* never import apps/*; apps/api never imports apps/web.
import { builtinModules } from 'node:module';
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

const APPS_BY_PATH = { group: ['**/apps/**', '@menehune/api', '@menehune/api/*', '@menehune/web', '@menehune/web/*'], message: 'packages/* must not depend on apps/*.' };
const onlyShared = { group: ['@menehune/*', '!@menehune/shared'], message: 'This package may depend on @menehune/shared only.' };
const NO_WORKSPACE_FOR_ASTRO = { group: ['@menehune/*'], message: '@menehune/astro-core depends on astronomy-engine only, not on other workspace packages.' };
// Node built-ins by exact name ('fs', 'fs/promises', ...) plus every 'node:' specifier.
const NODE_BUILTIN_PATHS = builtinModules.filter((name) => !name.startsWith('node:')).map((name) => ({ name, message: 'astro-core src/ must run in the browser too: no Node built-in modules.' }));
const NODE_SCHEME = { group: ['node:*'], message: 'astro-core src/ must run in the browser too: no Node built-in modules.' };
const NODE_GLOBALS = ['process', 'Buffer', 'global', '__dirname', '__filename', 'require', 'module', 'setImmediate', 'clearImmediate'].map((name) => ({ name, message: 'astro-core src/ must run in the browser too: no Node globals.' }));
// The bare entry is listed under `paths`: a gitignore-style group that excluded '@menehune/astro-core'
// would also exclude everything under it, so '!@menehune/astro-core/contract' could not re-include the subpath.
const WEB_ASTRO_MESSAGE = 'apps/web may import @menehune/astro-core/contract only; get computed results from the API.';
const ASTRO_CORE_SRC = 'packages/astro-core/src/**';
// Tests run only in Node (Vitest) and are not shipped, so they may read files with node:fs.
const ASTRO_CORE_TESTS = 'packages/astro-core/src/**/*.test.ts';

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
    files: ['packages/astro-core/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [APPS_BY_PATH, NO_WORKSPACE_FOR_ASTRO] }],
    },
  },
  {
    files: [ASTRO_CORE_SRC],
    ignores: [ASTRO_CORE_TESTS],
    rules: {
      'no-restricted-imports': ['error', { paths: NODE_BUILTIN_PATHS, patterns: [APPS_BY_PATH, NO_WORKSPACE_FOR_ASTRO, NODE_SCHEME] }],
      'no-restricted-globals': ['error', ...NODE_GLOBALS],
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
      'no-restricted-imports': ['error', { paths: [{ name: '@menehune/astro-core', message: WEB_ASTRO_MESSAGE }], patterns: [{ group: ['@menehune/db', '@menehune/db/*', '**/apps/api/**', '**/api/src/**'], message: 'apps/web must not depend on the DB or on API sources; use the typed client.' }, { group: ['@menehune/astro-core/*', '!@menehune/astro-core/contract', '**/packages/astro-core/**', '**/astro-core/src/**'], message: WEB_ASTRO_MESSAGE }] }],
      '@typescript-eslint/no-restricted-imports': ['error', { patterns: [{ group: ['@menehune/api', '@menehune/api/*'], message: 'apps/web may only `import type` the API app (AppType).', allowTypeImports: true }] }],
    },
  },
);
