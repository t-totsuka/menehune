// ESLint flat config for the workspace. mockups/ keeps its own checks and is not linted here.
//
// Dependency direction (design.md "Allowed Dependencies"; violations are errors):
//   packages/shared                  -> nothing
//   packages/i18n, design-tokens, db -> packages/shared only
//   packages/astro-core              -> astronomy-engine only (no workspace package); its src/ uses no Node
//                                       built-in modules or globals, so it runs the same on the server and
//                                       in the browser (030 requirement 5.3; scripts/ and tests may use Node)
//   packages/almanac-core            -> astro-core only (no other workspace package); its src/ uses no Node
//                                       built-in modules or globals, like astro-core (040 design.md)
//   packages/star-catalog            -> nothing (no workspace package); its src/ uses no Node built-in
//                                       modules or globals, because the web app bundles it (050 design.md;
//                                       scripts/ and tests may use Node)
//   apps/api                         -> shared, db, i18n (runtime too: negotiateLocale, isLocale,
//                                       loadMessages; 060 design.md), astro-core, almanac-core; never leaflet
//                                       (the map runs in the browser only; 080 design.md)
//   apps/web                         -> shared, i18n, design-tokens, star-catalog, astro-core/contract and
//                                       almanac-core/contract only (not the computing entries; the almanac
//                                       and the sky come from the API), api (`import type` of the app only);
//                                       never geo-tz (time zones come from the API; 080 design.md)
//   packages/* never import apps/*; apps/api never imports apps/web.
import { builtinModules } from 'node:module';
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

const APPS_BY_PATH = { group: ['**/apps/**', '@menehune/api', '@menehune/api/*', '@menehune/web', '@menehune/web/*'], message: 'packages/* must not depend on apps/*.' };
const onlyShared = { group: ['@menehune/*', '!@menehune/shared'], message: 'This package may depend on @menehune/shared only.' };
const NO_WORKSPACE_FOR_ASTRO = { group: ['@menehune/*'], message: '@menehune/astro-core depends on astronomy-engine only, not on other workspace packages.' };
const ONLY_ASTRO_FOR_ALMANAC = {
  group: ['@menehune/*', '!@menehune/astro-core', '!@menehune/astro-core/contract'],
  message: '@menehune/almanac-core depends on @menehune/astro-core only, not on other workspace packages.',
};
const NO_WORKSPACE_FOR_CATALOG = { group: ['@menehune/*'], message: '@menehune/star-catalog depends on no workspace package.' };
// Node built-ins by exact name ('fs', 'fs/promises', ...) plus every 'node:' specifier.
const NODE_BUILTIN_NAMES = builtinModules.filter((name) => !name.startsWith('node:'));
const NODE_GLOBAL_NAMES = ['process', 'Buffer', 'global', '__dirname', '__filename', 'require', 'module', 'setImmediate', 'clearImmediate'];
/** Rules that keep a package's src/ free of Node, so it runs the same on the server and in the browser. */
function browserSafeSrc(pkg, workspacePattern) {
  const message = `${pkg} src/ must run in the browser too: no Node built-in modules.`;
  return {
    'no-restricted-imports': [
      'error',
      { paths: NODE_BUILTIN_NAMES.map((name) => ({ name, message })), patterns: [APPS_BY_PATH, workspacePattern, { group: ['node:*'], message }] },
    ],
    'no-restricted-globals': ['error', ...NODE_GLOBAL_NAMES.map((name) => ({ name, message: `${pkg} src/ must run in the browser too: no Node globals.` }))],
  };
}
// The bare entry is listed under `paths`: a gitignore-style group that excluded '@menehune/astro-core'
// would also exclude everything under it, so '!@menehune/astro-core/contract' could not re-include the subpath.
const WEB_ASTRO_MESSAGE = 'apps/web may import @menehune/astro-core/contract only; get computed results from the API.';
const WEB_ALMANAC_MESSAGE = 'apps/web may import @menehune/almanac-core/contract only; get the almanac from the API.';
// Tests run only in Node (Vitest) and are not shipped, so they may read files with node:fs.
const SRC_TESTS = '**/*.test.ts';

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
    files: ['packages/astro-core/src/**'],
    ignores: [SRC_TESTS],
    rules: browserSafeSrc('astro-core', NO_WORKSPACE_FOR_ASTRO),
  },
  {
    files: ['packages/almanac-core/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [APPS_BY_PATH, ONLY_ASTRO_FOR_ALMANAC] }],
    },
  },
  {
    files: ['packages/almanac-core/src/**'],
    ignores: [SRC_TESTS],
    rules: browserSafeSrc('almanac-core', ONLY_ASTRO_FOR_ALMANAC),
  },
  {
    files: ['packages/star-catalog/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [APPS_BY_PATH, NO_WORKSPACE_FOR_CATALOG] }],
    },
  },
  {
    files: ['packages/star-catalog/src/**'],
    ignores: [SRC_TESTS],
    rules: browserSafeSrc('star-catalog', NO_WORKSPACE_FOR_CATALOG),
  },
  {
    files: ['apps/api/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ group: ['**/apps/web/**', '../../web/**', '../web/**', '@menehune/web', '@menehune/web/*'], message: 'apps/api must not depend on apps/web.' }, { group: ['@menehune/design-tokens', '@menehune/design-tokens/*'], message: 'apps/api must not depend on design tokens (UI only).' }, { group: ['leaflet', 'leaflet/*'], message: 'apps/api must not depend on leaflet (the map runs in the browser only).' }] }],
    },
  },
  {
    files: ['apps/web/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: '@menehune/astro-core', message: WEB_ASTRO_MESSAGE },
            { name: '@menehune/almanac-core', message: WEB_ALMANAC_MESSAGE },
          ],
          patterns: [
            { group: ['@menehune/db', '@menehune/db/*', '**/apps/api/**', '**/api/src/**'], message: 'apps/web must not depend on the DB or on API sources; use the typed client.' },
            { group: ['@menehune/astro-core/*', '!@menehune/astro-core/contract', '**/packages/astro-core/**', '**/astro-core/src/**'], message: WEB_ASTRO_MESSAGE },
            { group: ['@menehune/almanac-core/*', '!@menehune/almanac-core/contract', '**/packages/almanac-core/**', '**/almanac-core/src/**'], message: WEB_ALMANAC_MESSAGE },
            { group: ['geo-tz', 'geo-tz/*'], message: 'apps/web must not depend on geo-tz; get the time zone from the API.' },
          ],
        },
      ],
      '@typescript-eslint/no-restricted-imports': ['error', { patterns: [{ group: ['@menehune/api', '@menehune/api/*'], message: 'apps/web may only `import type` the API app (AppType).', allowTypeImports: true }] }],
    },
  },
);
