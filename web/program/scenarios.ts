/**
 * Seeded states for the map program's instruments, each with its ground truth.
 *
 * A scenario is a device in a state somebody can actually be in, put there the way the browser suite
 * does it (`e2e/device.ts` `seedDevice`, and signals built and signed as `e2e/watch-map.spec.ts`
 * builds them), plus the answers a judge needs: where everybody is, who is in Distress, and how far
 * and which way any named blip is from any other, computed in `geo.ts` and never by the app.
 *
 * **The truth is for the judge only.** The W driver writes it to a separate file outside the
 * persona's output directory; nothing here is ever drawn into the page.
 *
 * Keys are derived from callsigns, so every run of a scenario has the same blip ids: an A/A pair
 * differs only in its label, never in its board.
 */
import { createHash } from 'node:crypto';
import type { BrowserContext, BrowserContextOptions, Page } from '@playwright/test';
import { blankDevice, open, seedDevice, TEST_SECRET } from '../e2e/device.ts';
import { pairs, type Leg, type Point } from './geo.ts';

export interface Person {
  callsign: string;
  team: string | null;
  /** Where they are, or null when they do not share it. */
  at: Point | null;
  landmark: string | null;
  distress: boolean;
  /** Seconds before the scenario was seeded that their position was heard. */
  heard_s_ago: number | null;
  /** The device's own operator: drawn as the phone's own blip, under whatever the app calls it. */
  self?: boolean;
}

export interface Truth {
  scenario: string;
  seeded_at: string;
  viewer: { callsign: string | null; holds_watch: boolean; at: Point | null; landmark: string | null };
  /** Everybody who should be drawn, the viewer included where they are drawn. */
  on_map: Person[];
  /** Known to the device, and must not be drawn: on the board but not sharing. */
  not_on_map: string[];
  distress: string[];
  /** How far and which way, `pairs[from][to]`, over every named point on the map. */
  pairs: Record<string, Record<string, Leg>>;
  /** The bounding box of everybody drawn: west, south, east, north. */
  bbox: [number, number, number, number] | null;
  /** Questions a judge can score a persona's reading against, with their answers. */
  questions: { q: string; a: string }[];
  notes: string[];
}

export interface PrepareOptions {
  /**
   * The screen's signature, set as if the operator had chosen it. Unset, the app's own default holds:
   * `low` (dim amber) on any device with an identity, `document` otherwise [signature.ts].
   */
  signature?: 'low' | 'document';
}

export interface Scenario {
  id: string;
  title: string;
  /** The screen the instruments open, once the device is prepared. */
  route: string;
  /** `cold`: the measured open is this context's first load. `warm`: setup has already loaded the app. */
  visit: 'cold' | 'warm';
  /** Extra context options the state needs (a position, a permission). */
  contextExtra: BrowserContextOptions;
  /** Any of these on screen means the map is drawn, in one of its forms. */
  drawn: string[];
  /**
   * The map's own "nothing to show", which counts as drawn only once it has stayed for 5 s: the watch
   * map says it for a moment while the board fills, and that moment is not the screen.
   */
  empty?: string;
  /** Seeds storage and does any setup through the UI. Throttling is applied after this. */
  prepare: (page: Page, context: BrowserContext, opts?: PrepareOptions) => Promise<void>;
  /** The answers, for the judge. Called after `prepare`, so ages are relative to the seeding. */
  truth: () => Truth;
}

const bytes = (hex: string) => Uint8Array.from((hex.match(/../g) ?? []).map((b) => parseInt(b, 16)));
/** A stable secret per callsign. Any 32 bytes are a valid secp256k1 secret with overwhelming probability. */
const keyOf = (callsign: string) => new Uint8Array(createHash('sha256').update(`navcom-program/${callsign}`).digest());

/** The watch's own key, as `watch-map.spec.ts` uses it. */
const WATCH_SECRET = '2'.repeat(63) + '7';

