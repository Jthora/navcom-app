import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { devices } from '@playwright/test';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { open, seedDevice } from './device';
import { hermetic, RelayNet } from './journey-harness';

/**
 * Two holders, one night, real sockets (the field bench, 2026-12).
 *
 * Two holders keep one watch while two members are out, one of them past their time. The watch changes
 * hands with her overdue, the new holder's page reloads, a holder's laptop sleeps past the watch's five
 * minutes and wakes, and both holders are gone for five minutes and come back. After each, on every
 * board that holds the watch: **the overdue member is still overdue**, the one who checked in is not,
 * and every position shows its true age, to the minute [invariant 7].
 *
 * Each board learns who is out the only way a board can: each phone saying it is on when the watch
 * changes hands, marked restated, with the last check-in its person pressed [watch-state.spec.md,
 * Handover]. So the night starts already late. The members' phones start out, as they would be:
 * Raven signed on 70 minutes ago with a 30-minute check-in and none since, so she is past her time
 * and its grace; Wren signed on 40 minutes ago and checked in 5 minutes ago. Nothing else is seeded:
 * every board, every restate and every relay is real, and the times are real, so the spec runs in
 * about twenty minutes rather than a night.
 *
 * Over relays on this machine, one per address [journey-harness.ts]. `TWO_HOLDERS_LIVE=1` runs it
 * once over `relay.damus.io` and `nos.lol` instead, with throwaway keys, sealed and ephemeral traffic,
 * and the watch stood down at the end: by hand, never in a run.
 */

const LIVE = !!process.env['TWO_HOLDERS_LIVE'];
const RELAYS = ['wss://relay.damus.io', 'wss://nos.lol'];
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const nowS = () => Math.floor(Date.now() / 1000);
/** A made-up place in open water for each member, rounded to about 500 m before it leaves the phone. */
const AT = { Wren: { latitude: 10.1234, longitude: -20.4321 }, Raven: { latitude: 10.2234, longitude: -20.3321 } };

let net: RelayNet | null = null;
test.beforeEach(() => {
  net = LIVE ? null : new RelayNet();
});
test.afterEach(async () => {
  await net?.close();
});

interface Device {
  context: BrowserContext;
  page: Page;
}

async function device(browser: Browser, over: Parameters<Browser['newContext']>[0] = {}): Promise<Device> {
  if (!net) {
    const context = await browser.newContext({ ...devices['Pixel 5'], timezoneId: 'Europe/London', ...over });
    // Only the public relays named answer (both, unless LIVE_ONLY narrows them, as for a relay that is
    // refusing this machine); any other the app dials is refused, as an unreachable one is.
    const only = (process.env['LIVE_ONLY'] ?? 'relay.damus.io,nos.lol').split(',');
    await context.routeWebSocket(/.*/, (route) => {
      if (!only.includes(new URL(route.url()).host)) return void route.close().catch(() => {});
      route.connectToServer();
    });
    return { context, page: await context.newPage() };
  }
  const h = await hermetic(browser, net, { timezoneId: 'Europe/London', ...over });
  return { context: h.context, page: h.page };
}

function watchFor() {
  const watch = generateSecretKey();
  const keys = [generateSecretKey(), generateSecretKey()];
  return {
    secret: hex(watch),
    holderSecrets: keys.map(hex),
    config: { pubkey: getPublicKey(watch), relays: LIVE ? RELAYS : RELAYS.slice(0, 1), holders: keys.map((k) => getPublicKey(k)) }
  };
}
type Watch = ReturnType<typeof watchFor>;

async function holderOn(page: Page, watch: Watch, i: number, callsign: string): Promise<void> {
  await seedDevice(page, { callsign, secret: watch.holderSecrets[i], watchSecret: watch.secret, watchtower: watch.config, __liveSocket: true });
  await open(page, '/terminal/watch/');
}

async function hold(page: Page, name: RegExp): Promise<void> {
  const button = page.getByRole('button', { name });
  await button.scrollIntoViewIfNeeded();
  const box = (await button.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1500);
  await page.mouse.up();
}

