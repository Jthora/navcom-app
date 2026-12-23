import { expect, test, type Browser } from '@playwright/test';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { KIND_DISTRESS, KIND_SIGNAL, METRES_PER_DEGREE } from '@navcom/core';
import { holdUntil, liveDevice, open } from './device';
import { hermetic, RelayNet, type Hermetic } from './journey-harness';

/**
 * The departure rule, end to end [S3 decision memo §1.5, A28, A25; owner rulings D5 = B, D6 = A].
 *
 * A phone signed on at its door, sharing roughly, sends nothing at all, the sign-on included, until it
 * is a hidden 100–400 m from there; then the sign-on goes, with the cell it is in. On the way back,
 * nothing that carries a position goes within 100 m of the door. A Distress at the door goes at once,
 * before the sign-on, with the held cell. The built site, a local relay, and the browser's own
 * emulated position walked north a few metres at a time.
 *
 * First run on the fix lane after S2 and S3 (2026-12-22), where it caught the key bundle leaving at
 * the door and Status never saying the hold had ended. The unit twin,
 * `src/lib/terminal/departure-hold.test.ts`, runs in vitest.
 */

const DAMUS = 'wss://relay.damus.io';
const DOOR = { latitude: 40.71, longitude: -74.006 };
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

let net: RelayNet;
test.beforeEach(() => {
  net = new RelayNet();
});
test.afterEach(async () => {
  await net?.close();
});

function aWatch() {
  const watch = generateSecretKey();
  const holder = generateSecretKey();
  return { pubkey: getPublicKey(watch), config: { pubkey: getPublicKey(watch), relays: [DAMUS], holders: [getPublicKey(holder)] } };
}

async function operatorAtTheDoor(browser: Browser, watch: ReturnType<typeof aWatch>): Promise<Hermetic & { pubkey: string }> {
  const secret = generateSecretKey();
  const h = await hermetic(browser, net, { permissions: ['geolocation'], geolocation: { ...DOOR, accuracy: 10 }, timezoneId: 'America/New_York' });
  await liveDevice(h.page, DAMUS, { callsign: 'Wren', secret: hex(secret), watchtower: watch.config });
  return { ...h, pubkey: getPublicKey(secret) };
}

/** Everything the relay has from this operator, of any kind. */
async function fromOperator(pubkey: string) {
  return (await net.of(DAMUS)).received.filter((e) => e.pubkey === pubkey);
}
const typeOf = (e: { tags: string[][] }) => e.tags.find((t) => t[0] === 't')?.[1];

/** Moves the emulated phone to `metres` north of the door, and gives the page a moment to hear it. */
async function northOfDoor(h: Hermetic, metres: number): Promise<void> {
  await h.context.setGeolocation({ latitude: DOOR.latitude + metres / METRES_PER_DEGREE, longitude: DOOR.longitude, accuracy: 10 });
  await h.page.waitForTimeout(300);
}

async function signOnRoughly(h: Hermetic): Promise<void> {
  await open(h.page, '/terminal/sign-on/');
  await h.page.locator('#area').fill('Downtown');
  await h.page.locator('#share').selectOption('coarse');
  // Said before they commit [invariant 9].
  await expect(h.page.locator('[data-hold-line]')).toContainText(/a short way from here.*Distress goes at once/i);
  await h.page.getByRole('button', { name: /^sign on$/i }).click();
  await h.page.waitForURL('**/terminal/');
}

test('signed on at the door: nothing of any kind within 100 m, the sign-on by 400 m, nothing placed on the way back', async ({ browser }) => {
  test.setTimeout(240_000);
  const watch = aWatch();
  const op = await operatorAtTheDoor(browser, watch);
  await signOnRoughly(op);
  await expect(op.page.locator('[data-holding]')).toContainText(/your watch sees you a short way from here/i);

  for (let m = 0; m <= 100; m += 10) await northOfDoor(op, m);
  await op.page.waitForTimeout(5_000);
  expect(await fromOperator(op.pubkey), 'something left the phone within 100 m of the door').toEqual([]);

  for (let m = 110; m <= 425; m += 15) await northOfDoor(op, m);
  await expect.poll(async () => (await fromOperator(op.pubkey)).filter((e) => e.kind === KIND_SIGNAL && typeOf(e) === 'on-station').length, { timeout: 15_000 }).toBe(1);
  await expect(op.page.locator('[data-holding]')).toHaveCount(0);

  // Out, then home: once within 100 m of the door, no position goes to the watch.
  for (let m = 440; m <= 700; m += 20) await northOfDoor(op, m);
  for (let m = 700; m >= 100; m -= 20) await northOfDoor(op, m);
  const before = (await fromOperator(op.pubkey)).filter((e) => e.kind === KIND_SIGNAL && typeOf(e) === 'position').length;
  for (let m = 100; m >= 0; m -= 10) await northOfDoor(op, m);
  await op.page.waitForTimeout(90_000);
  const after = (await fromOperator(op.pubkey)).filter((e) => e.kind === KIND_SIGNAL && typeOf(e) === 'position').length;
  expect(after, 'a position went within 100 m of the door on the way back').toBe(before);
  await op.context.close();
});

test('a Distress at the door goes at once, before the sign-on, and the sign-on follows it', async ({ browser }) => {
  test.setTimeout(120_000);
  const watch = aWatch();
  const op = await operatorAtTheDoor(browser, watch);
  await signOnRoughly(op);
  await northOfDoor(op, 3);
  await open(op.page, '/terminal/distress/');
  const pressed = Date.now();
  await holdUntil(op.page, 'button.raise', 1500);
  await expect.poll(async () => (await fromOperator(op.pubkey)).some((e) => e.kind === KIND_DISTRESS), { timeout: 10_000 }).toBe(true);
  const events = await fromOperator(op.pubkey);
  const distress = events.findIndex((e) => e.kind === KIND_DISTRESS);
  const signOn = events.findIndex((e) => e.kind === KIND_SIGNAL && typeOf(e) === 'on-station');
  expect(distress, 'the Distress was not the first thing to leave').toBe(0);
  expect(signOn === -1 || signOn > distress).toBe(true);
  expect(events[distress]!.created_at * 1000).toBeLessThanOrEqual(pressed + 1_500 + 1_000 + 2_000);
  await op.context.close();
});

test('sharing exactly is held the same way (owner ruling D5 = B)', async ({ browser }) => {
  test.setTimeout(120_000);
  const watch = aWatch();
  const op = await operatorAtTheDoor(browser, watch);
  await open(op.page, '/terminal/sign-on/');
  await op.page.locator('#area').fill('Downtown');
  await op.page.locator('#share').selectOption('exact');
  await expect(op.page.locator('[data-hold-line]')).toBeVisible();
  await op.page.getByRole('button', { name: /^sign on$/i }).click();
  await op.page.waitForURL('**/terminal/');
  for (let m = 0; m <= 100; m += 10) await northOfDoor(op, m);
  await op.page.waitForTimeout(5_000);
  expect(await fromOperator(op.pubkey)).toEqual([]);
  await op.context.close();
});
