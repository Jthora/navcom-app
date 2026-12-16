import { test, type Page } from '@playwright/test';
import { hermetic, RelayNet } from './journey-harness';
import { privateTeamNight } from './private-team';

/**
 * A private team's night, on three phones over relays on this machine [private-team.ts]: the join link
 * and the door, a check-in and a spot report, the restated sign-on after the holder's page reloads,
 * Raise, and the last check-in sealed to the liaison. `live-relays.spec.ts` walks the same flow over
 * the public relays, by hand.
 */

let net: RelayNet;
test.beforeEach(() => {
  net = new RelayNet();
});
test.afterEach(async () => {
  await net?.close();
});

async function go(page: Page, path: string) {
  await page.goto(path);
  await page.waitForSelector('html[data-hydrated="true"]', { timeout: 20_000 });
}

async function timed<T>(what: string, fn: () => Promise<T>): Promise<T> {
  const started = Date.now();
  const out = await fn();
  console.log(`${what}: ${((Date.now() - started) / 1000).toFixed(1)}s`);
  return out;
}

test('a private team: a member joins by link and is let in at the door, checks in, sends a spot report, is restated to a reloaded board, and is raised', async ({ browser }) => {
  test.setTimeout(420_000);
  const holder = await hermetic(browser, net, { timezoneId: 'Europe/London' });
  const member = await hermetic(browser, net, {
    timezoneId: 'Europe/London',
    permissions: ['geolocation'],
    // A made-up place in open water, rounded to about 500 m before it leaves the phone.
    geolocation: { latitude: 10.1234, longitude: -20.4321 }
  });
  const liaison = await hermetic(browser, net, { timezoneId: 'Europe/London' });
  await privateTeamNight(holder, member, liaison, { go, timed, wait: 30_000, tag: 'local' });
  // Where the phones would have gone: the watch's own relays, and nowhere else for the team's traffic.
  console.log('relays dialled: ' + net.hosts().join(', '));
  for (const h of [holder, member, liaison]) await h.context.close();
});