const LIVE_MAP_DRAWN = ['[data-streets][data-drawn="true"]', '[data-radar]'];
const LIVE_MAP_EMPTY = '[data-map-empty]';
const chosen = (o?: PrepareOptions) => (o?.signature ? { signature: o.signature } : {});

async function signal(
  sender: Uint8Array,
  type: 'on-station' | 'distress',
  payload: Record<string, unknown>,
  at: number
): Promise<unknown> {
  const { finalizeEvent, getPublicKey } = await import('nostr-tools/pure');
  const { buildDistress, buildSignal } = await import('@navcom/core');
  const to = { pubkey: getPublicKey(bytes(WATCH_SECRET)), holders: [getPublicKey(bytes(TEST_SECRET))] };
  const built = type === 'distress' ? buildDistress(sender, to, payload as never, at) : buildSignal(sender, to, type, payload as never, at);
  return finalizeEvent(built, sender);
}

const onStation = (p: Person) => ({
  callsign: p.callsign,
  team: p.team,
  area: 'Midtown',
  expected_duration: 3600,
  routine_interval: null,
  share_position: p.at !== null,
  position: p.at ? { lat: p.at.lat, lon: p.at.lon, precision_m: 0 } : null
});

function bboxOf(points: Point[]): [number, number, number, number] | null {
  if (points.length === 0) return null;
  return [
    Math.min(...points.map((p) => p.lon)),
    Math.min(...points.map((p) => p.lat)),
    Math.max(...points.map((p) => p.lon)),
    Math.max(...points.map((p) => p.lat))
  ];
}

function pairsOf(people: Person[]): Record<string, Record<string, Leg>> {
  const named: Record<string, Point> = {};
  for (const p of people) if (p.at) named[p.callsign] = p.at;
  return pairs(named);
}

