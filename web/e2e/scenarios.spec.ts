import { expect, test } from '@playwright/test';
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { blankDevice, holdUntil, open, seedDevice, serviceWorkerReady, TEST_SECRET } from './device';

/**
 * Three nights from the stint brief of 2026-11-03, each the way somebody will actually live it, on
 * the built app: a newcomer on no list going out alone in Queens, an iPhone locking in a pocket, and
 * the only holder asleep when a Distress comes in. Each is held to what the brief says should happen
 * and to the invariant it says is at stake.
 */

const SAM = { label: 'Sam', number: '+1 212 555 0100' };
const me = getPublicKey(Uint8Array.from((TEST_SECRET.match(/../g) ?? []).map((b) => parseInt(b, 16))));
/** Words that put a verdict on a person. A newcomer is unknown, never suspect [identity.md]. */
const VERDICT = /\b(suspected|infiltrat\w*|informants?|untrusted|unvetted|not vetted|fake operator)\b/i;

test.describe('a newcomer on no list, a first night in Queens, with no code and no hub', () => {
  // SC1: the Alone layer, the cached directory, a Distress that says it pages nobody, the person one
  // tap away, and nothing that reads as unfinished or suspect [invariants 2, 9].
  test('goes out with a working tool, and is told exactly what is and is not behind them', async ({ browser }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext({ permissions: ['geolocation'], geolocation: { latitude: 40.7557, longitude: -73.8831 }, timezoneId: 'America/New_York' });
    const page = await context.newPage();
    await blankDevice(page);

    await open(page, '/terminal/setup/');
    await page.locator('#callsign').fill('Juniper');
    await page.getByRole('button', { name: /create profile/i }).click();
    await page.locator('[data-person-open]').click();
    await page.locator('#clabel').fill(SAM.label);
    await page.locator('#cnumber').fill(SAM.number);
    await page.getByRole('button', { name: /^save$/i }).click();

    // What is behind her, before she goes: no watch, said as a fact and not as a setup left undone.
    await open(page, '/terminal/sign-on/');
    await expect(page.locator('[data-told] [data-slot="watch"]')).toContainText(/no watch/i);
    await expect(page.locator('[data-told] [data-slot="distress"]')).toContainText(/your person/i);
    const before = await page.locator('main, body').first().innerText();
    expect(before).not.toMatch(/incomplete|unfinished|finish setting up|complete your setup/i);
    expect(before).not.toMatch(VERDICT);
    await page.locator('#area').fill('Jackson Heights');
    await page.locator('#share').selectOption('coarse');
    await page.getByRole('button', { name: /^sign on$/i }).click();
    await page.waitForURL('**/terminal/');
    await expect(page.locator('[data-station]')).toBeVisible();

    // Her standing is nothing yet, which is nothing against her.
    await open(page, '/terminal/standing/');
    expect(await page.locator('main, body').first().innerText()).not.toMatch(VERDICT);

    // New York's places carried for the night, then the signal goes underground.
    await open(page, '/terminal/directory/new-york/');
    await expect(page.locator('[data-record]').first()).toBeVisible({ timeout: 20_000 });
    await serviceWorkerReady(page);
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('[data-record]').first()).toBeVisible({ timeout: 20_000 });

    // A Distress with no watch says there is none, and puts Sam one tap away, offline.
    await open(page, '/terminal/distress/');
    await expect(page.locator('[data-no-watch]')).toBeVisible();
    await expect(page.locator('[data-contact] a').first()).toContainText(/sam/i);

    // Queens has streets, but none saved on this phone and no signal: the radar, saying why.
    await open(page, '/terminal/map/');
    await expect(page.locator('[data-radar]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-streets-state]')).toContainText(/not saved/i);
    await expect(page.locator('[data-streets-state]')).toContainText('no signal');
    await context.close();
  });
});

