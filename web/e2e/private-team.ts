import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';

/**
 * A private team's night, walked on three phones: what this branch added, end to end, over whatever
 * relays the phones reach (the field bench, 2026-12).
 *
 * No spec here walked it before: every part had its own unit tests and none had crossed a relay. One
 * flow, two harnesses: `journey-private-team.spec.ts` runs it over relays on this machine, and
 * `live-relays.spec.ts` over the public relays the app ships with, with throwaway keys.
 *
 * - **The join link and the door.** A holder starts the team and makes a member's link; the member
 *   opens it on a new phone and joins, which is the sign-on; the holder sees them at the door with the
 *   same numbers the member reads out, and lets them in.
 * - **A check-in and a spot report** reach the holder's private panel, sealed to the holders.
 * - **The restated sign-on.** The holder's page reloads and takes the watch again; the member's phone
 *   says it is on, marked restated with the last check-in its person pressed, and the new board reads
 *   that check-in at its own time, never as one made just now.
 * - **Raise, and the sealed last check-in.** Raise words the member's last check-in with its true time,
 *   and the hand-off sealed to the liaison opens on the liaison's phone, saying the same.
 *
 * Everything sent is sealed or ephemeral, but for the watch's own state, which stands down at the end.
 * Nothing about the team is public while it runs: the send guard holds that, and the watch's state
 * names nobody.
 */

export interface Phone {
  context: BrowserContext;
  page: Page;
}

export interface TeamOptions {
  /** Opens a path on the build under test and waits for it to hydrate. */
  go: (page: Page, path: string) => Promise<void>;
  /** Says how long a step took; a slow relay reads as slow rather than as broken. */
  timed: <T>(what: string, fn: () => Promise<T>) => Promise<T>;
  /** How long to wait for anything to cross the relays. */
  wait: number;
  /** A tag for this run's names, so two runs on one relay are never confused. */
  tag: string;
}

/** Holds a control down as a finger does. */
export async function hold(page: Page, target: Locator, ms = 1500): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

async function newcomer(o: TeamOptions, page: Page, callsign: string): Promise<void> {
  await o.go(page, '/terminal/setup/#watch');
  await page.locator('#callsign').fill(callsign);
  await page.getByRole('button', { name: /create profile/i }).click();
  await expect(page.locator('#rename')).toBeVisible();
}

async function copied(phone: Phone, button: Locator): Promise<string> {
  await phone.context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await button.click();
  return phone.page.evaluate(() => navigator.clipboard.readText());
}

/** Takes the watch on the screen it is on, standing a reloaded page's leftover claim down first. */
export async function takeWatch(page: Page): Promise<void> {
  const orphaned = page.locator('[data-orphaned] button');
  if (await orphaned.isVisible().catch(() => false)) {
    await hold(page, orphaned);
    await expect(page.getByRole('button', { name: /hold to take the watch/i })).toBeVisible({ timeout: 20_000 });
  }
  await hold(page, page.getByRole('button', { name: /hold to take the watch/i }));
  await expect(page.getByRole('button', { name: /^hold to stand down$/i })).toBeVisible({ timeout: 20_000 });
}

const minute = (s: number) => new Date(s * 1000).toISOString().slice(11, 16);

/** When the panel says this member last checked in, in unix seconds, read from its "… ago": null if none. */
async function panelCheckIn(block: Locator): Promise<number | null> {
  const text = await block.innerText();
  const now = Math.floor(Date.now() / 1000);
  const m = /Last check-in: (\d+)(s| min) ago/.exec(text);
  if (!m) return null;
  return now - Number(m[1]) * (m[2] === 's' ? 1 : 60);
}