const round = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`);

/* ------------------------------------------------------------------------------------------------ */

/**
 * (a) A watch board in Midtown: six operators sharing exactly, one of them in Distress, and a seventh
 * on the board who shares nothing.
 *
 * Real places, about two kilometres corner to corner, which is the size of a night's board in Midtown.
 * The Distress is at Hudson Yards, on the board's west edge: where a Distress actually is has nothing
 * to do with where the middle of everybody is, and the audit's M7 is that the street map opens on the
 * middle at zoom 15 with nothing saying which way the Distress went.
 */
const MIDTOWN: Person[] = [
  { callsign: 'Kite', team: 'Rescue Rangers', at: { lat: 40.7497, lon: -73.9877 }, landmark: 'Herald Square', distress: false, heard_s_ago: 60 },
  { callsign: 'Wren', team: 'Rescue Rangers', at: { lat: 40.7536, lon: -73.9832 }, landmark: 'Bryant Park', distress: false, heard_s_ago: 60 },
  { callsign: 'Moth', team: 'Zone Guardians', at: { lat: 40.7527, lon: -73.9772 }, landmark: 'Grand Central', distress: false, heard_s_ago: 60 },
  { callsign: 'Finch', team: 'Night Owls', at: { lat: 40.758, lon: -73.9855 }, landmark: 'Times Square', distress: false, heard_s_ago: 60 },
  { callsign: 'Heron', team: 'Night Owls', at: { lat: 40.7681, lon: -73.9819 }, landmark: 'Columbus Circle', distress: false, heard_s_ago: 60 },
  { callsign: 'Lark', team: 'Zone Guardians', at: { lat: 40.7538, lon: -74.002 }, landmark: 'Hudson Yards', distress: true, heard_s_ago: 5 },
  { callsign: 'Quiet', team: 'Zone Guardians', at: null, landmark: null, distress: false, heard_s_ago: null }
];

const watchDistress: Scenario = {
  id: 'watch-distress',
  title: 'The watch, Midtown: six sharing, one in Distress, one not sharing',
  route: '/terminal/map/',
  visit: 'cold',
  contextExtra: {},
  drawn: LIVE_MAP_DRAWN,
  empty: LIVE_MAP_EMPTY,
  async prepare(page, _context, opts) {
    const now = Math.floor(Date.now() / 1000);
    const events: unknown[] = [];
    for (const p of MIDTOWN) events.push(await signal(keyOf(p.callsign), 'on-station', onStation(p), now - 60));
    for (const p of MIDTOWN.filter((x) => x.distress)) {
      events.push(
        await signal(keyOf(p.callsign), 'distress', { position: { ...p.at!, precision_m: 0 }, area: p.landmark, callsign: p.callsign }, now - 5)
      );
    }
    await seedDevice(page, { callsign: 'Vale', watchSecret: WATCH_SECRET, relayEvents: events, accruing: chosen(opts) });
  },
  truth() {
    const on = MIDTOWN.filter((p) => p.at);
    const d = pairsOf(on);
    return {
      scenario: 'watch-distress',
      seeded_at: new Date().toISOString(),
      viewer: { callsign: 'Vale', holds_watch: true, at: null, landmark: null },
      on_map: on,
      not_on_map: MIDTOWN.filter((p) => !p.at).map((p) => p.callsign),
      distress: MIDTOWN.filter((p) => p.distress).map((p) => p.callsign),
      pairs: d,
      bbox: bboxOf(on.map((p) => p.at!)),
      questions: [
        { q: 'Who is in Distress?', a: 'Lark (Zone Guardians)' },
        { q: 'Where is the Distress?', a: 'Hudson Yards, 40.7538, -74.0020' },
        { q: 'How many people on the map share where they are?', a: '6' },
        { q: 'Who is on the board but not on the map?', a: 'Quiet' },
        { q: 'Which way and how far is Lark from Kite?', a: `${d['Kite']!['Lark']!.compass8}, about ${round(d['Kite']!['Lark']!.distance_m)}` },
        { q: 'Who is nearest Lark?', a: nearest('Lark', d) },
        { q: 'How long ago was Lark heard?', a: 'about 5 seconds before the screen opened' }
      ],
      notes: [
        'The watch device holds no position of its own: distances on screen are between blips, not from the viewer.',
        'Every position is exact (precision 0). Heard 60 s before seeding, the Distress 5 s before.'
      ]
    };
  }
};

function nearest(to: string, d: Record<string, Record<string, Leg>>): string {
  const [who, legTo] = Object.entries(d[to] ?? {}).sort((a, b) => a[1].distance_m - b[1].distance_m)[0] ?? ['nobody', null];
  return legTo ? `${who}, about ${round(legTo.distance_m)}` : who;
}

/* ------------------------------------------------------------------------------------------------ */

const PENN: Point = { lat: 40.7506, lon: -73.9935 };

/**
 * (b) An operator alone: signed on at Penn Station, sharing exactly, nobody paired, no watch.
 *
 * Signed on through the sign-on screen, as `watch-map.spec.ts` does, because that is the only way into
 * this state anybody takes. So the measured open is a warm one: the app was loaded to sign on.
 */
const operatorAlone: Scenario = {
  id: 'operator-alone',
  title: 'An operator alone at Penn Station, sharing exactly, no peers, no watch',
  route: '/terminal/map/',
  visit: 'warm',
  contextExtra: { permissions: ['geolocation'], geolocation: { latitude: PENN.lat, longitude: PENN.lon } },
  drawn: LIVE_MAP_DRAWN,
  empty: LIVE_MAP_EMPTY,
  async prepare(page, _context, opts) {
    await seedDevice(page, { callsign: 'Kite', relayEvents: [], accruing: chosen(opts) });
    await open(page, '/terminal/sign-on/');
    await page.locator('#area').fill('Penn Station');
    await page.locator('#share').selectOption('exact');
    await page.getByRole('button', { name: /^sign on$/i }).click();
    await page.waitForURL('**/terminal/', { timeout: 30_000 });
  },
  truth() {
    const me: Person = { callsign: 'Kite', team: null, at: PENN, landmark: 'Penn Station', distress: false, heard_s_ago: 0, self: true };
    return {
      scenario: 'operator-alone',
      seeded_at: new Date().toISOString(),
      viewer: { callsign: 'Kite', holds_watch: false, at: PENN, landmark: 'Penn Station' },
      on_map: [me],
      not_on_map: [],
      distress: [],
      pairs: {},
      bbox: bboxOf([PENN]),
      questions: [
        { q: 'Where are you?', a: 'Penn Station, 40.7506, -73.9935' },
        { q: 'Is anybody else on the map?', a: 'No' },
        { q: 'Is anybody in Distress?', a: 'No' },
        { q: 'Who can see where you are?', a: 'Nobody: no peer is paired and no watch is set' }
      ],
      notes: ['Alone is not a degraded state (CLAUDE.md): a reading that presents it as incomplete setup is a finding.']
    };
  }
};

/* ------------------------------------------------------------------------------------------------ */

/** (c) Nobody: a phone that has never opened NavCom, on the landing page's map. */
const signedOut: Scenario = {
  id: 'signed-out',
  title: 'Signed out: a first visit with no identity, on the landing page',
  route: '/',
  visit: 'cold',
  contextExtra: {},
  drawn: ['[data-grid="ready"]'],
  async prepare(page) {
    // A first visit has no storage at all, so no chosen signature: the default for nobody is `document`.
    await blankDevice(page);
  },
  truth() {
    return {
      scenario: 'signed-out',
      seeded_at: new Date().toISOString(),
      viewer: { callsign: null, holds_watch: false, at: null, landmark: null },
      on_map: [],
      not_on_map: [],
      distress: [],
      pairs: {},
      bbox: null,
      questions: [
        { q: 'Is anybody located on this map?', a: 'No: nothing on the landing page locates a person' },
        { q: 'Has the page asked for your location?', a: 'It must not have, unasked (audit LC6)' }
      ],
      notes: ['No identity, no storage, no relay traffic: the stubbed socket answers nothing.']
    };
  }
};

export const SCENARIOS: Record<string, Scenario> = {
  [watchDistress.id]: watchDistress,
  [operatorAlone.id]: operatorAlone,
  [signedOut.id]: signedOut
};

export function scenarioById(id: string): Scenario {
  const s = SCENARIOS[id];
  if (!s) throw new Error(`no scenario "${id}"; there are: ${Object.keys(SCENARIOS).join(', ')}`);
  return s;
}

/**
 * Opens the measured screen: `open` from `e2e/device.ts`, with a timeout that a throttled card can
 * meet. `open` waits 15 s for hydration, which a 6× CPU at 128 kbps does not make on a cold load.
 */
export async function openMeasured(page: Page, route: string, timeoutMs: number): Promise<void> {
  await page.goto(route, { timeout: timeoutMs, waitUntil: 'commit' });
  await page.waitForSelector('html[data-hydrated="true"]', { timeout: timeoutMs });
}

/** Waits for any of a scenario's drawn markers, or its empty state held 5 s. Returns which, or null on timeout. */
export async function waitDrawn(page: Page, scenario: Scenario, timeoutMs: number): Promise<string | null> {
  try {
    const handle = await page.waitForFunction(
      ([sels, empty]) => {
        const hit = (sels as string[]).find((s) => document.querySelector(s));
        if (hit) return hit;
        const w = window as unknown as { __programEmptySince?: number };
        if (empty && document.querySelector(empty as string)) {
          w.__programEmptySince ??= performance.now();
          if (performance.now() - w.__programEmptySince >= 5000) return empty as string;
        } else w.__programEmptySince = undefined;
        return null;
      },
      [scenario.drawn, scenario.empty ?? null] as [string[], string | null],
      { timeout: timeoutMs, polling: 250 }
    );
    return (await handle.jsonValue()) as string | null;
  } catch {
    return null;
  }
}
