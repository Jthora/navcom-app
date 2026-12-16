import { expect, test, type Browser, type Page } from '@playwright/test';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { liveDevice, open } from './device';
import { hermetic, RelayNet, type Hermetic } from './journey-harness';
import { chaosFromEnv } from './relay-server';

/**
 * A check-in pressed with no signal, sent once there is some (the field bench, 2026-12).
 *
 * A check-in is an ephemeral event, and strfry, which `relay.damus.io` and `nos.lol` both run, refuses an
 * ephemeral event stamped more than 60 s before its own clock: `invalid: ephemeral event expired`. Probed
 * on both by hand on 16 Dec 2026, a sealed signal stamped 61 s back was refused by each. The phone sent a
 * held check-in stamped when it was pressed, so one held over a minute never arrived on either, however
 * long the phone kept trying. It now signs it when it goes and carries the press inside, sealed
 * (`checked_in_at`), and the watch counts it from the press [session.svelte.ts, `sendHeldCheckIn`].
 *
 * One walk, three ways: over relays that take any stamp (the control, which must pass, or this proves
 * nothing), over relays with strfry's time rules, and over the misbehaving relay's strfry mode
 * (`NAVCOM_RELAY_CHAOS=strfry`) with the check-in held five minutes, where the board must count it from
 * the press and not from when it got out.
 */

const DAMUS = 'wss://relay.damus.io';
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

async function walk(browser: Browser, net: RelayNet, heldSeconds: number) {
  const { openFromGroup } = await import('@navcom/core');
  const watch = generateSecretKey();
  const holderKey = generateSecretKey();
  const config = { pubkey: getPublicKey(watch), relays: [DAMUS], holders: [getPublicKey(holderKey)] };
  const holder: Hermetic = await hermetic(browser, net);
  await liveDevice(holder.page, DAMUS, { callsign: 'Lighthouse', secret: hex(holderKey), watchSecret: hex(watch), watchtower: config });
  await open(holder.page, '/terminal/watch/');
  await hold(holder.page, holder.page.getByRole('button', { name: /hold to take the watch/i }));
  await expect(holder.page.getByRole('button', { name: /^hold to stand down$/i })).toBeVisible({ timeout: 15_000 });

  const kite = await hermetic(browser, net);
  const kiteKey = generateSecretKey();
  const kitePub = getPublicKey(kiteKey);
  await liveDevice(kite.page, DAMUS, { callsign: 'Kite', secret: hex(kiteKey), watchtower: config });
  await open(kite.page, '/terminal/sign-on/');
  await kite.page.locator('#area').fill('Gull Point');
  await kite.page.getByRole('button', { name: /^sign on$/i }).click();
  await kite.page.waitForURL('**/terminal/');
  const row = holder.page.locator('.nc-floor-row', { hasText: 'Kite' });
  await expect(row).toBeVisible({ timeout: 25_000 });

  // A while out, then into a tunnel: the check-in is pressed with no signal, and held.
  await kite.page.waitForTimeout(70_000);
  await kite.setSignal(false);
  const before = Math.floor(Date.now() / 1000);
  await kite.page.getByRole('button', { name: /^check in$/i }).click();
  await expect(kite.page.locator('[data-check-in-held]')).toBeVisible({ timeout: 15_000 });
  const after = Math.floor(Date.now() / 1000);
  await kite.page.waitForTimeout(heldSeconds * 1000);
  const back = Math.floor(Date.now() / 1000);
  await kite.setSignal(true);

  // Reached the relay the watch listens on: its `t` tag says what it is.
  const kept = async () =>
    (await net.received()).filter(({ event: e }) => e.pubkey === kitePub && e.kind === 20910 && e.tags.some((t) => t[0] === 't' && t[1] === 'routine'));
  try {
    await expect.poll(async () => (await kept()).length, { timeout: 75_000, intervals: [5_000], message: 'the held check-in never reached the relay' }).toBeGreaterThan(0);
    const { event } = (await kept())[0]!;
    // Dated when it was pressed, as a watch reads it: the press it carries, else its own stamp.
    const sealed = openFromGroup<{ checked_in_at?: number }>(holderKey, kitePub, event.content);
    const dated = sealed.checked_in_at ?? event.created_at;
    console.log(
      `held ${heldSeconds} s: pressed ${before}-${after}; stamped ${event.created_at} (${event.created_at - after} s after the press); carries checked_in_at ${sealed.checked_in_at ?? 'none'}`
    );
    expect(dated, 'the check-in is dated when it was pressed').toBeGreaterThanOrEqual(before);
    expect(dated, 'the check-in is dated when it was pressed').toBeLessThanOrEqual(after);
    await expect(kite.page.locator('[data-check-in-held]')).toHaveCount(0, { timeout: 15_000 });
    await expect(kite.page.locator('[data-check-in-sent]')).toBeVisible();

    // The holder's board counts the next one from the press: an hour's interval, so held five minutes
    // reads 55 or 54, where dated by its arrival it would read 60 or 59.
    const late = Math.floor((back - after) / 60);
    await expect
      .poll(async () => Number(/check-in in (\d+) min/.exec(await row.locator('.nc-floor-when').innerText())?.[1] ?? NaN), {
        timeout: 30_000,
        intervals: [2_000],
        message: 'the board does not count the check-in from when it was pressed'
      })
      .toBeLessThanOrEqual(60 - late + 1);
  } finally {
    const relay = await net.of(DAMUS);
    console.log(
      `relay refused for its time: ${relay.chaos.refusedForTime}; the phone says: ${(await kite.page.locator('[data-station]').innerText()).replace(/\s+/g, ' ').slice(0, 160)}`
    );
    for (const h of [holder, kite]) await h.context.close();
  }
}

async function hold(page: Page, target: ReturnType<Page['locator']>) {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1500);
  await page.mouse.up();
}

test.describe('a check-in held with no signal', () => {
  let net: RelayNet;
  test.afterEach(async () => {
    await net?.close();
  });

  test('reaches the watch dated when it was pressed, over relays that take any stamp (the control)', async ({ browser }) => {
    test.setTimeout(300_000);
    net = new RelayNet({ strfry: false });
    await walk(browser, net, 65);
  });

  test('reaches the watch dated when it was pressed, over relays with strfry’s time rules', async ({ browser }) => {
    test.setTimeout(300_000);
    net = new RelayNet({ strfry: true });
    await walk(browser, net, 65);
    expect((await net.of(DAMUS)).chaos.refusedForTime, 'a relay refused it for its time').toBe(0);
  });

  test('held five minutes, reaches the watch over the misbehaving relay’s strfry mode, counted from the press', async ({ browser }) => {
    test.setTimeout(540_000);
    // The mode `NAVCOM_RELAY_CHAOS=strfry` gives every relay a spec starts.
    net = new RelayNet(chaosFromEnv('strfry'));
    await walk(browser, net, 300);
    expect((await net.of(DAMUS)).chaos.refusedForTime, 'a relay refused it for its time').toBe(0);
  });
});
