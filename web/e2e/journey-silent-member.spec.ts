import { expect, test, type Locator, type Page } from '@playwright/test';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { open, seedDevice } from './device';
import { hermetic, RelayNet, type Hermetic } from './journey-harness';
import { hold, takeWatch } from './private-team';

/**
 * A private team's member whose phone goes silent, on the boards of the people holding its watch (the
 * field bench, 2026-12, from the drill's rehearsal).
 *
 * Three things the rehearsal found, each its own test:
 *
 * - **The board and the team panel disagreed about who is past their time.** The panel marks a member
 *   past it by the team's grace; the board used the watch's default of 30 minutes, so with 15 the panel
 *   said "past their time" a quarter of an hour before the board's row did.
 * - **A reload, or a new holder, lost a member whose phone had gone silent.** A board makes a row only
 *   from a sign-on, and a relay keeps one five minutes. A member in airplane mode for longer was gone
 *   from "Who is out" on a reloaded board, and never on a new holder's, while only the team panel, kept
 *   on the laptop, still had them past their time.
 * - **A team copy could be taken only once.** A holder who took the team early, to see check-ins, could
 *   not take the handover later, so everybody the other holder let in stayed at the door all night.
 *
 * Over relays on this machine, one per address, keeping ephemeral events five minutes as strfry does
 * [journey-harness.ts]. Real sockets, real boards, real time. The one test-only thing is the clock of a
 * member's phone, set back so their sign-on reads as made long enough ago to be past their time: the
 * team's own times are half an hour and more, and a test cannot wait that out. Made-up names, no places.
 */

let net: RelayNet;
test.beforeEach(() => {
  net = new RelayNet();
});
test.afterEach(async () => {
  await net?.close();
});

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

/** One watch, two holders' keys. */
function watchFor() {
  const watch = generateSecretKey();
  const keys = [generateSecretKey(), generateSecretKey()];
  return {
    secret: hex(watch),
    holderSecrets: keys.map(hex),
    holderKeys: keys.map((k) => getPublicKey(k)),
    config: { pubkey: getPublicKey(watch), relays: ['wss://relay.damus.io'], holders: keys.map((k) => getPublicKey(k)) }
  };
}
type Watch = ReturnType<typeof watchFor>;

/** A holder's laptop on the watch screen, with the other holder's key kept, so every link names both. */
async function holder(browser: Parameters<typeof hermetic>[0], watch: Watch, i: 0 | 1, callsign: string): Promise<Hermetic> {
  const h = await hermetic(browser, net, { timezoneId: 'UTC' });
  h.context.setDefaultTimeout(30_000);
  await seedDevice(h.page, {
    callsign,
    secret: watch.holderSecrets[i],
    watchSecret: watch.secret,
    watchtower: watch.config,
    accruing: { held_watch_holders: [watch.holderKeys[1 - i]] },
    __liveSocket: true
  });
  await open(h.page, '/terminal/watch/');
  return h;
}

async function startTeam(H: Page, grace: 15 | 30): Promise<void> {
  await H.locator('#im-label').fill('Night');
  await H.locator('#im-cadence').selectOption('30');
  await H.locator('#im-grace').selectOption(String(grace));
  await H.locator('[data-im-start]').click();
  await expect(H.locator('[data-im-open]')).toBeVisible();
}

