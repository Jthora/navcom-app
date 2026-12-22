import { expect, test, type Page } from '@playwright/test';
import { open, seedDevice, TEST_SECRET } from './device';

/**
 * How old a peer reads, on the built page, when their clock or a relay would say otherwise (S2
 * decision AC16, F3 and F4). Every age is dated by core `dateEvent`: when it arrived for one heard live,
 * capped at its stamp plus 75 s; its stamp for one a relay kept, marked *about*; and a fix as its sender's
 * own interval from that.
 *
 * Written with the dating, not yet run: Playwright is pre-push and the relay runner's (S2-Q6).
 */

const PENN = { lat: 40.7506, lon: -73.9935 };
const mine = () => Uint8Array.from((TEST_SECRET.match(/../g) ?? []).map((b) => parseInt(b, 16)));

/** A heartbeat from `peer`, stamped `stamp` on their clock, its fix taken `fixAgo` before that. */
async function heartbeat(peer: Uint8Array, stamp: number, fixAgo: number, until = stamp + 3600): Promise<unknown> {
  const { getPublicKey } = await import('nostr-tools/pure');
  const { buildPresence } = await import('@navcom/core');
  return buildPresence(
    peer,
    [getPublicKey(mine())],
    { callsign: 'Raven', status: 'out', area: 'Midtown', until, position: { ...PENN, precision_m: 0, at: stamp - fixAgo } } as never,
    stamp
  )[0];
}

async function withPeer(page: Page, kept: unknown[], peerPub: string): Promise<void> {
  await seedDevice(page, {
    callsign: 'Wren',
    peers: [{ pubkey: peerPub, callsign: 'Raven', since: 1_800_000_000 }],
    relayEvents: kept
  });
}

/** Hands `event` to the page's open subscriptions, after the relay said what it kept was over: live. */
async function live(page: Page, event: unknown): Promise<void> {
  const n = await page.evaluate((e) => (window as unknown as { __navcomDeliver: (x: unknown) => number }).__navcomDeliver(e), event);
  expect(n, 'nothing was listening').toBeGreaterThan(0);
}

/** The peer's mark on the radar, and how fresh it is drawn. */
async function radarMark(page: Page, peerPub: string) {
  await page.locator('[data-view="radar"]').click();
  return page.locator(`[data-radar] [data-blip="${peerPub}"]`);
}

test.describe('a replayed heartbeat is not just heard (F3)', () => {
  test('one a relay kept from four minutes ago reads as nothing heard, and its mark as old', async ({ page }) => {
    const { generateSecretKey, getPublicKey } = await import('nostr-tools/pure');
    const raven = generateSecretKey();
    const now = Math.floor(Date.now() / 1000);
    await withPeer(page, [await heartbeat(raven, now - 240, 0)], getPublicKey(raven));

    await open(page, '/terminal/');
    const peers = page.locator('[data-peers]');
    await expect(peers).toContainText('Raven', { timeout: 10_000 });
    await expect(peers).toContainText(/nothing heard/i);
    await expect(peers).not.toContainText(/is out/);

    await open(page, '/terminal/map/');
    const mark = await radarMark(page, getPublicKey(raven));
    await expect(mark).toHaveCount(1, { timeout: 15_000 });
    await expect(mark).not.toHaveAttribute('data-fresh', 'fresh');
  });
});

test.describe('a peer whose clock is off reads by what this phone heard (F4)', () => {
  for (const [what, skew] of [
    ['ten minutes fast', 600],
    ['a minute slow', -60]
  ] as const) {
    test(`heard live from a phone ${what}, with a fix ten seconds old: out, and fresh`, async ({ page }) => {
      const { generateSecretKey, getPublicKey } = await import('nostr-tools/pure');
      const raven = generateSecretKey();
      await withPeer(page, [], getPublicKey(raven));
      await open(page, '/terminal/map/');
      await page.locator('[data-view="radar"]').click();
      await live(page, await heartbeat(raven, Math.floor(Date.now() / 1000) + skew, 10));

      const mark = page.locator(`[data-radar] [data-blip="${getPublicKey(raven)}"]`);
      await expect(mark).toHaveCount(1, { timeout: 15_000 });
      await expect(mark).toHaveAttribute('data-fresh', 'fresh');
    });
  }

  test('a fix with no time of its own is never drawn fresh: its age is unknown', async ({ page }) => {
    const { generateSecretKey, getPublicKey } = await import('nostr-tools/pure');
    const { buildPresence } = await import('@navcom/core');
    const raven = generateSecretKey();
    await withPeer(page, [], getPublicKey(raven));
    await open(page, '/terminal/map/');
    await page.locator('[data-view="radar"]').click();
    const now = Math.floor(Date.now() / 1000);
    // The deployed build's own writer sends no `at` (Adv F2).
    await live(
      page,
      buildPresence(raven, [getPublicKey(mine())], { callsign: 'Raven', status: 'out', area: 'Midtown', until: now + 3600, position: { ...PENN, precision_m: 0 } }, now)[0]
    );
    const mark = page.locator(`[data-radar] [data-blip="${getPublicKey(raven)}"]`);
    await expect(mark).toHaveCount(1, { timeout: 15_000 });
    await expect(mark).toHaveAttribute('data-fresh', 'stale');
  });
});

/*
 * A peer who stops being heard goes hollow on the map and stays where they were last heard (F2), until
 * the time they gave in their own heartbeat, and then is gone: the owner's ruling C2 (2026-12-22). Kept
 * for the tab, as it was, the mark had no end on a phone holding the watch all night.
 */
test.describe('a peer who stops being heard (F2, with C2)', () => {
  test('stays where they were last heard, no longer current, until the time they gave, then is gone', async ({ page }) => {
    const { generateSecretKey, getPublicKey } = await import('nostr-tools/pure');
    const raven = generateSecretKey();
    const start = Date.now();
    await page.clock.install({ time: start });
    await withPeer(page, [], getPublicKey(raven));
    await open(page, '/terminal/map/');
    await page.locator('[data-view="radar"]').click();
    const now = Math.floor(start / 1000);
    // Back in ten minutes, they said; heard once, then nothing.
    await live(page, await heartbeat(raven, now, 0, now + 600));
    const mark = page.locator(`[data-radar] [data-blip="${getPublicKey(raven)}"]`);
    await expect(mark).toHaveAttribute('data-fresh', 'fresh', { timeout: 15_000 });

    await page.clock.fastForward('05:30');
    await expect(mark).toHaveCount(1);
    await expect(mark).toHaveAttribute('data-fresh', 'stale');

    await page.clock.fastForward('05:00');
    await expect(mark).toHaveCount(0);
  });
});
