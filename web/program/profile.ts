/**
 * Persona cards, and the device each one runs at.
 *
 * Shared by instrument M (`m.spec.ts`) and the W driver (`drive.mjs`), so a card means the same
 * phone to both. Imported by Node directly (type stripping), so: explicit `.ts` extensions, and
 * nothing that is not erasable (no enums, no parameter properties).
 *
 * The cards are `cards.json`, written beside this file. Until it exists, `cards.stub.json` stands
 * in, and every result says which file it came from, so a stub run is never read as a panel run.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Browser, BrowserContext, BrowserContextOptions, CDPSession, Page } from '@playwright/test';

export type Network = 'wifi' | '0.8mbps' | '128kbps' | 'offline' | 'flapping';

export interface Card {
  id: string;
  name: string;
  kind: 'operator' | 'absent' | 'adversary' | 'role';
  quote: string;
  requires: string;
  /**
   * The phone the card runs at. Null for a card that is never driven: the Absent Party is represented
   * by an advocate, never role-played, and the Log Reviewer cannot be an agent.
   */
  device: {
    viewport: { width: number; height: number };
    dpr: number;
    mobile: boolean;
    touch: boolean;
    /** Chromium's CPU throttling rate: 1 is this machine, 6 the design point. */
    cpu: number;
    network: Network;
  } | null;
  context: string[];
  tests_on_maps: string[];
  abandons_when: string[];
  watch_holder: boolean;
  simulated_as_user: boolean;
}

/**
 * What each network value is, in Chromium's terms.
 *
 * `0.8mbps` is the budget's design point (docs/delivery.md: 0.8 Mbps, 6× CPU), at the latency and
 * upload `distress-before-hydration.spec.ts` already uses for it, so the two harnesses agree.
 * `128kbps` is an EDGE-class cell. `offline` is a *returning* visit with no signal: a first visit
 * with no network has nothing to measure. `flapping` drops the signal every `PROGRAM_FLAP_S`
 * seconds (20 by default), as in a tunnel.
 */
export const NETWORKS: Record<Network, { latency: number; down: number; up: number } | null> = {
  wifi: null,
  '0.8mbps': { latency: 150, down: 800_000 / 8, up: 400_000 / 8 },
  '128kbps': { latency: 400, down: 128_000 / 8, up: 64_000 / 8 },
  offline: null,
  flapping: null
};

const HERE = fileURLToPath(new URL('./', import.meta.url));

/** The cards, from `cards.json`, or the two-card stub until it exists. */
export function loadCards(): { cards: Card[]; source: string } {
  const real = `${HERE}cards.json`;
  const source = existsSync(real) ? real : `${HERE}cards.stub.json`;
  const cards = JSON.parse(readFileSync(source, 'utf8')) as Card[];
  for (const c of cards) checkCard(c, source);
  return { cards, source: source.endsWith('cards.json') ? 'cards.json' : 'cards.stub.json' };
}

/** A malformed card fails here, by name, rather than as a strange device three steps later. */
function checkCard(c: Card, source: string): void {
  const d = c?.device;
  const bad =
    !c?.id ? 'no id'
    : d === null ? null
    : !d ? 'no device (null for a card that is never driven)'
    : !(d.viewport?.width > 0 && d.viewport?.height > 0) ? 'device.viewport'
    : !(d.dpr > 0) ? 'device.dpr'
    : !(d.cpu >= 1) ? 'device.cpu (1 or more)'
    : !(d.network in NETWORKS) ? `device.network (${Object.keys(NETWORKS).join(', ')})`
    : null;
  if (bad) throw new Error(`card ${c?.id ?? '?'} in ${source}: ${bad}`);
}

/** A card with a device, so one that can be driven. */
export type Driven = Card & { device: NonNullable<Card['device']> };

export function cardById(id: string): Driven {
  const { cards, source } = loadCards();
  const card = cards.find((c) => c.id === id);
  if (!card) throw new Error(`no card "${id}" in ${source}; there are: ${cards.map((c) => c.id).join(', ')}`);
  if (!card.device) throw new Error(`card "${id}" has no device: it is never driven (${card.kind}); probe it through its advocate or by hand`);
  return card as Driven;
}

/** The cards that can be driven, which is every card with a device. */
export const drivable = (cards: Card[]) => cards.filter((c): c is Driven => c.device !== null);

/** A phone's user agent for mobile cards, so the app takes the path a phone takes. */
const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 11; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Mobile Safari/537.36';

export function contextOptions(card: Driven, extra: BrowserContextOptions = {}): BrowserContextOptions {
  const d = card.device;
  return {
    viewport: { ...d.viewport },
    deviceScaleFactor: d.dpr,
    isMobile: d.mobile,
    hasTouch: d.touch,
    ...(d.mobile ? { userAgent: MOBILE_UA } : {}),
    ...extra
  };
}

