// Dependency direction rules (design.md "Allowed Dependencies"), checked through the ESLint API so
// that a violating import fails `pnpm lint`.
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint({ cwd: import.meta.dirname });

/** Lints `code` as if it were the file at `filePath` and returns the rule ids that fired. */
async function ruleIds(code: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).map((m) => m.ruleId ?? 'fatal');
}

const VIOLATION = 'no-restricted-imports';

describe('dependency direction', () => {
  it.each([
    ['packages/shared/src/x.ts', "import type { AppType } from '@menehune/api/app';"],
    ['packages/shared/src/x.ts', "import { t } from '@menehune/i18n';"],
    ['packages/i18n/src/x.ts', "import { createDb } from '@menehune/db';"],
    ['packages/design-tokens/scripts/x.ts', "import { x } from '@menehune/web';"],
    ['packages/db/src/x.ts', "import { x } from '@menehune/i18n';"],
    ['packages/db/src/x.ts', "import { x } from '../../../apps/api/src/app';"],
    ['apps/api/src/x.ts', "import { x } from '@menehune/web';"],
    ['apps/api/src/x.ts', "import { x } from '../../web/src/env';"],
    ['apps/api/src/x.ts', "import { x } from '@menehune/design-tokens';"],
    // A package that no rule names yet (e.g. packages/astro-core from a later spec) is still guarded.
    ['packages/new-pkg/src/x.ts', "import type { AppType } from '@menehune/api/app';"],
    ['packages/new-pkg/src/x.ts', "import { x } from '../../../apps/api/src/app';"],
    // astro-core depends on astronomy-engine only: no workspace package, no apps/* (030 design.md "Allowed Dependencies").
    ['packages/astro-core/src/x.ts', "import type { ErrorCode } from '@menehune/shared';"],
    ['packages/astro-core/src/x.ts', "import { x } from '@menehune/i18n';"],
    ['packages/astro-core/scripts/x.ts', "import { x } from '@menehune/shared';"],
    ['packages/astro-core/src/x.ts', "import type { AppType } from '@menehune/api/app';"],
    ['packages/astro-core/src/x.ts', "import { x } from '../../../apps/web/src/env';"],
    // Its src/ runs the same on the server and in the browser (5.3): no Node built-in modules.
    ['packages/astro-core/src/x.ts', "import { readFileSync } from 'node:fs';"],
    ['packages/astro-core/src/x.ts', "import { readFileSync } from 'fs';"],
    ['packages/astro-core/src/x.ts', "import { join } from 'path';"],
    ['packages/astro-core/src/x.ts', "export { x } from 'node:path';"],
    // The web app reads the contract subpath only; the computing entry stays on the API.
    ['apps/web/src/x.ts', "import { findEvents } from '@menehune/astro-core';"],
    ['apps/web/src/x.ts', "import type { AstroResult } from '@menehune/astro-core';"],
    ['apps/web/src/x.ts', "import { attempt } from '../../../packages/astro-core/src/result';"],
    ['apps/web/src/x.ts', "import { attempt } from '@menehune/astro-core/src/result';"],
    // almanac-core depends on astro-core only: no other workspace package, no apps/* (040 design.md "Allowed Dependencies").
    ['packages/almanac-core/src/x.ts', "import type { ErrorCode } from '@menehune/shared';"],
    ['packages/almanac-core/src/x.ts', "import { x } from '@menehune/i18n';"],
    ['packages/almanac-core/scripts/x.ts', "import { x } from '@menehune/db';"],
    ['packages/almanac-core/src/x.ts', "import type { AppType } from '@menehune/api/app';"],
    ['packages/almanac-core/src/x.ts', "import { x } from '../../../apps/web/src/env';"],
    // Its src/ runs the same on the server and in the browser: no Node built-in modules.
    ['packages/almanac-core/src/x.ts', "import { readFileSync } from 'node:fs';"],
    ['packages/almanac-core/src/x.ts', "import { join } from 'path';"],
    // The web app reads the almanac contract subpath only; the almanac comes from the API.
    ['apps/web/src/x.ts', "import { findAlmanacDays } from '@menehune/almanac-core';"],
    ['apps/web/src/x.ts', "import type { AlmanacDay } from '@menehune/almanac-core';"],
    ['apps/web/src/x.ts', "import { x } from '@menehune/almanac-core/src/lunar';"],
    ['apps/web/src/x.ts', "import { x } from '../../../packages/almanac-core/src/lunar';"],
  ])('rejects %s importing: %s', async (filePath, code) => {
    expect(await ruleIds(`${code}\nexport {};\n`, filePath)).toContain(VIOLATION);
  });

  it.each([
    ['packages/i18n/src/x.ts', "import type { ErrorCode } from '@menehune/shared';"],
    ['packages/db/src/x.ts', "import type { ErrorCode } from '@menehune/shared';"],
    ['apps/api/src/x.ts', "import type { MessageKey } from '@menehune/i18n';"],
    ['apps/api/src/x.ts', "import { createDb } from '@menehune/db';"],
    ['apps/web/src/x.ts', "import type { AppType } from '@menehune/api/app';"],
    // An external package with "web" in its path is not mistaken for apps/web.
    ['apps/api/src/x.ts', "import { x } from 'some-lib/web/client';"],
    ['packages/astro-core/src/x.ts', "import { Body } from 'astronomy-engine';"],
    ['packages/astro-core/src/x.ts', "import { attempt } from './result';"],
    // scripts/ (manual fixture import) is not shipped and may use Node.
    ['packages/astro-core/scripts/x.ts', "import { readFileSync } from 'node:fs';"],
    // Its tests run only under Vitest on Node and may read files (e.g. contract.test.ts).
    ['packages/astro-core/src/x.test.ts', "import { readFileSync } from 'node:fs';"],
    ['apps/web/src/x.ts', "import { TOKYO_OBSERVER } from '@menehune/astro-core/contract';"],
    ['apps/web/src/x.ts', "import type { AstroEvent } from '@menehune/astro-core/contract';"],
    ['apps/api/src/x.ts', "import { findEvents } from '@menehune/astro-core';"],
    ['apps/api/src/x.ts', "import type { AstroEvent } from '@menehune/astro-core/contract';"],
    ['packages/almanac-core/src/x.ts', "import { findSunLongitudeTimes } from '@menehune/astro-core';"],
    ['packages/almanac-core/src/x.ts', "import type { AstroEvent } from '@menehune/astro-core/contract';"],
    ['packages/almanac-core/src/x.ts', "import { ROKUYO_IDS } from './contract';"],
    ['packages/almanac-core/scripts/x.ts', "import { readFileSync } from 'node:fs';"],
    ['packages/almanac-core/src/x.test.ts', "import { readFileSync } from 'node:fs';"],
    ['apps/web/src/x.ts', "import { ROKUYO_IDS } from '@menehune/almanac-core/contract';"],
    ['apps/web/src/x.ts', "import type { AlmanacDay } from '@menehune/almanac-core/contract';"],
    ['apps/api/src/x.ts', "import { findAlmanacDays } from '@menehune/almanac-core';"],
  ])('allows %s importing: %s', async (filePath, code) => {
    expect(await ruleIds(`${code}\nexport {};\n`, filePath)).not.toContain(VIOLATION);
  });

  it('only allows a type-only import of the API from the web app', async () => {
    const ids = await ruleIds("import { createApp } from '@menehune/api/app';\nexport {};\n", 'apps/web/src/x.ts');
    expect(ids).toContain('@typescript-eslint/no-restricted-imports');
  });

  it.each(['astro-core', 'almanac-core'].flatMap((pkg) => ['process.env.TZ', "Buffer.from('x')", 'global.x'].map((expr) => [pkg, expr])))(
    'rejects the Node global in %s src/: %s',
    async (pkg, expr) => {
      const ids = await ruleIds(`export const x = ${expr};\n`, `packages/${pkg}/src/x.ts`);
      expect(ids).toContain('no-restricted-globals');
    },
  );

  it.each(['astro-core', 'almanac-core'])('allows Node globals in %s scripts/', async (pkg) => {
    const ids = await ruleIds('export const x = process.argv;\n', `packages/${pkg}/scripts/x.ts`);
    expect(ids).not.toContain('no-restricted-globals');
  });

  it('does not lint the mockups', async () => {
    expect(await eslint.isPathIgnored('mockups/assets/js/i18n.js')).toBe(true);
  });
});