test.describe('an iPhone locking in a pocket', () => {
  // SC6: told before signing on, and when it goes quiet nothing escalates on its own [invariants 3, 9].
  test.describe('on an iPhone', () => {
    test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1' });
    test('sign-on says a locked iPhone sends nothing, before the operator commits', async ({ page }) => {
      await seedDevice(page, { callsign: 'Kite', contact: SAM });
      await open(page, '/terminal/sign-on/');
      await expect(page.locator('[data-told] [data-slot="locked"]')).toContainText(/pauses/i);
    });
  });

  test('anywhere else it says the phone may pause it', async ({ page }) => {
    await seedDevice(page, { callsign: 'Kite', contact: SAM });
    await open(page, '/terminal/sign-on/');
    await expect(page.locator('[data-told] [data-slot="locked"]')).toContainText(/may pause/i);
  });

  test('gone quiet past the time they gave, the watch sees it rise and is offered an ask, and nothing is sent or sounded', async ({ page }) => {
    const WATCH = '6'.repeat(63) + '1';
    const watchPub = getPublicKey(Uint8Array.from((WATCH.match(/../g) ?? []).map((b) => parseInt(b, 16))));
    const { buildSignal } = await import('@navcom/core');
    const kite = generateSecretKey();
    const now = Math.floor(Date.now() / 1000);
    const out = finalizeEvent(buildSignal(kite, { pubkey: watchPub, holders: [me] }, 'on-station', {
      callsign: 'Kite', area: 'Herald Sq', expected_duration: 3600, routine_interval: null, share_position: false, position: null
    } as never, now - 3 * 3600), kite);
    await seedDevice(page, { callsign: 'Lighthouse', watchSecret: WATCH, relayEvents: [out] });
    await open(page, '/terminal/watch/');
    await holdUntil(page, 'button:has-text("take the watch")');
    await expect(page.locator('.nc-floor-row[data-status="overdue"]')).toContainText('Kite', { timeout: 15_000 });
    await expect(page.getByRole('button', { name: /ask kite to check in/i })).toBeVisible();
    await page.waitForTimeout(3_000);
    // Never a Distress for silence, and nothing said to Kite or anybody else until the holder asks.
    await expect(page).not.toHaveTitle(/^Distress/);
    const sent = await page.evaluate(() => ((window as never as { __navcomPublished?: { kind: number }[] }).__navcomPublished ?? []).filter((e) => e.kind !== 10910).length);
    expect(sent, 'the watch sent something on its own about an operator gone quiet').toBe(0);
  });
});