/** One context at the card's device, with its CDP session, its throttling not yet applied. */
export async function newCardContext(
  browser: Browser,
  card: Driven,
  extra: BrowserContextOptions = {}
): Promise<{ context: BrowserContext; page: Page; cdp: CDPSession }> {
  const context = await browser.newContext(contextOptions(card, extra));
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  return { context, page, cdp };
}

/**
 * How a throttled network is made.
 *
 * - `link` (the default): one shared downlink at the card's rate, modelled in the harness. Every
 *   response, the page's and its service worker's alike, waits the card's latency, then shares the
 *   link equally with whatever else is in flight (processor sharing, as TCP flows roughly do), and is
 *   handed to the browser whole when its last byte would have arrived.
 * - `cdp`: Chromium's own emulation on the page's target, as the audit's M4 and
 *   `distress-before-hydration.spec.ts` measured. **It does not reach the service worker**: on a first
 *   visit the worker precached about 5 MB at 20 MB/s beside a page held to 100 kB/s (the first M
 *   run, 2026-12-22), so a cold load measured this way is optimistic. Kept for comparison with M4.
 *
 * Every result reports `throttle_reach`, the fastest large download by each party against the card's
 * downlink, so a run whose shaping leaked says so itself.
 */
export type Shaper = 'link' | 'cdp';

/** A shared downlink: each transfer waits the latency, then shares the rate with every other in flight. */
class Link {
  private active = new Set<{ left: number; done: () => void }>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private last = 0;
  private readonly rate: number;
  constructor(rate: number) {
    this.rate = rate;
  }

  carry(bytes: number): Promise<void> {
    return new Promise((done) => {
      this.active.add({ left: Math.max(1, bytes), done });
      if (this.timer) return;
      this.last = Date.now();
      this.timer = setInterval(() => this.tick(), 20);
    });
  }

  private tick(): void {
    const now = Date.now();
    let budget = ((now - this.last) / 1000) * this.rate;
    this.last = now;
    while (budget > 0.5 && this.active.size > 0) {
      const share = budget / this.active.size;
      for (const t of [...this.active]) {
        const take = Math.min(share, t.left);
        t.left -= take;
        budget -= take;
        if (t.left <= 0.5) {
          this.active.delete(t);
          t.done();
        }
      }
    }
    if (this.active.size === 0 && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const t of this.active) t.done();
    this.active.clear();
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The card's CPU and network, applied to one context. Returns a stop for the flapping timer and link.
 *
 * Applied after a scenario's setup, so what is measured is opening the screen, not signing on.
 */
export async function applyThrottle(
  context: BrowserContext,
  cdp: CDPSession,
  card: Driven,
  shaper: Shaper = (process.env['PROGRAM_SHAPER'] as Shaper | undefined) ?? 'link'
): Promise<{ stop: () => void; flips: { at: number; offline: boolean }[]; shaper: Shaper | null }> {
  const d = card.device;
  const flips: { at: number; offline: boolean }[] = [];
  if (d.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: d.cpu });
  const n = NETWORKS[d.network];
  let link: Link | null = null;
  if (n && shaper === 'cdp') {
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: n.latency,
      downloadThroughput: n.down,
      uploadThroughput: n.up
    });
  } else if (n) {
    const shared = new Link(n.down);
    link = shared;
    await context.route(/^https?:/, async (route) => {
      let response;
      try {
        // Redirects are the browser's to follow, so its address moves as it would.
        response = await route.fetch({ maxRedirects: 0 });
      } catch {
        return route.continue().catch(() => {});
      }
      const body = await response.body().catch(() => Buffer.alloc(0));
      const headerBytes = Object.entries(response.headers()).reduce((sum, [k, v]) => sum + k.length + v.length + 4, 0);
      await sleep(n.latency);
      await shared.carry(body.length + headerBytes);
      await route.fulfill({ response, body }).catch(() => {});
    });
  }
  if (d.network === 'offline') await context.setOffline(true);
  let timer: ReturnType<typeof setInterval> | null = null;
  if (d.network === 'flapping') {
    const every = Number(process.env['PROGRAM_FLAP_S'] ?? 20) * 1000;
    let off = false;
    const t0 = Date.now();
    timer = setInterval(() => {
      off = !off;
      flips.push({ at: Date.now() - t0, offline: off });
      void context.setOffline(off).catch(() => {});
    }, every);
  }
  return {
    flips,
    shaper: n ? shaper : null,
    stop: () => {
      if (timer) clearInterval(timer);
      link?.stop();
    }
  };
}

/** Back to this machine's own speed, for the harness's own work after a measurement. */
export async function releaseThrottle(cdp: CDPSession): Promise<void> {
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }).catch(() => {});
}