export async function privateTeamNight(holder: Phone, member: Phone, liaison: Phone, o: TeamOptions): Promise<void> {
  const H = holder.page;
  const M = member.page;
  const L = liaison.page;
  const W = o.wait;

  // The liaison: their own NavCom, and their key for the holder. A hand-off opens only on a phone with a
  // watch screen, so they start one, and never take it.
  await newcomer(o, L, `Heron-${o.tag}`);
  await o.go(L, '/terminal/watch/');
  await L.locator('[data-start-watch]').click();
  await L.locator('summary', { hasText: "This phone's holder key" }).click();
  const liaisonKey = (await copied(liaison, L.locator('[data-copy-holder-key]'))).trim();
  expect(liaisonKey).toMatch(/^[0-9a-f]{64}$/);

  // The holder starts a watch, takes it, and starts the private team on it.
  await newcomer(o, H, `Lighthouse-${o.tag}`);
  await o.go(H, '/terminal/watch/');
  await H.locator('[data-start-watch]').click();
  await takeWatch(H);
  await H.locator('#im-label').fill(`Drill ${o.tag}`);
  await H.locator('#im-cadence').selectOption('30');
  await H.locator('#im-liaison').fill(`Heron-${o.tag}`);
  await H.locator('#im-liaison-key').fill(liaisonKey);
  await H.locator('[data-im-start]').click();
  await expect(H.locator('[data-im-open]')).toContainText(`Drill ${o.tag}`);
  // While the team is open, the watch says a person holds it, not who [guard.ts].
  await H.locator('#im-for').fill('Wren');
  await H.locator('[data-im-make-link]').click();
  await expect(H.locator('[data-im-link-qr] svg')).toBeVisible();
  const link = await copied(holder, H.getByRole('button', { name: /copy the link/i }));
  expect(link).toMatch(/^https:\/\/navcom\.app\/terminal\/join\/#join=1&/);
  console.log('relays in the join link: ' + new URL(link).hash.split('&').filter((p) => p.startsWith('r=')).map((p) => decodeURIComponent(p.slice(2))).join(', '));

  // The member opens it on a phone that has never had NavCom, and joins: that is the sign-on.
  await o.go(M, '/terminal/join/' + new URL(link).hash);
  await expect(M.locator('[data-join-ask]')).toBeVisible();
  await expect(M).toHaveURL(/\/terminal\/join\/$/); // the key is out of the address bar at once
  await M.locator('[data-join-name]').fill(`Wren-${o.tag}`);
  await M.locator('[data-join-share]').click();
  await expect(M.locator('[data-join-done]')).toBeVisible({ timeout: W });
  const code = (await M.locator('[data-join-code]').innerText()).trim();

  // At the door: the holder sees the same numbers, and lets them in.
  const door = H.locator('[data-im-member]', { hasText: `Wren-${o.tag}` });
  await o.timed('the join reaches the holder’s door', () => expect(door.locator('[data-im-waiting]')).toBeVisible({ timeout: W }));
  await expect(door.locator('[data-im-waiting] .code')).toHaveText(code);
  await door.locator('[data-im-let-in]').click();
  await expect(door).toContainText(/let in by/i);
  await expect(H.locator('.nc-floor-row', { hasText: `Wren-${o.tag}` })).toBeVisible({ timeout: W });

  // A check-in, pressed by the member: on the panel at its own time.
  await o.go(M, '/terminal/');
  await M.getByRole('button', { name: /^check in$/i }).click();
  await expect(M.locator('[data-check-in-sent]')).toBeVisible({ timeout: W });
  const pressed = Math.floor(Date.now() / 1000);
  // The sign-on counted as one too, a little earlier: this waits for the panel to move to the tap.
  await o.timed('the check-in reaches the private panel', () =>
    expect.poll(() => panelCheckIn(door), { timeout: W, intervals: [2_000] }).toBeGreaterThanOrEqual(pressed - 3)
  );

  // A spot report: words from the list, a line of text, and roughly where they are.
  await M.locator('summary', { hasText: 'Send a spot report' }).click();
  await M.locator('label.tick', { hasText: 'road closed' }).locator('input').check();
  await M.locator('#spot-text').fill(`test ${o.tag}, nobody needs to act on this`);
  await M.locator('label.tick', { hasText: 'Add roughly where I am' }).locator('input').check();
  await M.locator('[data-spot-send]').click();
  await expect(M.getByText('Sent to the watch.')).toBeVisible({ timeout: W });
  await o.timed('the spot report reaches the private panel', () =>
    expect(H.locator('[data-im-spots]')).toContainText(`test ${o.tag}`, { timeout: W })
  );
  await expect(H.locator('[data-im-spots]')).toContainText('road closed');

  // Time passes, so a check-in read as made just now would show. Then the holder's page reloads.
  const settle = Math.max(0, pressed + 150 - Math.floor(Date.now() / 1000));
  await H.waitForTimeout(settle * 1000);
  await H.reload();
  await H.waitForSelector('html[data-hydrated="true"]');
  // The relays still name her until she stands that claim down, or takes the watch again.
  await H.locator('[data-orphaned]').waitFor({ timeout: 20_000 }).catch(() => {});
  await takeWatch(H);
  // The row the restate makes, not the one the private team's record shows until it comes (`data-kept`).
  const row = H.locator('.nc-floor-row:not([data-kept])', { hasText: `Wren-${o.tag}` });
  await o.timed('the member’s restated sign-on reaches the reloaded board', () => expect(row).toBeVisible({ timeout: W }));
  // Due thirty minutes from the check-in they pressed, not from the restate: 27 or 28 min to go.
  const note = (await row.locator('.nc-floor-when').innerText()).trim();
  console.log(`the reloaded board says: ${note}`);
  const left = Number(/check-in in (\d+) min/.exec(note)?.[1] ?? NaN);
  expect(left, `a restate read as a check-in shows 30 min; the board said "${note}"`).toBeLessThanOrEqual(28);
  // The private panel keeps the check-in at its own time, through the reload.
  await expect(door).toContainText(new RegExp(`Last check-in: \\d+ min ago, at`), { timeout: W });

  // Raise: the words for on-call say the true time of the last check-in.
  await door.locator('[data-im-raise]').click();
  const words = await door.locator('[data-im-raised] textarea').inputValue();
  console.log('Raise says: ' + words.split('\n').find((l) => l.startsWith('Last check-in')));
  const said = /Last check-in: \d{4}-\d\d-\d\d (\d\d:\d\d) UTC/.exec(words)?.[1];
  expect([minute(pressed - 60), minute(pressed), minute(pressed + 60)]).toContain(said);

  // The hand-off, sealed to the liaison, opens on the liaison's phone and says the same.
  const handOff = await copied(holder, door.getByRole('button', { name: /copy the hand-off/i }));
  await L.locator('summary', { hasText: 'A hand-off given to you' }).click();
  await L.locator('#im-handoff').fill(handOff);
  await L.getByRole('button', { name: /^open it$/i }).click();
  const opened = L.locator('[data-im-opened]');
  await expect(opened).toContainText(`Wren-${o.tag}`);
  const told = /Last check-in: (.+?)\./.exec(await opened.innerText())?.[1] ?? '';
  const at = Date.parse(told) / 1000;
  expect(Math.abs(at - pressed), `the hand-off's last check-in, "${told}"`).toBeLessThanOrEqual(60);

  // Done: the member leaves, the holder closes the team and stands the watch down.
  await o.go(M, '/terminal/');
  await M.locator('[data-leave-team]').click();
  await M.locator('[data-leave-team-confirm]').click();
  await expect(M.locator('[data-internal-team]')).toHaveCount(0, { timeout: W });
  await H.locator('[data-im-close]').click();
  await H.locator('[data-im-close-confirm]').click();
  await expect(H.locator('[data-im-closed]')).toBeVisible();
  await hold(H, H.getByRole('button', { name: /^hold to stand down$/i }));
  await expect(H.getByRole('button', { name: /hold to take the watch/i })).toBeVisible({ timeout: W });
}