test.describe('the only holder asleep when a Distress comes in', () => {
  // SC10: it keeps sending, and once no answer has come in time it says nobody is coming, with the
  // operator's person still one tap away [invariant 2]. Ten minutes, on the page's own clock.
  test('the operator is told nobody is coming, still sending, with their person one tap away', async ({ page }) => {
    test.setTimeout(90_000);
    await page.clock.install();
    await seedDevice(page, {
      callsign: 'Raven',
      contact: SAM,
      watchtower: { pubkey: getPublicKey(generateSecretKey()), relays: ['wss://fake.relay'], holders: [getPublicKey(generateSecretKey())] },
      relayEvents: []
    });
    await open(page, '/terminal/distress/');
    const raise = page.locator('button.raise');
    const box = (await raise.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(1_600);
    await page.mouse.up();
    await expect(page.locator('[data-nobody-answering]')).toHaveCount(0, { timeout: 5_000 });

    // Ten and a half minutes on, then half a minute at a time, so each answer window the sending
    // waits on closes as it would.
    await page.clock.fastForward('10:30');
    const nobody = page.locator('[data-nobody-answering]');
    for (let i = 0; i < 40 && !(await nobody.isVisible()); i++) {
      await page.clock.fastForward('00:30');
      await page.waitForTimeout(150);
    }
    await expect(nobody).toBeVisible({ timeout: 5_000 });
    await expect(nobody).toContainText(/nobody is coming/i);
    await expect(nobody).toContainText(/still sending/i);
    await expect(page.locator('[data-contact] a').first()).toContainText(/sam/i);
  });
});

test.describe('the playbook', () => {
  test('is on Status before a callsign, and still opens underground', async ({ page, context }) => {
    await blankDevice(page);
    await open(page, '/terminal/');
    await page.locator('[data-playbook-link]').click();
    await page.waitForURL('**/terminal/playbook/');
    await expect(page.locator('[data-play="cold-night"] h2')).toContainText('somewhere warm');
    // What the city says is the city's, with the page and the day it was read there.
    const source = page.locator('[data-play="cold-night"] [data-source]').first();
    await expect(source).toContainText('NYC 311');
    await expect(source).toContainText(/read \d{1,2} \w{3} \d{4}/);
    await expect(source.locator('a')).toHaveAttribute('href', /^https:\/\/portal\.311\.nyc\.gov\//);
    await serviceWorkerReady(page);
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('[data-play="no-signal"]')).toBeVisible();
    expect(await page.locator('main, body').first().innerText()).not.toMatch(VERDICT);
  });
});

test.describe('a check-in pressed underground', () => {
  test('waits, goes by itself once a relay takes it, and says when it was pressed, not when it got out', async ({ page }) => {
    test.setTimeout(60_000);
    const now = Math.floor(Date.now() / 1000);
    await seedDevice(page, {
      callsign: 'Kite',
      watchtower: { pubkey: getPublicKey(generateSecretKey()), relays: ['wss://fake.relay'], holders: [me] },
      relayEvents: [],
      refusePublish: true,
      wipeable: { signon: { at: now - 1800, area: 'Herald Sq', expectedUntil: now + 5400, toldAtSignOn: 'Lighthouse', routineInterval: 1800 } }
    });
    await open(page, '/terminal/');
    const pressed = Math.floor(Date.now() / 1000);
    await page.getByRole('button', { name: /^check in$/i }).click();
    const held = page.locator('[data-check-in-held]');
    await expect(held).toContainText('Waiting for signal', { timeout: 15_000 });
    // Since the UX review's P0-5: when it was pressed, and that it sends by itself while NavCom is open.
    await expect(held).toContainText('sends by itself');

    // Some minutes on the platform, then the train comes up into signal.
    await page.waitForTimeout(3_000);
    await page.evaluate(() => {
      (window as unknown as { __navcomRefuse: boolean }).__navcomRefuse = false;
      window.dispatchEvent(new Event('online'));
    });
    await expect(held).toHaveCount(0, { timeout: 15_000 });
    const routines = await page.evaluate(() =>
      ((window as never as { __navcomPublished?: { kind: number; created_at: number; tags: string[][] }[] }).__navcomPublished ?? [])
        .filter((e) => e.kind === 20910 && e.tags.some((t) => t[0] === 't' && t[1] === 'routine'))
        .map((e) => e.created_at)
    );
    expect(routines.length, 'the held check-in was never sent again').toBeGreaterThanOrEqual(2);
    // The one that got out is stamped when it was pressed, not three seconds later.
    expect(routines[routines.length - 1]!).toBeLessThanOrEqual(pressed + 1);
  });
});

test.describe('no relay takes a question in a crowd that took the data', () => {
  test('offers it as a text to the operator’s own person, in their words, sent only by their tap', async ({ page }) => {
    await seedDevice(page, {
      callsign: 'Kite',
      contact: SAM,
      watchtower: { pubkey: getPublicKey(generateSecretKey()), relays: ['wss://fake.relay'], holders: [me] },
      relayEvents: [],
      refusePublish: true
    });
    await open(page, '/terminal/query/');
    await page.locator('#q').fill('Is the drop-in on 30th open? Two of us.');
    await page.getByRole('button', { name: /^ask$/i }).click();
    const text = page.locator('[data-text-it]');
    await expect(text).toHaveText('Text it to Sam', { timeout: 15_000 });
    const href = (await text.getAttribute('href'))!;
    expect(href).toMatch(/^sms:/);
    expect(decodeURIComponent(href)).toContain('Is the drop-in on 30th open? Two of us.');

    // The same for an Assist, saying how soon.
    await open(page, '/terminal/assist/');
    await page.locator('label.choice', { hasText: 'Now' }).click();
    await page.locator('#a').fill('Second pair of hands, Herald Sq');
    await page.getByRole('button', { name: /assist — now/i }).click();
    await expect(page.locator('[data-text-it]')).toHaveText('Text it to Sam', { timeout: 15_000 });
    expect(decodeURIComponent((await page.locator('[data-text-it]').getAttribute('href'))!)).toContain('Assist, now: Second pair of hands, Herald Sq');
  });
});

test.describe('making a profile, as a newcomer sees it (the live walk, 2026-11-04)', () => {
  test('Setup’s rows say they open, the name hint fits, and Status says No watch, never Dark', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await blankDevice(page);
    await open(page, '/terminal/setup/');
    // Both rows that open carry the mark every disclosure here does.
    for (const row of ['[data-person-open]', '[data-watch-open]']) {
      const mark = await page.locator(row).evaluate((el) => getComputedStyle(el, '::after').content);
      expect(mark, `${row} does not say it opens`).toBe('"▸"');
    }
    await expect(page.locator('#callsign')).toHaveAttribute('placeholder', 'any name you like');
    await page.locator('#callsign').fill('Nightjar');
    await page.getByRole('button', { name: /create profile/i }).click();
    await open(page, '/terminal/');
    const watch = page.locator('[data-capability] [data-slot="watch"]');
    await expect(watch).toContainText('No watch');
    await expect(watch).not.toContainText(/dark/i);
  });
});
