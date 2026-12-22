import { defineConfig } from '@playwright/test';
import { playwrightServer } from '../scripts/serve-build.mjs';

/**
 * The map program's instruments (docs/design/maps/harness.md), apart from the browser suite.
 *
 * Not picked up by `npx playwright test`, `npm run test:browser` or the deploy gate: those read
 * `web/playwright.config.ts`, whose `testDir` is `e2e/`, and this directory is outside it. A
 * measurement is not a test, and a deploy must never wait on, or fail because of, one.
 *
 *   cd web && PROGRAM_CARDS=convert PROGRAM_SCENARIOS=watch-distress \
 *     npx playwright test -c program/playwright.program.config.ts
 *
 * **One browser, one worker, serially.** The machine that runs this is shared and has 8 GB. Each
 * test opens one context and closes it; the browser closes when the run ends.
 *
 * Served by `scripts/serve-build.mjs` over `web/build`, on `PROGRAM_PORT` (4791 by default): reused
 * when it is already this checkout's server, started otherwise and stopped with the run.
 */
const port = process.env['PROGRAM_PORT'] ?? '4791';
const served = playwrightServer({ ...process.env, NAVCOM_E2E_PORT: port });

export default defineConfig({
  testDir: '.',
  testMatch: /m\.spec\.ts$/,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  reporter: [['list']],
  use: {
    baseURL: served.baseURL,
    browserName: 'chromium',
    headless: true,
    trace: 'off'
  },
  webServer: served.webServer
});