async function linkFor(h: Hermetic, who: string): Promise<string> {
  await h.page.locator('#im-for').fill(who);
  await h.page.locator('[data-im-make-link]').click();
  await expect(h.page.locator('[data-im-link-qr] svg')).toBeVisible();
  await h.context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await h.page.locator('[data-internal-mission]').getByRole('button', { name: /^(copy the link|copied)$/i }).click();
  const url = await h.page.evaluate(() => navigator.clipboard.readText());
  expect(url).toMatch(/^https:\/\/navcom\.app\/terminal\/join\/#join=1&/);
  return url;
}

/** A member's phone, its clock `slowS` seconds behind, joining by its link without sharing where it is. */
async function member(browser: Parameters<typeof hermetic>[0], link: string, name: string, slowS = 0): Promise<{ phone: Hermetic; code: string }> {
  const phone = await hermetic(browser, net, { timezoneId: 'UTC' });
  phone.context.setDefaultTimeout(30_000);
  if (slowS > 0) await phone.context.clock.setSystemTime(new Date(Date.now() - slowS * 1000));
  await phone.page.goto('/terminal/join/' + new URL(link).hash);
  await phone.page.waitForSelector('html[data-hydrated="true"]', { timeout: 30_000 });
  await expect(phone.page.locator('[data-join-ask]')).toBeVisible();
  if (await phone.page.locator('[data-join-name]').count()) await phone.page.locator('[data-join-name]').fill(name);
  await phone.page.locator('[data-join-quiet]').click();
  await expect(phone.page.locator('[data-join-done]')).toBeVisible();
  const code = (await phone.page.locator('[data-join-code]').innerText()).trim();
  // Out, on the screen a member is on: it follows the watch, and says the phone is on when it changes hands.
  await phone.page.goto('/terminal/');
  await phone.page.waitForSelector('html[data-hydrated="true"]', { timeout: 30_000 });
  return { phone, code };
}

/** The member's block on a holder's team panel. */
const panelOf = (H: Page, name: string): Locator => H.locator('[data-im-member]', { hasText: name });
/** The member's row in "Who is out". */
const rowOf = (H: Page, name: string): Locator => H.locator('.nc-floor-row', { hasText: name });

async function letIn(H: Page, name: string, code: string): Promise<void> {
  const door = panelOf(H, name);
  await expect(door.locator('[data-im-waiting]')).toBeVisible({ timeout: 45_000 });
  await expect(door.locator('[data-im-waiting] .code')).toHaveText(code);
  await door.locator('[data-im-let-in]').click();
  await expect(door).toContainText(/let in by/i);
}

/** What the outgoing holder copies for the incoming one, as their screen shows it now. */
async function handOverCopy(H: Page): Promise<string> {
  const why = H.locator('summary', { hasText: 'Handing over to the other person on watch' });
  const section = H.locator('details', { has: why });
  if (!(await section.evaluate((d) => (d as HTMLDetailsElement).open))) await why.click();
  // As the drill's holder reads it: a copy already on the screen is what there is, unless it can be made again.
  const show = section.getByRole('button', { name: /^show it$/i });
  if (await show.count()) await show.click();
  const text = (await section.locator('textarea').inputValue()).trim();
  expect(text).toMatch(/^navcom-handover:1:/);
  return text;
}

async function takeCopy(H: Page, text: string): Promise<void> {
  const why = H.locator('summary', { hasText: 'Taking over from the other person on watch' });
  await expect(why, 'the incoming holder has no place to take the team copy').toBeVisible({ timeout: 5_000 });
  const section = H.locator('details', { has: why });
  if (!(await section.evaluate((d) => (d as HTMLDetailsElement).open))) await why.click();
  await H.locator('#im-import').fill(text);
  await section.getByRole('button', { name: /^add it$/i }).click();
  await expect(H.locator('[data-im-open]')).toBeVisible();
}

async function standDown(H: Page): Promise<void> {
  await hold(H, H.getByRole('button', { name: /^hold to stand down$/i }));
  await expect(H.getByRole('button', { name: /hold to take the watch/i })).toBeVisible({ timeout: 20_000 });
}

test('a team member past their time reads past it on the board when the team panel says so, by the team’s grace', async ({ browser }) => {
  test.setTimeout(6 * 60_000);
  const watch = watchFor();
  const L = await holder(browser, watch, 0, 'Lighthouse');
  await takeWatch(L.page);
  // Fifteen minutes' grace: the team panel marks somebody past their time 45 minutes after a check-in.
  await startTeam(L.page, 15);

  // Kite joins on time. Tern's phone is 47 minutes slow, so the sign-on that is Tern's last check-in reads
  // as 47 minutes old: past the team's 30 and 15, and not yet past the watch's default 30 and 30.
  const kite = await member(browser, await linkFor(L, 'Kite'), 'Kite');
  await letIn(L.page, 'Kite', kite.code);
  const tern = await member(browser, await linkFor(L, 'Tern'), 'Tern', 47 * 60);
  await letIn(L.page, 'Tern', tern.code);

  await expect(panelOf(L.page, 'Tern'), 'the team panel marks Tern past their time').toContainText(/past their time/, { timeout: 30_000 });
  await expect(panelOf(L.page, 'Kite')).toContainText(/next due by/);
  await expect(rowOf(L.page, 'Kite')).toHaveAttribute('data-status', 'active', { timeout: 30_000 });
  await expect(rowOf(L.page, 'Tern'), 'the board reads Tern as not past their time while the team panel says they are').toHaveAttribute('data-status', 'overdue', { timeout: 20_000 });
  console.log(`Tern on the board: ${(await rowOf(L.page, 'Tern').innerText()).replace(/\s+/g, ' ')}`);

  await standDown(L.page);
  for (const h of [L, kite.phone, tern.phone]) await h.context.close();
});

test('a team member whose phone has gone silent stays on the board, past their time, after the holder’s page reloads and on a new holder’s board after a handover', async ({ browser }) => {
  test.setTimeout(20 * 60_000);
  const watch = watchFor();
  const L = await holder(browser, watch, 0, 'Lighthouse');
  await takeWatch(L.page);
  await startTeam(L.page, 30);

  // Tern's phone is 65 minutes slow, so Tern reads past their time by either grace: this test is about
  // whether Tern is on the board at all.
  const kite = await member(browser, await linkFor(L, 'Kite'), 'Kite');
  await letIn(L.page, 'Kite', kite.code);
  const tern = await member(browser, await linkFor(L, 'Tern'), 'Tern', 65 * 60);
  await letIn(L.page, 'Tern', tern.code);
  await expect(rowOf(L.page, 'Kite')).toHaveAttribute('data-status', 'active', { timeout: 30_000 });
  await expect(rowOf(L.page, 'Tern')).toHaveAttribute('data-status', 'overdue', { timeout: 30_000 });

  // Tern's phone goes into airplane mode, for longer than a relay keeps what it last said. Its clock is put
  // right as it does, so what it says when it is back is dated truly.
  await tern.phone.setSignal(false);
  const silent = Date.now();
  await tern.phone.context.clock.setSystemTime(new Date());
  await L.page.waitForTimeout(Math.max(0, silent + 5.5 * 60_000 - Date.now()));

  // 1. The holder's page reloads. Kite's phone says it is on; Tern's cannot.
  await L.page.reload();
  await L.page.waitForSelector('html[data-hydrated="true"]');
  await L.page.locator('[data-orphaned]').waitFor({ timeout: 20_000 }).catch(() => {});
  await takeWatch(L.page);
  await expect(rowOf(L.page, 'Kite'), 'Kite’s restated sign-on reaches the reloaded board').toBeVisible({ timeout: 45_000 });
  await expect(panelOf(L.page, 'Tern')).toContainText(/past their time/, { timeout: 30_000 });
  await expect.soft(rowOf(L.page, 'Tern'), 'after a reload, Tern, silent and past their time, is not on the board').toBeVisible({ timeout: 30_000 });
  await expect.soft(rowOf(L.page, 'Tern')).toHaveAttribute('data-status', 'overdue', { timeout: 5_000 });
  await expect.soft(rowOf(L.page, 'Kite')).toHaveAttribute('data-status', 'active');
  // From the team's record, and said to be; nothing on it the record does not hold: no build of theirs was
  // heard here to call older.
  await expect.soft(rowOf(L.page, 'Tern')).toHaveAttribute('data-kept', '');
  await expect.soft(rowOf(L.page, 'Kite')).not.toHaveAttribute('data-kept', '');
  await expect.soft(rowOf(L.page, 'Tern').locator('[data-floor-build]')).toHaveCount(0);

  // 2. A new holder arrives, takes the team copy and the watch, and the first holder goes home.
  const R = await holder(browser, watch, 1, 'Relief');
  await takeCopy(R.page, await handOverCopy(L.page));
  await takeWatch(R.page);
  await standDown(L.page);
  await expect(rowOf(R.page, 'Kite'), 'Kite’s restated sign-on reaches the new holder').toBeVisible({ timeout: 45_000 });
  await expect.soft(rowOf(R.page, 'Tern'), 'after a handover, Tern, silent and past their time, is not on the new holder’s board').toBeVisible({ timeout: 30_000 });
  await expect.soft(rowOf(R.page, 'Tern')).toHaveAttribute('data-status', 'overdue', { timeout: 5_000 });
  await expect.soft(rowOf(R.page, 'Kite')).toHaveAttribute('data-status', 'active');
  await expect.soft(rowOf(R.page, 'Tern')).toHaveAttribute('data-kept', '');
  await expect.soft(rowOf(R.page, 'Tern').locator('[data-floor-build]')).toHaveCount(0);
  for (const [who, H] of [['Lighthouse, reloaded', L.page], ['Relief', R.page]] as const) {
    const rows = await H.locator('.nc-floor-row').allInnerTexts().catch(() => []);
    console.log(`${who}: ${rows.map((r) => r.replace(/\s+/g, ' ')).join(' | ') || 'no rows'}`);
  }

  // Tern comes back: their phone says it is on, the new holder hears it, and there is one row for Tern,
  // still past their time: the restate carries the last check-in Tern pressed.
  await tern.phone.setSignal(true);
  await expect(panelOf(R.page, 'Tern').locator('[data-im-not-heard]'), 'Tern’s phone, back, is heard by the new holder').toHaveCount(0, { timeout: 90_000 });
  await expect(rowOf(R.page, 'Tern')).toHaveCount(1);
  await expect(rowOf(R.page, 'Tern')).not.toHaveAttribute('data-kept', '', { timeout: 20_000 });
  await expect(rowOf(R.page, 'Tern')).toHaveAttribute('data-status', 'overdue');

  await standDown(R.page);
  for (const h of [L, R, kite.phone, tern.phone]) await h.context.close();
});

test('a holder who took the team early takes a later handover, and whoever the other holder let in is let in there too', async ({ browser }) => {
  test.setTimeout(6 * 60_000);
  const watch = watchFor();
  const L = await holder(browser, watch, 0, 'Lighthouse');
  const R = await holder(browser, watch, 1, 'Relief');
  await takeWatch(L.page);
  await startTeam(L.page, 30);
  // Relief takes the team at the start, to see check-ins on their own laptop.
  await takeCopy(R.page, await handOverCopy(L.page));

  const kite = await member(browser, await linkFor(L, 'Kite'), 'Kite');
  await letIn(L.page, 'Kite', kite.code);
  // Relief heard Kite at the door, and was not there to let them in.
  await expect(panelOf(R.page, 'Kite').locator('[data-im-waiting]')).toBeVisible({ timeout: 45_000 });

  // The change of shift: a fresh copy, taken over the team already open on Relief's laptop.
  await takeCopy(R.page, await handOverCopy(L.page));
  await expect(panelOf(R.page, 'Kite').locator('[data-im-waiting]'), 'Kite, let in by Lighthouse, is still at the door on Relief’s laptop').toHaveCount(0, { timeout: 20_000 });
  await expect(panelOf(R.page, 'Kite')).toContainText(/let in by Lighthouse/);
  // One team, as before: the copy did not start a second.
  await expect(R.page.locator('[data-im-open]')).toHaveCount(1);

  await standDown(L.page);
  for (const h of [L, R, kite.phone]) await h.context.close();
});