/** Takes the watch, standing a reloaded page's leftover claim down first. */
async function take(page: Page): Promise<void> {
  await page.locator('[data-orphaned]').waitFor({ timeout: 15_000 }).catch(() => {});
  if (await page.locator('[data-orphaned] button').isVisible().catch(() => false)) {
    const b = page.locator('[data-orphaned] button');
    const box = (await b.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(1500);
    await page.mouse.up();
  }
  await hold(page, /hold to take the watch/i);
  await expect(page.getByRole('button', { name: /^hold to stand down$/i })).toBeVisible({ timeout: 20_000 });
}

async function standDown(page: Page): Promise<void> {
  await hold(page, /^hold to stand down$/i);
  await expect(page.getByRole('button', { name: /hold to take the watch/i })).toBeVisible({ timeout: 20_000 });
}

/** A member's phone, out since `signedOnAgo` minutes, last checked in `checkedInAgo` minutes ago (or never). */
async function memberOut(browser: Browser, watch: Watch, callsign: 'Wren' | 'Raven', signedOnAgo: number, checkedInAgo: number | null) {
  const d = await device(browser, { permissions: ['geolocation'], geolocation: AT[callsign] });
  const at = nowS() - signedOnAgo * 60;
  await seedDevice(d.page, {
    callsign,
    secret: hex(generateSecretKey()),
    watchtower: watch.config,
    accruing: { position_precision: 'coarse' },
    wipeable: {
      signon: { at, area: 'Gull Point', expectedUntil: at + 6 * 3600, toldAtSignOn: 'On station', routineInterval: 1800 },
      ...(checkedInAgo !== null ? { last_check_in: nowS() - checkedInAgo * 60 } : {})
    },
    __liveSocket: true
  });
  await open(d.page, '/terminal/');
  // Its one fix, taken as the page came up: every board must show it at this age and no younger.
  return { ...d, callsign, fixAt: nowS() };
}
type Member = Awaited<ReturnType<typeof memberOut>>;

/** What a board says about one member: their row's status, and the age its pin gives their position, in seconds. */
async function rowOf(board: Page, m: Member): Promise<{ status: string | null; note: string; ageSeconds: number | null; pin: string }> {
  const row = board.locator('.nc-floor-row', { hasText: m.callsign });
  const status = await row.getAttribute('data-status');
  const note = (await row.locator('.nc-floor-when').innerText()).trim();
  const pin = (await row.locator('[data-floor-pin]').innerText().catch(() => '')).trim();
  const age = /· (\d+)(s| min| h) ago$/.exec(pin);
  const ageSeconds = age ? Number(age[1]) * (age[2] === 's' ? 1 : age[2] === ' min' ? 60 : 3600) : null;
  return { status, note, ageSeconds, pin };
}

/** Every holding board: Raven past her time, Wren not, and both positions at their true age. */
async function truthOn(boards: Page[], wren: Member, raven: Member, when: string): Promise<void> {
  for (const board of boards) {
    for (const m of [wren, raven]) {
      await expect(board.locator('.nc-floor-row', { hasText: m.callsign }), `${when}: ${m.callsign} is not on a holder's board`).toBeVisible({ timeout: 45_000 });
    }
    // Soft, so one run says every way a board is wrong, rather than the first.
    await expect.soft(board.locator('.nc-floor-row', { hasText: 'Raven' }), `${when}: Raven, past her time, reads as not`).toHaveAttribute('data-status', 'overdue');
    await expect.soft(board.locator('.nc-floor-row', { hasText: 'Wren' })).toHaveAttribute('data-status', 'active');
    for (const m of [wren, raven]) {
      // The pin comes with the restate's position, which may be a moment behind the row itself.
      await expect(board.locator('.nc-floor-row', { hasText: m.callsign }).locator('[data-floor-pin]')).toBeVisible({ timeout: 30_000 });
      const r = await rowOf(board, m);
      const truth = nowS() - m.fixAt;
      console.log(`[${when}] ${m.callsign}: ${r.status} · ${r.note} · ${r.pin} (true age ${truth}s)`);
      expect.soft(r.ageSeconds, `${when}: ${m.callsign}'s position shows "${r.pin}", and is ${truth}s old`).not.toBeNull();
      // To the minute: the pin's own rounding, and the seconds between taking the fix and reading the page.
      const slack = (r.ageSeconds ?? 0) < 120 ? 20 : 60;
      expect.soft(Math.abs((r.ageSeconds ?? -1e6) - truth), `${when}: ${m.callsign}'s position shows "${r.pin}", and is ${truth}s old`).toBeLessThanOrEqual(slack);
    }
  }
}

test('two holders keep one watch through a handover, a reload, a laptop asleep and both gone, and an overdue member stays overdue on every board', async ({ browser }) => {
  test.setTimeout(40 * 60_000);
  const watch = watchFor();
  const L = await device(browser);
  const R = await device(browser);
  await holderOn(L.page, watch, 0, 'Lighthouse');
  await holderOn(R.page, watch, 1, 'Relief');

  // Relief holds first, so each phone has a holding to see change; then Lighthouse takes it too.
  await take(R.page);
  const raven = await memberOut(browser, watch, 'Raven', 70, null);
  const wren = await memberOut(browser, watch, 'Wren', 40, 5);
  await expect(raven.page.locator('[data-capability]')).toContainText(/on station/i, { timeout: 45_000 });
  await expect(wren.page.locator('[data-capability]')).toContainText(/on station/i, { timeout: 45_000 });
  await take(L.page);
  await truthOn([L.page, R.page], wren, raven, 'both holding');
  await standDown(R.page);
  await truthOn([L.page], wren, raven, 'Lighthouse alone');

  // 1. Handed over to Relief while Raven is past her time.
  await take(R.page);
  await standDown(L.page);
  await truthOn([R.page], wren, raven, 'handed over to Relief');

  // Wren checks in, by her own tap: it reaches the board, and she is due thirty minutes from it.
  await wren.page.getByRole('button', { name: /^check in$/i }).click();
  await expect(wren.page.locator('[data-check-in-sent]')).toBeVisible({ timeout: 30_000 });
  await expect(R.page.locator('.nc-floor-row', { hasText: 'Wren' }).locator('.nc-floor-when')).toHaveText(/check-in in (29|30) min/, { timeout: 45_000 });

  // 2. Relief's page reloads.
  await R.page.reload();
  await R.page.waitForSelector('html[data-hydrated="true"]');
  await take(R.page);
  await truthOn([R.page], wren, raven, 'Relief reloaded');
  await expect(R.page.locator('.nc-floor-row', { hasText: 'Wren' }).locator('.nc-floor-when')).toHaveText(/check-in in (2\d|30) min/);

  // 3. Relief's laptop sleeps past the watch's five minutes, and wakes.
  // Frozen, as a lid closed on it: nothing on the page runs, and it wakes holding what it held.
  const cdp = await R.context.newCDPSession(R.page);
  await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
  const slept = Date.now();
  await wren.page.waitForTimeout(6 * 60_000);
  await cdp.send('Page.setWebLifecycleState', { state: 'active' });
  console.log(`Relief's page frozen ${Math.round((Date.now() - slept) / 1000)}s`);
  await truthOn([R.page], wren, raven, 'Relief’s laptop woke');

  // 4. Both holders gone for five minutes, then back: Lighthouse first, then Relief.
  await R.page.close();
  await L.page.close();
  await wren.page.waitForTimeout(5 * 60_000);
  const L2 = await L.context.newPage();
  const R2 = await R.context.newPage();
  await open(L2, '/terminal/watch/');
  await open(R2, '/terminal/watch/');
  await take(L2);
  await take(R2);
  await truthOn([L2, R2], wren, raven, 'both back after five minutes');

  // Home: both members stand down, and so does the watch.
  for (const m of [wren, raven]) await m.page.getByRole('button', { name: /^stand down$/i }).click({ timeout: 5_000 }).catch(() => {});
  await standDown(R2);
  await standDown(L2);
  for (const d of [L, R, wren, raven]) await d.context.close();
});

test('a member whose phone was asleep while the watch changed hands is on the new holder’s board when it wakes', async ({ browser }) => {
  /*
   * A phone says it is on only when it sees the watch change hands [session.svelte.ts,
   * `whenWatchChangesHands`], and it sees that only while its page is running: the first holding a page
   * sees after it loads is taken as the one it already knew. A phone locked through a handover, or a
   * tab the browser put away, wakes to the new holding and says nothing, and a board hears nothing but
   * a sign-on as somebody being out: their check-ins after that are for an entry it does not have.
   * Passed on the old build until the phone slept past the relays' five minutes (the first run here
   * healed itself from the relay's copy of her last restate); failed then, and the fix is that the phone
   * keeps the last holding it saw [watch.svelte.ts].
   */
  test.setTimeout(15 * 60_000);
  const watch = watchFor();
  const L = await device(browser);
  const R = await device(browser);
  await holderOn(L.page, watch, 0, 'Lighthouse');
  await holderOn(R.page, watch, 1, 'Relief');
  await take(R.page);
  const raven = await memberOut(browser, watch, 'Raven', 70, null);
  const wren = await memberOut(browser, watch, 'Wren', 40, 5);
  await expect(raven.page.locator('[data-capability]')).toContainText(/on station/i, { timeout: 45_000 });
  await take(L.page);
  await truthOn([L.page], wren, raven, 'Lighthouse holding');

  // Raven's phone locks, for longer than a relay keeps what it last said: strfry, and the relays here,
  // hand a new board the sign-ons of the last five minutes, so a handover sooner than that is healed by
  // the relay rather than the phone. Then the watch goes to Relief alone, and her phone wakes.
  await raven.page.close();
  await L.page.waitForTimeout(5.5 * 60_000);
  await R.page.reload();
  await R.page.waitForSelector('html[data-hydrated="true"]');
  await take(R.page);
  await standDown(L.page);
  await expect(R.page.locator('.nc-floor-row', { hasText: 'Wren' })).toBeVisible({ timeout: 45_000 });
  const woke = await raven.context.newPage();
  await open(woke, '/terminal/');
  await expect(woke.locator('[data-capability]')).toContainText(/on station/i, { timeout: 45_000 });
  await expect(R.page.locator('.nc-floor-row', { hasText: 'Raven' }), 'Raven is out and past her time, and the new holder’s board does not have her').toBeVisible({ timeout: 60_000 });
  await expect(R.page.locator('.nc-floor-row', { hasText: 'Raven' })).toHaveAttribute('data-status', 'overdue');

  await standDown(R.page);
  for (const d of [L, R, wren, raven]) await d.context.close();
});
