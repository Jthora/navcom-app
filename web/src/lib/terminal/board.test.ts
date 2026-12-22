/**
 * The board a watch reads during an incident.
 *
 * The watch's address is handed to every operator, so anybody holding it can put something
 * here — the same open door the escalation executor has. What matters is that the one signal
 * that means somebody is hurt cannot be buried by the rest.
 */

import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import type { Event } from 'nostr-tools/core';
import type { Filter } from 'nostr-tools/filter';
import {
  KIND_RESPONSE,
  KIND_WATCH_STATE,
  buildSignal,
  buildDistress,
  buildWatchStateEvent,
  newSecretKey,
  noticeSaidAt,
  open,
  publicKeyOf,
  readRetirement,
  RetirementError,
  type ResponsePayload
} from '@navcom/core';
import { finalizeEvent, getPublicKey } from 'nostr-tools/pure';

const watch = newSecretKey();
const watchPub = publicKeyOf(watch);

vi.mock('./identity', () => ({
  loadIdentity: () => ({ secretKey: watch, pubkey: watchPub, callsign: 'Watch' })
}));
vi.mock('./config', () => ({ loadConfig: () => ({ watchtower: watchPub, relays: watchList }) }));
vi.mock('./watch-key', () => ({ watchKey: () => watch, watchPubkey: () => watchPub }));
vi.mock('./relays', () => ({ relays: () => watchList, watchRelays: () => watchList }));
vi.mock('./pq.svelte', () => ({ kemKeys: () => ({}), publishOwnKey: () => {}, pq: { known: {} } }));
/** This phone's clock against the site's, as `measured-clock.ts` hands it over: nothing measured unless a test says. */
const clock = vi.hoisted(() => ({ offset: null as number | null }));
vi.mock('./measured-clock', async () => {
  const { eventClock, stampNow, stampOffset } = await import('@navcom/core');
  return {
    measuredClock: {
      offset: () => clock.offset,
      current: () => clock.offset,
      now: () => stampNow(clock.offset),
      stamp: (at: number) => at + stampOffset(clock.offset),
      moment: (at?: number) => at ?? Math.floor(Date.now() / 1000),
      event: (stamped?: number) => eventClock({ offset: stamped ?? stampOffset(clock.offset), measured: clock.offset, wallMs: Date.now() }),
      read: async () => {}
    }
  };
});

/** The watch's relays, as Setup last saved them. A holder can change them mid-shift. */
let watchList = ['wss://r'];
/** Whether relays accept anything. A watch on a phone is offline as often as an operator. */
let relaysUp = true;
/** Relays that refuse what is published to them, while the rest take it. */
let refusing = new Set<string>();
/**
 * Where set, every relay keeps strfry's time rules, its clock this many seconds ahead of this phone's:
 * an ephemeral event more than 60 s behind it is refused, and anything more than 900 s ahead.
 */
let strfryAhead: number | null = null;
function strfry(e: Pick<Event, 'kind' | 'created_at'>): string | null {
  const now = Math.floor(Date.now() / 1000) + (strfryAhead ?? 0);
  if (e.kind >= 20_000 && e.kind < 30_000 && e.created_at < now - 60) return 'invalid: ephemeral event expired';
  if (e.created_at > now + 900) return 'invalid: created_at too late';
  return null;
}
/** What a relay took, where it keeps strfry's rules. */
const took: Event[] = [];
/** Everything the board published, in order, with the relay it was offered to. */
const published: { url: string; event: Event }[] = [];

/**
 * How a relay treats a subscription: answers it, refuses it with a `CLOSED` the way a relay
 * asking for AUTH does, takes it and says nothing, or answers it and ends it 50 ms later — a
 * relay in a crash loop, or a proxy that kills sockets.
 */
type Treatment = 'answer' | 'refuse' | 'silent' | 'flap';
/**
 * While set, publishes are held here instead of settling, so a test can act while one is out and
 * then decide how it ends.
 */
let holding: { url: string; event: Event; settle: (ok: boolean) => void }[] | null = null;
let treatment = new Map<string, Treatment>();
/** What a relay serves to a new subscription before its end-of-stored-events. */
let stored = new Map<string, Event[]>();

type Handlers = { onevent: (e: Event) => void; oneose?: () => void; onclose?: (r: unknown) => void };
type Sub = { url: string; filters: Filter[]; h: Handlers; open: boolean };
/** Every subscription opened, in order. */
const subs: Sub[] = [];
/**
 * Opens and closes, as they happened. Which relays were opened and closed is checked here; their
 * order is not, because this stand-in answers at once and the app's pool does not.
 */
const order: string[] = [];

const matches = (f: Filter, e: Event) =>
  (!f.kinds || f.kinds.includes(e.kind)) &&
  (!f.authors || f.authors.includes(e.pubkey)) &&
  (!f['#p'] || e.tags.some((t) => t[0] === 'p' && f['#p']!.includes(t[1]!)));

/**
 * One relay's subscription, the way nostr-tools reports it through `subscribeMany`: an answer is
 * an end-of-stored-events, and a refusal is an end-of-answer and a close in the same moment.
 * This stand-in honours filters, so a subscription on the wrong relay hears nothing.
 */
function subscribe(url: string, filters: Filter[], h: Handlers) {
  const sub: Sub = { url, filters, h, open: true };
  subs.push(sub);
  order.push(`open ${url}`);
  const how = treatment.get(url) ?? 'answer';
  queueMicrotask(() => {
    if (!sub.open) return;
    if (how === 'answer' || how === 'flap') {
      for (const e of stored.get(url) ?? []) if (filters.some((f) => matches(f, e))) h.onevent(e);
      h.oneose?.();
      if (how === 'flap') {
        setTimeout(() => {
          if (!sub.open) return;
          sub.open = false;
          h.onclose?.([{ url, reason: 'error: subscription ended' }]);
        }, 50);
      }
    } else if (how === 'refuse') {
      sub.open = false;
      h.oneose?.();
      h.onclose?.([{ url, reason: 'auth-required: members only' }]);
    }
  });
  return {
    close: () => {
      if (sub.open) order.push(`close ${url}`);
      sub.open = false;
    }
  };
}

vi.mock('./pool', () => ({
  pool: () => ({
    subscribeMany: (urls: string[], filter: Filter, h: Handlers) => subscribe(urls[0]!, [filter], h),
    /*
     * The board uses `subscribeMap`, because `subscribeMany` takes one filter and the board
     * needs two — passing an array to it was the defect that let a corrupted `#p` filter go
     * unnoticed for weeks. The real proof still lives in `e2e/real-relay.spec.ts`, against a
     * relay that honours filters.
     */
    subscribeMap: (requests: { url: string; filter: Filter }[], h: Handlers) =>
      subscribe(requests[0]!.url, requests.map((r) => r.filter), h),
    publish: (urls: string[], event: Event) =>
      urls.map((url) => {
        published.push({ url, event });
        if (holding) {
          const held = holding;
          return new Promise((resolve, reject) =>
            held.push({ url, event, settle: (ok) => (ok ? resolve('ok') : reject(new Error('publish timed out'))) })
          );
        }
        if (strfryAhead !== null && relaysUp && !refusing.has(url)) {
          const why = strfry(event);
          if (why) return Promise.reject(new Error(why));
          took.push(event);
        }
        return relaysUp && !refusing.has(url) ? Promise.resolve('ok') : Promise.reject(new Error('blocked: no'));
      })
  })
}));

/** An event arriving on a relay, to whichever open subscriptions there it matches. */
function deliver(event: Event, url = 'wss://r'): void {
  for (const s of [...subs]) if (s.open && s.url === url && s.filters.some((f) => matches(f, event))) s.h.onevent(event);
}

/** A relay ending every subscription this phone has open on it, as a dropped connection does. */
function dropAll(url: string): void {
  for (const s of [...subs]) {
    if (!s.open || s.url !== url) continue;
    s.open = false;
    s.h.onclose?.([{ url, reason: 'relay connection closed' }]);
  }
}

/** Whether something on this relay is listening for Distress addressed to this watch. */
const listeningOn = (url: string) =>
  subs.some((s) => s.open && s.url === url && s.filters.some((f) => f.kinds?.includes(20911)));

/** Lets the stand-in's answers, and the board's reading of them, land. */
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

/**
 * A fresh module per test.
 *
 * The board is module-level `$state` and deliberately has no reset — it expires on its own
 * and nothing persists it [C27]. That is right for the product and means a test must not
 * inherit the previous one's traffic.
 */
let board: typeof import('./board.svelte').board;
/** How long a relay must keep answering before the holder's claim is renewed there. */
let HEARD_FOR = 0;
/** How long a Distress card takes attempts with none heard. */
let DISTRESS_JOINS = 0;

const T = 1_800_000_000;
const to = { pubkey: watchPub, holders: [watchPub] };

/** Signed the way a relay would deliver it — the builders return unsigned templates. */
const query = (i: number): Event => {
  const sender = newSecretKey();
  return finalizeEvent(buildSignal(sender, to, 'query', { text: `q${i}`, area: 'north' }, T + i), sender);
};

const onStation = (who: Uint8Array, at: number): Event =>
  finalizeEvent(
    buildSignal(who, to, 'on-station', {
      callsign: 'Raven', area: 'north side', expected_duration: 7200,
      routine_interval: null, share_position: false, position: null
    }, at),
    who
  );

const withTeam = (who: Uint8Array, at: number, callsign: string, team: unknown): Event =>
  finalizeEvent(
    buildSignal(who, to, 'on-station', {
      callsign, team, area: 'Midtown', expected_duration: 7200,
      routine_interval: null, share_position: false, position: null
    } as never, at),
    who
  );

const stoodDown = (who: Uint8Array, at: number): Event =>
  finalizeEvent(buildSignal(who, to, 'stood-down', {}, at), who);

const distress = (): Event => {
  const sender = newSecretKey();
  return finalizeEvent(
    buildDistress(sender, to, { position: null, area: 'north side' }, T + 99_999),
    sender
  );
};

beforeEach(async () => {
  clock.offset = null;
  watchList = ['wss://r'];
  relaysUp = true;
  refusing = new Set();
  strfryAhead = null;
  took.length = 0;
  treatment = new Map();
  stored = new Map();
  holding = null;
  published.length = 0;
  subs.length = 0;
  order.length = 0;
  vi.resetModules();
  ({ board, HEARD_FOR_MS: HEARD_FOR, DISTRESS_JOINS_FOR_SECONDS: DISTRESS_JOINS } = await import('./board.svelte'));
  board.start();
  await settle();
});

afterEach(() => {
  // Nothing from one test's listener retries into the next one's relays.
  board.forget();
  vi.useRealTimers();
});


/*
 * These process tens of thousands of real events, which takes seconds rather than
 * milliseconds — that is the point of them, and it is not a cost worth optimising away.
 *
 * With vitest's 5s default they sat close enough to the limit that a **busy machine failed
 * them**, which is the worst place for a flaky test to live: they are the two anti-flooding
 * properties, so an intermittent red trains somebody to re-run rather than to look, and a
 * shared CI runner is exactly where it fires [`audit-tests.md` 9.S].
 */
describe('a Distress arriving after a flood of routine traffic', () => {
  it('is not buried underneath it', () => {
    // `20911` is a separate kind precisely so a client can prioritise it independently of
    // routine traffic. The board flattened it into one queue sorted by arrival, coloured red
    // and otherwise equal — so a hundred queries arriving first put it a hundred rows down
    // the screen a watch reads when somebody is in trouble.
    for (let i = 0; i < 150; i++) deliver(query(i));
    deliver(distress());

    expect(board.distress).toHaveLength(1);
    expect(board.waiting.every((w) => w.type !== 'distress')).toBe(true);
  });

  it('is still admitted when the routine board is completely full', () => {
    // Routine traffic is dropped once the board is full. A Distress must never be one of
    // the things dropped to make room for a query.
    for (let i = 0; i < 400; i++) deliver(query(i));
    expect(board.routineDropped).toBe(true);

    deliver(distress());
    expect(board.distress).toHaveLength(1);
  });

  it('keeps the routine board usable rather than holding everything', () => {
    for (let i = 0; i < 400; i++) deliver(query(i));
    expect(board.waiting.length).toBeLessThanOrEqual(200);
  });

  it('says routine traffic is being dropped, rather than dropping it quietly', () => {
    for (let i = 0; i < 400; i++) deliver(query(i));
    expect(board.routineDropped).toBe(true);
    expect(board.distressDropped).toBe(false);
  });

  it('leaves an ordinary night alone', () => {
    for (let i = 0; i < 5; i++) deliver(query(i));
    deliver(distress());
    expect(board.waiting).toHaveLength(5);
    expect(board.distress).toHaveLength(1);
    expect(board.routineDropped).toBe(false);
  });
}, { timeout: 30_000 });

describe('a watch whose publishes do not land', () => {
  it('does not report standing down when the world still sees it on station', async () => {
    // This is what standDown exists to prevent, stated two lines above it: watch state is
    // replaceable, so going quiet leaves the previous state on the relay and every operator
    // reading it believes a human is watching. A Dark that fails to publish IS that — and
    // it is worse than never standing down, because the heartbeat that kept refreshing has
    // just been cleared, so nothing retries and nothing expires it soon.
    await board.takeWatch();
    expect(board.onStation).toBe(true);

    relaysUp = false;
    await board.standDown();
    expect(board.onStation).toBe(false);
    expect(board.stillAdvertised).toBe(true);
  });

  it('says nobody can see a watch that never announced itself', async () => {
    // Being on station is a claim made to other people. A holder whose screen says "On
    // station" while nothing was published is covering nobody and does not know it.
    relaysUp = false;
    await board.takeWatch();
    expect(board.unannounced).toBe(true);
  });

  it('is quiet when taking the watch actually worked', async () => {
    await board.takeWatch();
    expect(board.unannounced).toBe(false);
    expect(board.stillAdvertised).toBe(false);
  });

  it('keeps an unsent answer on the board instead of clearing it', async () => {
    // The result was discarded, so an answer that reached no relay still cleared the item:
    // the watch believed they had replied and the operator got nothing.
    deliver(query(1));
    const item = board.waiting[0]!;

    relaysUp = false;
    expect(await board.answer(item, 'the shelter on 8th')).toBe(false);
    expect(board.waiting.map((w) => w.id)).toContain(item.id);
  });

  it('clears it once the answer has actually gone', async () => {
    deliver(query(1));
    const item = board.waiting[0]!;
    expect(await board.answer(item, 'the shelter on 8th')).toBe(true);
    expect(board.waiting.map((w) => w.id)).not.toContain(item.id);
  });

  it('never clears a Distress, even on a successful acknowledgement', async () => {
    // Acknowledging is telling them somebody is awake, not that it is over. Only a human
    // ending it clears one [invariant 2].
    deliver(distress());
    const item = board.distress[0]!;
    expect(await board.answer(item, 'awake, on my way')).toBe(true);
    expect(board.distress.map((w) => w.id)).toContain(item.id);
  });
});

describe('several teams on one watch (2026-11-02)', () => {
  it('keeps the team each sign-on gave, as one line, and none where none was given', () => {
    const owl = newSecretKey();
    const kite = newSecretKey();
    const wren = newSecretKey();
    deliver(withTeam(owl, T, 'Owl', '  Zone\nGuardians '));
    deliver(withTeam(kite, T, 'Kite', 'Rescue Rangers'));
    deliver(withTeam(wren, T, 'Wren', 7));
    const byName = Object.fromEntries(board.entries.map((e) => [e.callsign, e.team ?? null]));
    expect(byName).toEqual({ Owl: 'Zone Guardians', Kite: 'Rescue Rangers', Wren: null });
    expect(board.teamFor(getPublicKey(kite))).toBe('Rescue Rangers');
    expect(board.teamFor(getPublicKey(wren))).toBeNull();
  });

  it('keeps the build each sign-on named, and none where it named none', () => {
    const [kite, owl] = [newSecretKey(), newSecretKey()];
    deliver(finalizeEvent(buildSignal(kite, to, 'on-station', {
      callsign: 'Kite', area: 'Midtown', expected_duration: 7200, routine_interval: null, share_position: false, position: null,
      build: 'abc1234', built_at: '2026-11-02T20:00:00Z'
    } as never, T), kite));
    deliver(withTeam(owl, T, 'Owl', undefined));
    const byName = Object.fromEntries(board.entries.map((e) => [e.callsign, [e.build ?? null, e.built_at ?? null]]));
    expect(byName).toEqual({ Kite: ['abc1234', '2026-11-02T20:00:00Z'], Owl: [null, null] });
  });

  it('follows a sign-on that changes team', () => {
    const owl = newSecretKey();
    deliver(withTeam(owl, T, 'Owl', 'Zone Guardians'));
    deliver(withTeam(owl, T + 60, 'Owl', 'Rescue Rangers'));
    expect(board.entries.map((e) => e.team)).toEqual(['Rescue Rangers']);
  });
});

describe('a question from somebody on the board', () => {
  const ask = (who: Uint8Array, at: number) => finalizeEvent(buildSignal(who, to, 'query', { text: 'bed tonight', area: 'north' }, at), who);

  it('is shown under the name they signed on with, not a piece of their key', () => {
    const raven = newSecretKey();
    deliver(onStation(raven, T));
    deliver(ask(raven, T + 60));
    expect(board.waiting.map((w) => w.callsign)).toEqual(['Raven']);
  });

  it('takes their name once their sign-on is heard, when the question came first', () => {
    const raven = newSecretKey();
    deliver(ask(raven, T + 60));
    expect(board.waiting[0]!.callsign).toBe(getPublicKey(raven).slice(0, 8));
    deliver(onStation(raven, T));
    expect(board.waiting.map((w) => w.callsign)).toEqual(['Raven']);
  });
});

describe('an Assist passed on, heard back from the relay', () => {
  it('does not mark anybody else’s Distress answered, or take their question off the board', async () => {
    const raven = newSecretKey();
    const kite = newSecretKey();
    const owl = newSecretKey();
    deliver(onStation(raven, T));
    deliver(finalizeEvent(buildDistress(raven, to, { position: null, area: 'north side' }, T + 10), raven));
    deliver(onStation(kite, T));
    deliver(finalizeEvent(buildSignal(kite, to, 'query', { text: 'bed tonight', area: 'north' }, T + 20), kite));
    deliver(onStation(owl, T));
    deliver(finalizeEvent(buildSignal(owl, to, 'assist', { urgency: 'now', area: 'north' }, T + 30), owl));

    const assist = board.waiting.find((w) => w.type === 'assist')!;
    published.length = 0;
    // To Kite alone: Raven is in Distress, and an offer of somebody else's is not for them.
    expect(await board.passOn(assist, 'Owl asks for someone near north, now.')).toHaveLength(1);
    const passed = published.filter((x) => x.event.kind === KIND_RESPONSE).map((x) => x.event);
    expect(passed.map((e) => e.tags.find((t) => t[0] === 'p')?.[1])).toEqual([getPublicKey(kite)]);
    // Each passed-on comes back from the relay, as the board's own subscription hears it.
    for (const p of published.filter((x) => x.event.kind === KIND_RESPONSE)) deliver(p.event);

    expect(board.distress.map((w) => w.answered ?? false)).toEqual([false]);
    expect(board.waiting.map((w) => w.type).sort()).toEqual(['assist', 'query']);
  });
});

describe('an Assist passed on to whom the holder chose (2026-11-02)', () => {
  it('reaches only those, and never the asker or anybody in Distress among them', async () => {
    const [owl, kite, jay, raven] = [newSecretKey(), newSecretKey(), newSecretKey(), newSecretKey()];
    deliver(withTeam(owl, T, 'Owl', 'Zone Guardians'));
    deliver(withTeam(kite, T, 'Kite', 'Rescue Rangers'));
    deliver(withTeam(jay, T, 'Jay', 'Rescue Rangers'));
    deliver(withTeam(raven, T, 'Raven', 'Rescue Rangers'));
    deliver(finalizeEvent(buildDistress(raven, to, { position: null, area: 'Midtown' }, T + 10), raven));
    deliver(finalizeEvent(buildSignal(owl, to, 'assist', { urgency: 'now', area: 'Midtown' }, T + 20), owl));
    const assist = board.waiting.find((w) => w.type === 'assist')!;
    const chosen = [owl, kite, raven].map((k) => getPublicKey(k));
    expect(await board.passOn(assist, 'Owl asks for someone, now.', chosen)).toEqual(['Kite']);
  });
});

describe('asking somebody past their time to check in, heard back from the relay', () => {
  it('names their sign-on, so a question they are still waiting on stays on the board', async () => {
    const kite = newSecretKey();
    deliver(finalizeEvent(buildSignal(kite, to, 'on-station', {
      callsign: 'Kite', area: 'north', expected_duration: 60, routine_interval: null, share_position: false, position: null
    }, T), kite));
    const ask = finalizeEvent(buildSignal(kite, to, 'query', { text: 'bed tonight', area: 'north' }, T + 20), kite);
    deliver(ask);
    published.length = 0;
    expect(await board.askToCheckIn(getPublicKey(kite))).toBe(true);
    const sent = published.filter((x) => x.event.kind === KIND_RESPONSE).map((x) => x.event);
    expect(sent.map((e) => e.tags.find((t) => t[0] === 'e')?.[1])).not.toContain(ask.id);
    for (const e of sent) deliver(e);
    expect(board.waiting.map((w) => w.id)).toEqual([ask.id]);
  });
});

describe('a Distress reaching a board that never heard its sender sign on', () => {
  it('is named, with its team, from what it carries', () => {
    const raven = newSecretKey();
    deliver(finalizeEvent(buildDistress(raven, to, { position: null, area: 'Bryant Park', callsign: 'Raven', team: 'Zone  Guardians' }, T + 5), raven));
    expect(board.distress.map((w) => w.callsign)).toEqual(['Raven']);
    expect(board.teamFor(getPublicKey(raven))).toBe('Zone Guardians');
  });

  it('is still a Distress with neither', () => {
    deliver(distress());
    expect(board.distress).toHaveLength(1);
  });
});

describe('telling the people out what is happening (2026-11-02)', () => {
  it('reaches everybody on the board, or the teams chosen, each naming their sign-on', async () => {
    const [owl, kite, wren] = [newSecretKey(), newSecretKey(), newSecretKey()];
    const owlOn = withTeam(owl, T, 'Owl', 'Zone Guardians');
    const kiteOn = withTeam(kite, T, 'Kite', 'Rescue Rangers');
    deliver(owlOn);
    deliver(kiteOn);
    deliver(withTeam(wren, T, 'Wren', undefined));
    const question = finalizeEvent(buildSignal(kite, to, 'query', { text: 'bed tonight', area: 'north' }, T + 20), kite);
    deliver(question);

    published.length = 0;
    expect((await board.tellOut('Police line across 8th Ave at 33rd.')).sort()).toEqual(['Kite', 'Owl', 'Wren']);
    expect(board.told?.to.sort()).toEqual(['Kite', 'Owl', 'Wren']);
    // Tonight's record says who was told, and never the words.
    const { night } = await import('./watch-night.svelte');
    expect(night.entries.at(-1)?.what).toMatch(/^Told everyone out: /);
    expect(night.entries.map((e) => e.what).join(' ')).not.toContain('8th Ave');
    const sent = published.filter((p) => p.event.kind === KIND_RESPONSE).map((p) => p.event);
    const named = (e: Event) => e.tags.find((t) => t[0] === 'e')?.[1];
    expect(sent.map(named)).not.toContain(question.id);
    expect(sent.map(named)).toContain(kiteOn.id);
    // Heard back, it answers nothing: Kite's question is still waiting.
    for (const e of sent) deliver(e);
    expect(board.waiting.map((w) => w.id)).toEqual([question.id]);

    published.length = 0;
    expect(await board.tellOut('Crowd thinning on 7th Ave.', ['rescue rangers'])).toEqual(['Kite']);
  });

  it('stands: told again once to anybody heard from afterwards, saying when it was first said, and cleared the same way', async () => {
    const [owl, kite] = [newSecretKey(), newSecretKey()];
    deliver(withTeam(owl, T, 'Owl', 'Zone Guardians'));
    await board.tellOut('Police line across 8th Ave at 33rd.');
    const first = board.told!.at;
    // Kite signs on afterwards, and checks in twice: told once.
    published.length = 0;
    deliver(withTeam(kite, T + 60, 'Kite', 'Rescue Rangers'));
    deliver(finalizeEvent(buildSignal(kite, to, 'routine', {}, T + 120), kite));
    deliver(finalizeEvent(buildSignal(kite, to, 'routine', {}, T + 180), kite));
    await new Promise((r) => setTimeout(r, 20));
    const again = published.filter((p) => p.event.kind === KIND_RESPONSE && p.event.tags.some((t) => t[0] === 'p' && t[1] === getPublicKey(kite)));
    expect(new Set(again.map((p) => p.event.id)).size).toBe(1);
    // A new notice, signed when it went, saying when it was first said.
    expect(again[0]!.event.created_at).toBeGreaterThanOrEqual(first);
    expect(open<ResponsePayload>(kite, watchPub, again[0]!.event.content).said_at).toBe(board.told!.stamp);

    expect(await board.clearNotice()).toBe(true);
    expect(board.told?.text).toBeNull();
  });

  it('sends nothing with no words', async () => {
    deliver(withTeam(newSecretKey(), T, 'Owl', 'Zone Guardians'));
    published.length = 0;
    expect(await board.tellOut('   ')).toEqual([]);
    expect(published).toHaveLength(0);
  });
});

describe('state changes arriving out of order', () => {
  it('does not let a replayed stand-down take somebody off the board', () => {
    // The presence store already guards this and says why — out-of-order delivery is normal
    // on relays. The board, which is the watch's picture of who is out, did not: a stale
    // stand-down removed an operator who was actually out, and the watch stopped seeing them.
    const raven = newSecretKey();
    deliver(stoodDown(raven, T));
    deliver(onStation(raven, T + 3600));
    expect(board.entries).toHaveLength(1);

    deliver(stoodDown(raven, T + 60));
    expect(board.entries).toHaveLength(1);
  });

  it('does not let a replayed sign-on put somebody back who has gone home', () => {
    // The other direction, and the reason the timestamp is remembered after the entry is
    // deleted rather than read off it.
    const raven = newSecretKey();
    deliver(onStation(raven, T));
    deliver(stoodDown(raven, T + 3600));
    expect(board.entries).toHaveLength(0);

    deliver(onStation(raven, T + 60));
    expect(board.entries).toHaveLength(0);
  });

  it('still follows a genuine stand-down', () => {
    const raven = newSecretKey();
    deliver(onStation(raven, T));
    deliver(stoodDown(raven, T + 3600));
    expect(board.entries).toHaveLength(0);
  });

  it('orders the queue by when we received it, not when they say they sent it', () => {
    // Sorted oldest first because those people have waited longest — and ordered by the
    // sender's own created_at, anything backdated went straight to the top of the queue.
    deliver(query(1));
    const backdated = (() => {
      const sender = newSecretKey();
      return finalizeEvent(
        buildSignal(sender, to, 'query', { text: 'jumped the queue', area: 'north' }, T - 999_999),
        sender
      );
    })();
    deliver(backdated);

    expect(board.waiting.map((w) => w.text)).toEqual(['q1', 'jumped the queue']);
  });
});

/** The watch's own state, as a relay serves it. */
const advertisedState = (holder: string, at: number): Event =>
  finalizeEvent(
    buildWatchStateEvent(
      { state: 'station', holder, holder_kind: 'human', oncall: [], since: at, agent_health: 'down', last_drill: null, now: at },
      at
    ),
    watch
  );
const states = () =>
  published.filter((p) => p.event.kind === KIND_WATCH_STATE).map((p) => JSON.parse(p.event.content).state as string);

describe('a watch held while its screen is closed [audit: relay paths]', () => {
  it('still hears a Distress after the holder leaves the Watch screen', async () => {
    await board.takeWatch();
    board.stop();
    deliver(distress());
    expect(board.distress, 'the holder is announced on station and heard nothing').toHaveLength(1);
  });

  it('goes quiet when forgotten: nothing heard, nothing announced, nothing sent', async () => {
    vi.useFakeTimers();
    try {
      await board.takeWatch();
      const before = published.length;
      board.forget();
      deliver(distress());
      vi.advanceTimersByTime(600_000);
      expect(board.onStation).toBe(false);
      expect(board.distress).toHaveLength(0);
      expect(published.length, 'a forgotten watch went on announcing its holder').toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the watch’s own state, from relays that disagree [audit: relay paths]', () => {
  it('lets a stand-down say Dark when a lagging relay still serves an older holder', async () => {
    const now = Math.floor(Date.now() / 1000);
    await board.takeWatch();
    deliver(advertisedState('Watch', now));
    deliver(advertisedState('Raven', now - 180));
    await board.standDown();
    expect(states().at(-1), 'an older Station from one relay stopped the stand-down').toBe('dark');
  });
});

describe('the watch’s own state, stamped on this phone’s measured clock', () => {
  const signed = () => published.filter((p) => p.event.kind === KIND_WATCH_STATE).map((p) => p.event);

  it('a holder three minutes slow claims the watch at the measured time, and a stand-down after it is later still', async () => {
    // On its own clock its Station sat three minutes behind a Dark another holder signed a minute
    // ago, and a relay keeping the newest kept the Dark: every operator read nobody watching.
    clock.offset = 179;
    const before = Math.floor(Date.now() / 1000);
    await board.takeWatch();
    const station = signed().at(-1)!;
    expect(JSON.parse(station.content).state).toBe('station');
    expect(station.created_at).toBeGreaterThanOrEqual(before + 179);
    // Never further than was measured.
    expect(station.created_at).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 179);
    await board.standDown();
    const dark = signed().at(-1)!;
    expect(JSON.parse(dark.content).state).toBe('dark');
    expect(dark.created_at).toBeGreaterThan(station.created_at);
  });

  /*
   * One clock inside the event (S2 S-6): `since` was this phone's own clock beside a measured stamp, so
   * a holder measured ten minutes fast said they had been on station ten minutes longer than they had.
   */
  it.each([179, -600])('a holder measured %s s off says when they came on station on the clock it stamps', async (offset) => {
    clock.offset = offset;
    await board.takeWatch();
    const station = signed().at(-1)!;
    const since = JSON.parse(station.content).since as number;
    expect(station.created_at - since).toBeGreaterThanOrEqual(0);
    expect(station.created_at - since).toBeLessThanOrEqual(2);
  });

  it.each([20, null])('a holder whose offset reads %s claims it on the phone’s own clock', async (offset) => {
    clock.offset = offset;
    const before = Math.floor(Date.now() / 1000);
    await board.takeWatch();
    const station = signed().at(-1)!;
    expect(station.created_at).toBeGreaterThanOrEqual(before);
    expect(station.created_at).toBeLessThanOrEqual(Math.floor(Date.now() / 1000));
  });
});

describe('what the watch sends the people out, from a holder whose phone is 90 s slow', () => {
  /**
   * Whether a relay running strfry's defaults, its clock 90 s ahead of this phone's, takes it: a
   * `20912` is ephemeral, and one stamped more than 60 s behind its clock is refused.
   */
  const taken = (e: Event) => e.created_at >= Math.floor(Date.now() / 1000) + 90 - 60;
  const responses = () => published.filter((p) => p.event.kind === KIND_RESPONSE).map((p) => p.event);
  const kite = newSecretKey();
  const kitePub = getPublicKey(kite);
  const out = () =>
    deliver(
      finalizeEvent(
        buildSignal(kite, to, 'on-station', {
          callsign: 'Kite', area: 'north', expected_duration: 60, routine_interval: null, share_position: false, position: null
        }, T),
        kite
      )
    );

  it('an answer: refused on the phone’s own clock, taken once its offset is measured, and moved no further', async () => {
    const ask = () => finalizeEvent(buildSignal(kite, to, 'query', { text: 'bed tonight', area: 'north' }, T + 20), kite);
    deliver(ask());
    expect(await board.answer(board.waiting[0]!, 'St Mark’s, till 11')).toBe(true);
    expect(taken(responses().at(-1)!), 'the failure this fixes did not happen without it').toBe(false);

    clock.offset = 89;
    deliver(ask());
    const before = Math.floor(Date.now() / 1000);
    expect(await board.answer(board.waiting.at(-1)!, 'St Mark’s, till 11')).toBe(true);
    const sent = responses().at(-1)!;
    expect(taken(sent)).toBe(true);
    expect(sent.created_at).toBeGreaterThanOrEqual(before + 89);
    expect(sent.created_at).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 89);
  });

  it('an answer to a Distress is taken', async () => {
    clock.offset = 89;
    deliver(finalizeEvent(buildDistress(kite, to, { position: null, area: 'north' }, T + 5), kite));
    expect(await board.answer(board.distress[0]!, 'on my way')).toBe(true);
    expect(taken(responses().at(-1)!)).toBe(true);
  });

  it('asking somebody past their time to check in is taken', async () => {
    clock.offset = 89;
    out();
    published.length = 0;
    expect(await board.askToCheckIn(kitePub)).toBe(true);
    expect(responses()).toHaveLength(1);
    expect(taken(responses()[0]!)).toBe(true);
  });

  it('an Assist passed on is taken', async () => {
    clock.offset = 89;
    out();
    const owl = newSecretKey();
    deliver(finalizeEvent(buildSignal(owl, to, 'assist', { urgency: 'now', area: 'north' }, T + 30), owl));
    published.length = 0;
    expect(await board.passOn(board.waiting.find((w) => w.type === 'assist')!, 'Owl asks for someone, now.')).toEqual(['Kite']);
    expect(responses().every(taken)).toBe(true);
  });

  it('what the watch told everybody is taken, told again on a new stamp that says when it was first said, and its time on screen stays on this phone’s clock', async () => {
    clock.offset = 89;
    const before = Math.floor(Date.now() / 1000);
    out();
    published.length = 0;
    expect(await board.tellOut('Police line across 8th Ave at 33rd.')).toEqual(['Kite']);
    const told = responses()[0]!;
    expect(taken(told)).toBe(true);
    // The screen reads it against this phone's clock: never minutes into its future.
    expect(board.told!.at).toBeGreaterThanOrEqual(before);
    expect(board.told!.at).toBeLessThanOrEqual(Math.floor(Date.now() / 1000));
    expect(told.created_at).toBe(board.told!.at + 89);

    // Somebody signing on later is told it on a stamp of its own, measured, that says when it was first said.
    const owl = newSecretKey();
    deliver(withTeam(owl, T + 60, 'Owl', undefined));
    await new Promise((r) => setTimeout(r, 20));
    const again = responses().filter((e) => e.tags.some((t) => t[0] === 'p' && t[1] === getPublicKey(owl)));
    expect(again).toHaveLength(1);
    expect(taken(again[0]!)).toBe(true);
    expect(again[0]!.created_at).toBeGreaterThanOrEqual(told.created_at);
    expect(open<ResponsePayload>(owl, watchPub, again[0]!.content).said_at).toBe(told.created_at);

    published.length = 0;
    expect(await board.clearNotice()).toBe(true);
    expect(responses().length).toBeGreaterThan(0);
    for (const e of responses()) {
      expect(taken(e)).toBe(true);
      expect(e.created_at, 'the clearing is not later than what it clears').toBeGreaterThan(told.created_at);
    }
  });
});

describe('what the watch told everybody, told again five minutes later (decided 2026-12-22)', () => {
  /*
   * A notice stands until it is cleared or replaced, so the watch tells it again to whoever it hears
   * from afterwards: somebody who was in a dead zone, or signed on after it. It went on the stamp it was
   * first said on, and a relay running strfry refuses an ephemeral event more than 60 s behind its
   * clock, so every one told it again more than a minute later was told nothing.
   */
  const T0 = Math.floor(Date.now() / 1000);
  const toWhom = (who: Uint8Array) =>
    published.filter((p) => p.event.kind === KIND_RESPONSE && p.event.tags.some((t) => t[0] === 'p' && t[1] === getPublicKey(who))).map((p) => p.event);
  const later = async (seconds: number) => {
    vi.setSystemTime((T0 + seconds) * 1000);
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T0 * 1000);
  });

  it.each([
    ['a phone on time', null, 0],
    ['a phone 90 s slow, measured', 89, 90]
  ] as const)('from %s: a new notice, stamped when it goes, taken, and saying when it was first said', async (_who, offset, ahead) => {
    clock.offset = offset;
    strfryAhead = ahead;
    const owl = newSecretKey();
    deliver(withTeam(owl, T, 'Owl', 'Zone Guardians'));
    expect(await board.tellOut('Police line across 8th Ave at 33rd.')).toEqual(['Owl']);
    const first = toWhom(owl)[0]!;
    expect(took).toContain(first);

    await later(300);
    const kite = newSecretKey();
    deliver(withTeam(kite, T + 60, 'Kite', 'Rescue Rangers'));
    await new Promise((r) => setTimeout(r, 20));
    const again = toWhom(kite);
    expect(again).toHaveLength(1);
    // The failure this fixes: on the stamp it was first said on, the relay refuses it.
    expect(strfry({ kind: KIND_RESPONSE, created_at: first.created_at }), 'the failure did not happen without the fix').toBe(
      'invalid: ephemeral event expired'
    );
    expect(took, 'a relay keeping strfry’s rules refused it').toContain(again[0]);
    expect(again[0]!.created_at).toBe(T0 + 300 + (offset ?? 0));
    const inside = open<ResponsePayload>(kite, watchPub, again[0]!.content);
    expect(inside).toMatchObject({ type: 'notice', text: 'Police line across 8th Ave at 33rd.', said_at: first.created_at });
    // Read as it was said, never as five minutes newer.
    expect(noticeSaidAt(inside, again[0]!.created_at)).toBe(first.created_at);
    // The first, as everybody else was sent it, carries none.
    expect(open<ResponsePayload>(owl, watchPub, first.content).said_at).toBeUndefined();
  });

  it('a clearing told again is a new clearing, taken, saying when it was cleared, and later than what it clears', async () => {
    strfryAhead = 0;
    const owl = newSecretKey();
    deliver(withTeam(owl, T, 'Owl', undefined));
    await board.tellOut('Road closed at Gull Point.');
    const said = toWhom(owl)[0]!;
    await later(60);
    expect(await board.clearNotice()).toBe(true);
    const cleared = toWhom(owl).at(-1)!;
    expect(cleared.created_at).toBeGreaterThan(said.created_at);

    await later(400);
    const kite = newSecretKey();
    deliver(withTeam(kite, T + 60, 'Kite', undefined));
    await new Promise((r) => setTimeout(r, 20));
    const again = toWhom(kite);
    expect(again).toHaveLength(1);
    expect(took).toContain(again[0]);
    const inside = open<ResponsePayload>(kite, watchPub, again[0]!.content);
    expect(inside.text).toBeNull();
    expect(inside.said_at).toBe(cleared.created_at);
  });

  it('a clearing is later than what it clears on the stamp, even where a measurement landed between them', async () => {
    // Measured 89 s slow when it was said; the measurement dropped (the clock was set) before it was cleared.
    clock.offset = 89;
    const owl = newSecretKey();
    deliver(withTeam(owl, T, 'Owl', undefined));
    await board.tellOut('Road closed at Gull Point.');
    const said = toWhom(owl)[0]!;
    clock.offset = null;
    await later(10);
    expect(await board.clearNotice()).toBe(true);
    const cleared = toWhom(owl).at(-1)!;
    // On the stamp alone it would read older than the notice, and every phone holding it would keep it.
    expect(cleared.created_at, 'the clearing reads older than what it clears').toBeGreaterThan(said.created_at);
  });

  it('is told again once, however many times they are heard from', async () => {
    strfryAhead = 0;
    const owl = newSecretKey();
    deliver(withTeam(owl, T, 'Owl', undefined));
    await board.tellOut('Police line across 8th Ave at 33rd.');
    await later(300);
    const kite = newSecretKey();
    deliver(withTeam(kite, T + 60, 'Kite', undefined));
    await later(400);
    deliver(finalizeEvent(buildSignal(kite, to, 'routine', {}, T + 120), kite));
    await new Promise((r) => setTimeout(r, 20));
    expect(toWhom(kite)).toHaveLength(1);
  });
});

describe('retiring the watch key, from a holder whose phone is 90 s slow (the fix-e follow-up, 2026-12-22)', () => {
  /*
   * The watch state is one replaceable event under a key every holder shares, and a relay keeps the
   * newest of it. The retirement was the one state this phone signed on its own clock: 89 s behind the
   * Station it had beaten on the measured clock a minute before, so a relay kept the Station, and every
   * operator under the old key went on reading somebody on station there.
   */
  const states = () => published.filter((p) => p.event.kind === KIND_WATCH_STATE).map((p) => p.event);
  /** What a relay keeping the newest replaceable event serves: the newest stamp, the lowest id on a tie (NIP-01). */
  const kept = () =>
    states().reduce((a, b) => (b.created_at > a.created_at || (b.created_at === a.created_at && b.id < a.id) ? b : a));
  const WHY = 'Owl left the squad; new code from me tonight.';

  it('is stamped on the measured clock, later than its own Station, and is what a relay keeps', async () => {
    clock.offset = 89;
    strfryAhead = 90;
    await board.takeWatch();
    const station = states().at(-1)!;
    expect(JSON.parse(station.content).state).toBe('station');
    const before = Math.floor(Date.now() / 1000);
    // The failure this fixes: on the phone's own clock it is older than the Station the relay holds.
    expect(before, 'the failure did not happen without the fix').toBeLessThan(station.created_at);

    board.stop();
    expect(await board.retire(WHY)).toBe(true);
    const retirement = states().at(-1)!;
    expect(readRetirement(retirement, watchPub, [watchPub])).toMatchObject({ by: 'Watch', reason: WHY });
    expect(retirement.created_at).toBeGreaterThan(station.created_at);
    expect(retirement.created_at).toBeGreaterThanOrEqual(before + 89);
    // Never further than was measured, but for the second that puts it after the Station.
    expect(retirement.created_at).toBeLessThanOrEqual(Math.max(Math.floor(Date.now() / 1000) + 89, station.created_at + 1));
    expect(took, 'a relay keeping strfry’s rules refused it').toContain(retirement);
    expect(kept().id, 'a relay keeping the newest kept the Station over it').toBe(retirement.id);
    // One clock inside one event: the holder's statement and `since` say the same time as the stamp.
    const content = JSON.parse(retirement.content) as { since: number; retired: Event };
    expect(content.since).toBe(retirement.created_at);
    expect(content.retired.created_at).toBe(retirement.created_at);
  });

  it.each([20, null])('from a holder whose offset reads %s, is stamped on the phone’s own clock', async (offset) => {
    clock.offset = offset;
    const before = Math.floor(Date.now() / 1000);
    expect(await board.retire(WHY)).toBe(true);
    const retirement = states().at(-1)!;
    expect(retirement.created_at).toBeGreaterThanOrEqual(before);
    expect(retirement.created_at).toBeLessThanOrEqual(Math.floor(Date.now() / 1000));
  });

  it('is later than its own Station even where the measurement went away between them', async () => {
    clock.offset = 89;
    await board.takeWatch();
    const station = states().at(-1)!;
    // The clock was set, or the phone slept: no measurement holds now.
    clock.offset = null;
    board.stop();
    expect(await board.retire(WHY)).toBe(true);
    expect(states().at(-1)!.created_at).toBeGreaterThan(station.created_at);
    expect(kept().id).toBe(states().at(-1)!.id);
  });

  it('says so when no relay took it', async () => {
    relaysUp = false;
    expect(await board.retire(WHY)).toBe(false);
  });

  it('sends nothing for a reason it will not carry', async () => {
    const before = published.length;
    // By its words: the board's core is its own module instance here, so not by `instanceof`.
    await expect(board.retire('   ')).rejects.toThrow(new RetirementError('Say why, in your own words: operators are shown it.').message);
    expect(published).toHaveLength(before);
  });
});

/** The relays each Station claim the board published was offered to, in order. */
const stations = () =>
  published
    .filter((p) => p.event.kind === KIND_WATCH_STATE && JSON.parse(p.event.content).state === 'station')
    .map((p) => p.url);
const acks = () => published.filter((p) => p.event.kind === KIND_RESPONSE).map((p) => p.url);

describe('a holder who changes relays while on station [review: relay paths]', () => {
  /*
   * Only the watch was compared, so the listener stayed on the relays the watch was taken on for
   * the whole shift, while the beat announced the holder on the new ones. Operators who had moved
   * read On station, and nothing on this phone heard their Distress.
   */
  it('hears a Distress on the new relay once back on the Watch screen', async () => {
    await board.takeWatch();
    watchList = ['wss://b'];
    // Setup, then back to Watch: the screen closes and opens again.
    board.stop();
    board.start();
    await settle();
    deliver(distress(), 'wss://b');
    expect(board.distress, 'announced on the new relay and deaf on it').toHaveLength(1);
    expect(listeningOn('wss://r'), 'still listening where the watch no longer is').toBe(false);
  });

  it('follows it on the beat, for a holder who never goes back to the Watch screen', async () => {
    vi.useFakeTimers();
    await board.takeWatch();
    watchList = ['wss://b'];
    await vi.advanceTimersByTimeAsync(120_000);
    await settle();
    deliver(distress(), 'wss://b');
    expect(board.distress).toHaveLength(1);
    // Announced there once it has kept hearing there, and not before.
    expect(stations()).toEqual(['wss://r']);
    await vi.advanceTimersByTimeAsync(HEARD_FOR);
    expect(stations().at(-1)).toBe('wss://b');
  });

  it('moves the listener to the new relay and lets go of the old one', async () => {
    // Which goes first is not claimed: on the app's pool a new relay is asked only once its
    // connection is up, and a dropped one is let go at once (subscribe-relays.test.ts).
    await board.takeWatch();
    watchList = ['wss://b'];
    order.length = 0;
    board.start();
    expect([...order].sort()).toEqual(['close wss://r', 'open wss://b']);
  });

  it('leaves the subscription on a relay both lists share alone', async () => {
    watchList = ['wss://r', 'wss://b'];
    await board.takeWatch();
    order.length = 0;
    watchList = ['wss://r', 'wss://c'];
    board.start();
    expect([...order].sort()).toEqual(['close wss://b', 'open wss://c']);
  });
});

describe('a relay that leaves the list of a watch this phone holds (decided 2026-10-07)', () => {
  /*
   * The board followed the change and let the old relay go, and nothing told it anything: its copy
   * of this holder's Station went on reading On station for up to five minutes to operators there,
   * while nothing on this phone heard a Distress sent there.
   */
  const darks = () =>
    published.filter((p) => p.event.kind === KIND_WATCH_STATE && JSON.parse(p.event.content).state === 'dark');
  const signed = () => published.filter((p) => p.event.kind === KIND_WATCH_STATE).map((p) => p.event);

  it('is told Dark once, signed by the watch, and no relay still on the list is', async () => {
    vi.useFakeTimers();
    watchList = ['wss://r', 'wss://b', 'wss://c'];
    board.start();
    await settle();
    await board.takeWatch();
    expect(stations().sort(), 'the take reached every relay: nothing was tested').toEqual(['wss://b', 'wss://c', 'wss://r']);

    watchList = ['wss://b', 'wss://c'];
    board.start();
    await settle();
    expect(darks().map((p) => p.url), 'the relay that left was never told').toEqual(['wss://r']);
    const dark = darks()[0]!.event;
    expect(dark.pubkey, 'signed by something other than the watch').toBe(watchPub);
    expect(JSON.parse(dark.content).holder).toBeNull();
    expect(board.onStation, 'telling an old relay Dark stood this holder down').toBe(true);

    // The next screen, and the next beats: said once, never again, and the holder still announced
    // where this phone hears.
    board.start();
    const before = stations().length;
    await vi.advanceTimersByTimeAsync(3 * 120_000);
    expect(darks().map((p) => p.url)).toEqual(['wss://r']);
    expect(stations().length, 'the beat stopped: nothing was tested').toBeGreaterThan(before);
    expect(stations().slice(before)).not.toContain('wss://r');
  });

  it('is told on the beat, for a holder who changed relays on another screen', async () => {
    vi.useFakeTimers();
    watchList = ['wss://r', 'wss://b'];
    board.start();
    await settle();
    await board.takeWatch();
    watchList = ['wss://b'];
    await vi.advanceTimersByTimeAsync(120_000);
    expect(darks().map((p) => p.url)).toEqual(['wss://r']);
  });

  it('is stamped later than every state this phone has signed, inside the same second', async () => {
    // Replaceable events from one second are settled by id, so a Dark sharing the take's second
    // would leave the Station standing on that relay half the time.
    vi.useFakeTimers();
    vi.setSystemTime(new Date(T * 1000 + 100));
    watchList = ['wss://r', 'wss://b'];
    board.start();
    await vi.advanceTimersByTimeAsync(0);
    await board.takeWatch();
    watchList = ['wss://b'];
    board.start();
    await vi.advanceTimersByTimeAsync(0);
    const dark = darks()[0]?.event;
    expect(dark, 'never told').toBeDefined();
    const others = signed().filter((e) => e.id !== dark!.id);
    expect(others.length).toBeGreaterThan(0);
    expect(dark!.created_at).toBeGreaterThan(Math.max(...others.map((e) => e.created_at)));
  });

  it('is not told again after refusing it', async () => {
    vi.useFakeTimers();
    watchList = ['wss://r', 'wss://b'];
    board.start();
    await settle();
    await board.takeWatch();
    refusing = new Set(['wss://r']);
    watchList = ['wss://b'];
    board.start();
    await settle();
    expect(darks().map((p) => p.url)).toEqual(['wss://r']);
    await vi.advanceTimersByTimeAsync(3 * 120_000);
    expect(darks().map((p) => p.url), 'a Dark retried at a relay nobody here hears on any more').toEqual(['wss://r']);
  });

  it('is told nothing by a phone that is not holding the watch', async () => {
    // A member listening to the board was never announced anywhere, and owes no relay a Dark.
    watchList = ['wss://r', 'wss://b'];
    board.start();
    await settle();
    watchList = ['wss://b'];
    board.start();
    await settle();
    expect(signed()).toEqual([]);
  });

  it('is told nothing when it left before this phone took the watch', async () => {
    // The take follows the list first, while nobody here holds the watch: this phone never told the
    // old relay a human was there, and a Dark there could land on whoever holds the watch on it.
    watchList = ['wss://r', 'wss://b'];
    board.start();
    await settle();
    watchList = ['wss://b'];
    await board.takeWatch();
    await settle();
    expect(darks()).toEqual([]);
    expect(stations()).toEqual(['wss://b']);
  });

  it('is told nothing after a stand-down', async () => {
    watchList = ['wss://r', 'wss://b'];
    board.start();
    await settle();
    await board.takeWatch();
    await board.standDown();
    const after = published.length;
    watchList = ['wss://b'];
    board.start();
    await settle();
    expect(published.slice(after), 'a holder who stood down went on speaking for the watch').toEqual([]);
  });

  it('is told by the stand-down, when the holder stands down before the board has followed the change', async () => {
    // Saved without it on another screen, the next beat up to two minutes off, and the holder stands
    // down here. The handover check read that relay, and Dark went everywhere but there; a later take
    // follows the list before it counts as on station, so nothing ever told it [review: hold decisions].
    watchList = ['wss://r', 'wss://b'];
    board.start();
    await settle();
    await board.takeWatch();
    expect(stations().sort(), 'the take reached every relay: nothing was tested').toEqual(['wss://b', 'wss://r']);

    watchList = ['wss://b'];
    await board.standDown();
    expect(darks().map((p) => p.url).sort(), 'a relay left saying a human is on station').toEqual(['wss://b', 'wss://r']);
    const dark = darks().find((p) => p.url === 'wss://r')!.event;
    expect(dark.created_at).toBeGreaterThan(published.find((p) => p.url === 'wss://r')!.event.created_at);

    // Told once: the next take lets it go without another.
    await board.takeWatch();
    await settle();
    expect(darks().map((p) => p.url).sort()).toEqual(['wss://b', 'wss://r']);
    expect(stations().at(-1)).toBe('wss://b');
  });

  it('is told by the stand-down’s retry, when its first Dark reached no relay', async () => {
    vi.useFakeTimers();
    watchList = ['wss://r', 'wss://b'];
    board.start();
    await settle();
    await board.takeWatch();
    watchList = ['wss://b'];
    relaysUp = false;
    await board.standDown();
    expect(board.stillAdvertised).toBe(true);
    relaysUp = true;
    const before = darks().length;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(darks().slice(before).map((p) => p.url).sort()).toEqual(['wss://b', 'wss://r']);
    expect(board.stillAdvertised).toBe(false);
  });
});

describe('which dropped relay is told Dark: only where this phone’s own claim could still be read [review: hold decisions, D4]', () => {
  /*
   * Every relay that left the list while this phone was on station was told Dark, whether or not this
   * phone had ever announced anybody there. A Dark is stamped later than every state, so on a relay
   * this holding never claimed — or claimed long enough ago that the claim already reads Dark — it
   * landed on whoever else held the watch there, and operators there read nobody while somebody was.
   * And an operator reading the dropped relay and a kept one read that Dark, newer than every
   * Station, until the next beat: a watch that was staffed, reading as nobody, for up to two minutes.
   */
  const darksTo = (url: string) =>
    published.filter(
      (p) => p.url === url && p.event.kind === KIND_WATCH_STATE && JSON.parse(p.event.content).state === 'dark'
    );
  const stationsTo = (url: string) =>
    published.filter(
      (p) => p.url === url && p.event.kind === KIND_WATCH_STATE && JSON.parse(p.event.content).state === 'station'
    );
  /** What an operator reading these relays reads: the newest watch state on any of them. */
  const readAcross = (urls: string[]) => {
    const all = published.filter((p) => urls.includes(p.url) && p.event.kind === KIND_WATCH_STATE).map((p) => p.event);
    all.sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1));
    return all[0] ? (JSON.parse(all[0].content) as { state: string }).state : null;
  };

  it('tells nothing to a relay this phone never sent its Station to, so another holder there stays announced', async () => {
    // Raven holds the watch on wss://c; this phone never heard there, so never claimed it.
    treatment.set('wss://c', 'refuse');
    watchList = ['wss://r', 'wss://c'];
    board.start();
    await settle();
    await board.takeWatch();
    expect(stationsTo('wss://r'), 'the take reached the relay it hears on: nothing was tested').toHaveLength(1);
    expect(stationsTo('wss://c')).toEqual([]);

    watchList = ['wss://r'];
    board.start();
    await settle();
    expect(darksTo('wss://c'), 'a Dark over whoever holds the watch on a relay this phone never claimed').toEqual([]);
  });

  it('tells nothing to a relay its Station last reached more than 420 seconds ago', async () => {
    vi.useFakeTimers();
    watchList = ['wss://r', 'wss://b'];
    board.start();
    await settle();
    await board.takeWatch();
    expect(stationsTo('wss://r')).toHaveLength(1);
    // wss://r stops answering, so the beat never renews the claim there and it ages to Dark by itself.
    treatment.set('wss://r', 'refuse');
    dropAll('wss://r');
    await vi.advanceTimersByTimeAsync(430_000);
    expect(stationsTo('wss://r'), 'renewed on a relay this phone could not hear on').toHaveLength(1);
    expect(stationsTo('wss://b').length, 'the beat stopped: nothing was tested').toBeGreaterThan(1);

    watchList = ['wss://b'];
    board.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(darksTo('wss://r'), 'a Dark on a relay where this phone’s claim already reads Dark').toEqual([]);
  });

  it('still tells a relay its Station reached within 420 seconds, though it has stopped answering since', async () => {
    vi.useFakeTimers();
    watchList = ['wss://r', 'wss://b'];
    board.start();
    await settle();
    await board.takeWatch();
    treatment.set('wss://r', 'refuse');
    dropAll('wss://r');
    await vi.advanceTimersByTimeAsync(300_000);
    watchList = ['wss://b'];
    board.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(darksTo('wss://r')).toHaveLength(1);
  });

  it('announces the holder again straight after, so a reader of the old relay and a kept one reads On station at once', async () => {
    vi.useFakeTimers();
    watchList = ['wss://r', 'wss://b'];
    board.start();
    await settle();
    await board.takeWatch();
    await vi.advanceTimersByTimeAsync(HEARD_FOR);

    watchList = ['wss://b'];
    board.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(darksTo('wss://r'), 'the dropped relay was never told: nothing was tested').toHaveLength(1);
    expect(readAcross(['wss://r', 'wss://b']), 'a staffed watch read as Dark until the next beat').toBe('station');
    expect(readAcross(['wss://r']), 'the dropped relay still reads the holder as here').toBe('dark');
    expect(stationsTo('wss://r'), 'the new claim reached the relay it was retracted from').toHaveLength(1);
  });

  it('announces once on the beat that follows a change made on another screen, not twice', async () => {
    vi.useFakeTimers();
    watchList = ['wss://r', 'wss://b'];
    board.start();
    await settle();
    await board.takeWatch();
    watchList = ['wss://b'];
    const before = stationsTo('wss://b').length;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(darksTo('wss://r')).toHaveLength(1);
    expect(stationsTo('wss://b').length - before, 'the beat announced the holder twice').toBe(1);
    expect(readAcross(['wss://r', 'wss://b'])).toBe('station');
  });

  /*
   * What these two pin is the take's reset: every holding starts with a take, so the record a
   * stand-down or a wipe leaves is never read before a take empties it again. Those two resets keep
   * nothing in memory a wipe should have dropped, and no test can see them past the take's.
   */
  it('tells nothing to a relay claimed in an earlier holding, after standing down and taking the watch again', async () => {
    watchList = ['wss://r', 'wss://b'];
    board.start();
    await settle();
    await board.takeWatch();
    await board.standDown();
    expect(darksTo('wss://r'), 'the stand-down told it: nothing was tested').toHaveLength(1);
    // Somebody else takes the watch on wss://r; this phone no longer hears there.
    treatment.set('wss://r', 'refuse');
    dropAll('wss://r');
    await board.takeWatch();
    expect(stationsTo('wss://r'), 'the new holding claimed a relay it cannot hear on').toHaveLength(1);

    watchList = ['wss://b'];
    board.start();
    await settle();
    expect(darksTo('wss://r'), 'a holding retracted a claim only an earlier one made').toHaveLength(1);
  });
});

describe('a holding after a wipe [review: live hole, phone]', () => {
  const darksTo = (url: string) =>
    published.filter(
      (p) => p.url === url && p.event.kind === KIND_WATCH_STATE && JSON.parse(p.event.content).state === 'dark'
    );
  const stationsTo = (url: string) =>
    published.filter(
      (p) => p.url === url && p.event.kind === KIND_WATCH_STATE && JSON.parse(p.event.content).state === 'station'
    );

  it('tells nothing to a relay only the wiped holding claimed', async () => {
    watchList = ['wss://r', 'wss://b'];
    board.start();
    await settle();
    await board.takeWatch();
    expect(stationsTo('wss://r'), 'the first holding never claimed the relay: nothing was tested').toHaveLength(1);
    board.forget();
    expect(darksTo('wss://r'), 'a wipe sent something').toEqual([]);

    // Somebody else holds the watch on wss://r now; after the wipe this phone hears only on wss://b.
    treatment.set('wss://r', 'refuse');
    board.start();
    await settle();
    await board.takeWatch();
    expect(stationsTo('wss://r'), 'the new holding claimed a relay it cannot hear on').toHaveLength(1);

    watchList = ['wss://b'];
    board.start();
    await settle();
    expect(darksTo('wss://r'), 'a Dark over whoever holds the watch there, for a claim only a wiped holding made').toEqual([]);
  });
});

describe('an answer to somebody heard on a relay the watch has since left [review: relay paths]', () => {
  /*
   * The answer went only to the watch's relays as they are now and counted as sent if any took
   * it, so an acknowledgement could go where its sender never listens, be reported sent, and leave
   * the sender's phone saying nobody was coming.
   */
  it('goes to the relay they were heard on, and counts as sent only if that relay took it', async () => {
    deliver(distress(), 'wss://r');
    const item = board.distress[0]!;
    watchList = ['wss://b'];
    board.start();
    await settle();

    refusing = new Set(['wss://r']);
    expect(await board.answer(item, 'awake'), 'reported sent to a relay they never listen on').toBe(false);
    expect(acks()).toContain('wss://r');

    refusing = new Set();
    published.length = 0;
    expect(await board.answer(item, 'awake')).toBe(true);
    expect(acks()).toEqual(['wss://r', 'wss://b']);
  });

  it('remembers every relay a signal arrived on', async () => {
    watchList = ['wss://r', 'wss://b'];
    board.start();
    await settle();
    const d = distress();
    deliver(d, 'wss://r');
    deliver(d, 'wss://b');
    expect(board.distress).toHaveLength(1);
    expect(board.distress[0]!.heardOn).toEqual(['wss://r', 'wss://b']);
  });
});

describe('standing down after a change of relays [review: relay paths]', () => {
  /*
   * The handover guard trusted what the listener had heard, and the listener had not heard the
   * new relays — so Dark went out over a holder who had taken over there.
   */
  it('does not say Dark over somebody who took over on the new relays', async () => {
    const now = Math.floor(Date.now() / 1000);
    await board.takeWatch();
    // The squad moved and Raven took the watch there. This phone has not looked since.
    watchList = ['wss://b'];
    stored.set('wss://b', [advertisedState('Raven', now)]);
    await board.standDown();
    expect(states().at(-1), 'Dark went out over the holder who took over').toBe('station');
  });

  it('still says Dark when nobody else holds it', async () => {
    await board.takeWatch();
    watchList = ['wss://b'];
    await board.standDown();
    expect(states().at(-1)).toBe('dark');
  });
});

describe('a phone holding the watch that cannot hear on its relays [review: relay paths]', () => {
  /*
   * The beat checked only that a listener existed, and one whose every relay refused it, or held
   * it without a word, still existed — so a named human went on being announced while nothing on
   * this phone could hear a Distress.
   */
  it('stops renewing the claim on a relay that refuses its subscription, so it reads Dark there', async () => {
    vi.useFakeTimers();
    watchList = ['wss://r', 'wss://q'];
    treatment.set('wss://q', 'refuse');
    board.start();
    await settle();
    await board.takeWatch();
    await vi.advanceTimersByTimeAsync(3 * 120_000);
    expect(stations().length, 'nothing was announced at all').toBeGreaterThanOrEqual(4);
    expect(stations().filter((url) => url === 'wss://q'), 'announced where it cannot hear').toEqual([]);
  });

  it('says so, and announces nobody, when it hears on no relay at all', async () => {
    treatment.set('wss://r', 'refuse');
    board.stop();
    board.start();
    await settle();
    expect(board.deaf).toBe(true);
    await board.takeWatch();
    expect(stations(), 'a human announced while nothing on this phone can hear a Distress').toEqual([]);
    expect(board.unannounced).toBe(false);
  });

  it('counts a relay that takes the subscription and says nothing as not hearing', async () => {
    vi.useFakeTimers();
    treatment.set('wss://r', 'silent');
    board.stop();
    board.start();
    await settle();
    expect(board.deaf, 'decided before the relay had its chance').toBe(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(board.deaf).toBe(true);
  });

  it('announces once when the listener it opened answers, not twice', async () => {
    board.stop();
    await board.takeWatch();
    await settle();
    expect(board.deaf).toBe(false);
    expect(stations()).toEqual(['wss://r']);
  });

  it('announces once a relay has kept answering again, without waiting for the beat', async () => {
    vi.useFakeTimers();
    treatment.set('wss://r', 'refuse');
    board.stop();
    board.start();
    await settle();
    await board.takeWatch();
    expect(stations()).toEqual([]);
    treatment.set('wss://r', 'answer');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(board.deaf).toBe(false);
    expect(stations(), 'announced the moment a relay answered, before it had kept at it').toEqual([]);
    expect(board.announced).toBe(false);
    await vi.advanceTimersByTimeAsync(HEARD_FOR);
    expect(stations(), 'heard again, and not announced until the next beat').toEqual(['wss://r']);
    expect(board.announced).toBe(true);
  });

  it('announces nobody on a relay that answers and drops again straight away', async () => {
    // Each reopen answered for a moment, and the claim went out in that moment: renewed every
    // thirty seconds or less, it never went stale, while nothing on this phone heard a Distress
    // for more than a fraction of a second at a time [review: relay paths].
    vi.useFakeTimers();
    treatment.set('wss://r', 'flap');
    board.stop();
    board.start();
    await settle();
    await vi.advanceTimersByTimeAsync(100);
    expect(board.deaf).toBe(true);
    await board.takeWatch();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(subs.length, 'the relay was not asked again: nothing was tested').toBeGreaterThan(10);
    expect(stations(), 'a human announced on a relay this phone hears on for 50 ms at a time').toEqual([]);
    expect(board.onStation).toBe(true);
    expect(board.announced).toBe(false);
  });

  it('stops saying operators read the holder as here once a claim would have gone stale', async () => {
    vi.useFakeTimers();
    await board.takeWatch();
    expect(board.announced).toBe(true);
    // The relay goes on refusing from here: nothing is renewed.
    treatment.set('wss://r', 'refuse');
    dropAll('wss://r');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(board.deaf).toBe(true);
    expect(board.announced, 'the take is still the newest claim, and fresh').toBe(true);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(board.announced, 'five minutes with nothing renewed, which operators read as Dark').toBe(false);
  });
});

describe('taking the watch before every relay has answered [review: relay paths]', () => {
  /*
   * A take before the listener's first verdict went to every watch relay — so one that had
   * already refused the board was told a human was on station, while one relay was still to
   * answer and the verdict was not in.
   */
  it('announces only where it hears, once a relay has answered', async () => {
    watchList = ['wss://r', 'wss://s', 'wss://q'];
    treatment.set('wss://s', 'silent');
    treatment.set('wss://q', 'refuse');
    board.stop();
    board.start();
    await settle();
    expect(board.deaf).toBe(false);
    await board.takeWatch();
    expect(stations()).toEqual(['wss://r']);
  });

  it('never announces where a relay has already refused, before any has answered', async () => {
    watchList = ['wss://q', 'wss://s'];
    treatment.set('wss://s', 'silent');
    treatment.set('wss://q', 'refuse');
    board.stop();
    board.start();
    await settle();
    await board.takeWatch();
    // Nothing is known about s yet, so it is told; q has said no to the board.
    expect(stations()).toEqual(['wss://s']);
  });

  it('says operators do not read the holder as here when the take reached nobody', async () => {
    treatment.set('wss://r', 'refuse');
    board.stop();
    board.start();
    await settle();
    await board.takeWatch();
    expect(board.announced).toBe(false);
  });
});

describe('standing down while something else happens [review: relay paths]', () => {
  const sent = (from: number) => published.slice(from).map((p) => JSON.parse(p.event.content).state as string);

  it('starts no Dark retry over a holder who took the watch back while it was out', async () => {
    vi.useFakeTimers();
    await board.takeWatch();
    holding = [];
    const down = board.standDown();
    await vi.advanceTimersByTimeAsync(10);
    const dark = holding.splice(0);
    expect(dark.map((d) => JSON.parse(d.event.content).state)).toEqual(['dark']);
    holding = null;
    // Back on station while the Dark is still out, and then the Dark fails.
    await board.takeWatch();
    const retaken = published.length;
    for (const d of dark) d.settle(false);
    await down;
    expect(board.onStation).toBe(true);
    expect(board.stillAdvertised, 'says the watch is still advertised to a holder who is on it').toBe(false);
    await vi.advanceTimersByTimeAsync(3 * 120_000);
    expect(sent(retaken), 'a Dark went out over the holder back on station').not.toContain('dark');
  });

  it('sends nothing after a wipe that lands while it reads who holds the watch', async () => {
    vi.useFakeTimers();
    await board.takeWatch();
    // The read takes its time: the relay says nothing to it.
    treatment.set('wss://r', 'silent');
    const before = published.length;
    const down = board.standDown();
    await vi.advanceTimersByTimeAsync(1_000);
    board.forget();
    await vi.advanceTimersByTimeAsync(5_000);
    await down;
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(sent(before), 'the wipe promised nothing would be sent').toEqual([]);
    expect(board.stillAdvertised).toBe(false);
  });

  it('stamps each state later than the last, so a quick change of mind is never a tie', async () => {
    // Two replaceable events from one second are settled by id, so a stand-down straight after an
    // accidental take left the take standing — a named human announced — half the time.
    vi.useFakeTimers();
    vi.setSystemTime(new Date(T * 1000 + 100));
    await board.takeWatch();
    await board.standDown();
    await board.takeWatch();
    const watchStates = published.filter((p) => p.event.kind === KIND_WATCH_STATE).map((p) => p.event);
    expect(watchStates.map((e) => JSON.parse(e.content).state)).toEqual(['station', 'dark', 'station']);
    const at = watchStates.map((e) => e.created_at);
    expect(at[1]!, 'Dark and the claim it replaces share a second').toBeGreaterThan(at[0]!);
    expect(at[2]!).toBeGreaterThan(at[1]!);
  });
});

describe('a Distress re-sent while nobody answers it (safety audit D1, D2)', () => {
  const NOW = () => Math.floor(Date.now() / 1000);
  const raven = newSecretKey();
  const ravenPub = publicKeyOf(raven);
  /** A fix taken half an hour before `T`, underground, and carried by every attempt since. */
  const lost = () => ({ lat: 40.7505, lon: -73.9934, precision_m: 0, at: T - 1_800 });
  const attempt = (at: number, position: ReturnType<typeof lost> | null = lost(), text?: string) =>
    finalizeEvent(buildDistress(raven, to, { position, area: 'Midtown', ...(text ? { text } : {}) }, at), raven);

  it('is one card however many attempts arrive, aging from the first, its fix dated by when it was taken', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(T * 1000));
    const first = attempt(NOW());
    deliver(first);
    const at = board.distress[0]!.at;
    vi.setSystemTime(new Date((T + 80) * 1000));
    const second = attempt(NOW());
    deliver(second);
    vi.setSystemTime(new Date((T + 160) * 1000));
    const third = attempt(NOW(), lost(), 'under the station');
    deliver(third);

    expect(board.distress, 'each retry made a card of its own').toHaveLength(1);
    const card = board.distress[0]!;
    expect(card.id).toBe(first.id);
    expect(card.attempts).toEqual([first.id, second.id, third.id]);
    // Raised when the first arrived, received again when the newest did.
    expect(card.at).toBe(at);
    expect(card.lastAt).toBe(T + 160);
    expect(card.text).toBe('under the station');
    // Taken half an hour before the first attempt, and read as that, never as when a retry arrived.
    expect(card.position_at).toBe(T - 1_800);
    const { cardFix } = await import('./distress-card');
    const f = cardFix(card, board.entries.find((e) => e.operator === ravenPub))!;
    expect(T + 160 - f.at, 'the card read a half-hour-old fix as the age of the newest retry').toBeGreaterThanOrEqual(1_800);
  });

  it('keeps the newest fix by when it was taken, not by which attempt brought it', () => {
    deliver(attempt(NOW(), { lat: 40.75, lon: -73.99, precision_m: 0, at: NOW() - 60 }));
    // A later attempt from a phone that restarted, carrying an older fix it had kept.
    deliver(attempt(NOW(), { lat: 40.7, lon: -74, precision_m: 0, at: NOW() - 3_600 }));
    expect(board.distress[0]!.position!.lat).toBe(40.75);
    // And a later attempt with no fix keeps the one it had.
    deliver(attempt(NOW(), null));
    expect(board.distress[0]!.position!.lat).toBe(40.75);
    expect(board.distress[0]!.attempts).toHaveLength(3);
  });

  it('is answered by its newest attempt, and the watch’s answer to any of them marks it answered', async () => {
    const first = attempt(NOW());
    deliver(first);
    const second = attempt(NOW());
    deliver(second);
    // The card as the screen drew it before the second joined: the answer still names the newest.
    const drawn = { ...board.distress[0]!, attempts: [first.id] };
    expect(await board.answer(drawn, 'on my way')).toBe(true);
    const sent = published.filter((p) => p.event.kind === KIND_RESPONSE).at(-1)!.event;
    expect(sent.tags.filter((t) => t[0] === 'e').map((t) => t[1])).toEqual([second.id]);
    deliver(sent);
    expect(board.distress).toHaveLength(1);
    expect(board.distress[0]!.answered).toBe(true);
  });

  it('an attempt after the watch answered is shown anew, not folded into the answered card', async () => {
    deliver(attempt(NOW()));
    expect(await board.answer(board.distress[0]!, 'on my way')).toBe(true);
    deliver(published.filter((p) => p.event.kind === KIND_RESPONSE).at(-1)!.event);
    const after = attempt(NOW());
    deliver(after);
    expect(board.distress).toHaveLength(2);
    expect(board.distress.map((w) => w.answered ?? false)).toEqual([true, false]);
    expect(board.distress[1]!.id).toBe(after.id);
  });

  it('two people in Distress are two cards', () => {
    deliver(attempt(NOW()));
    deliver(distress());
    deliver(attempt(NOW()));
    expect(board.distress).toHaveLength(2);
  });

  it('raised again hours after the last stopped: a card of its own, aging from now, and its retries join it, not the old one', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(T * 1000));
    const first = attempt(NOW());
    deliver(first);
    vi.setSystemTime(new Date((T + 80) * 1000));
    deliver(attempt(NOW()));
    // Stood down, and nothing for three hours. Then raised again, from somewhere else, with new words.
    vi.setSystemTime(new Date((T + 3 * 3600) * 1000));
    const again = attempt(NOW(), { lat: 40.76, lon: -73.98, precision_m: 0, at: NOW() - 5 }, 'by the river');
    deliver(again);

    expect(board.distress, 'a Distress three hours later was folded into the old card').toHaveLength(2);
    const [old, fresh] = board.distress;
    expect(old!.id).toBe(first.id);
    expect(old!.attempts).toHaveLength(2);
    expect(old!.text).toBeNull();
    expect(fresh!.id).toBe(again.id);
    expect(fresh!.attempts).toEqual([again.id]);
    expect(fresh!.at, 'the new Distress read as old as the first').toBe(T + 3 * 3600);
    expect(fresh!.text).toBe('by the river');
    expect(fresh!.position_at).toBe(T + 3 * 3600 - 5);

    // Its retries join it, not the card that stopped.
    vi.setSystemTime(new Date((T + 3 * 3600 + 60) * 1000));
    const retry = attempt(NOW());
    deliver(retry);
    expect(board.distress).toHaveLength(2);
    expect(board.distress[1]!.attempts).toEqual([again.id, retry.id]);
    expect(board.distress[0]!.attempts).toHaveLength(2);
    // And the night's record has both.
    const { night } = await import('./watch-night.svelte');
    expect(night.entries.filter((e) => /^Distress from /.test(e.what))).toHaveLength(2);
  });

  it('a card goes on taking attempts for as long as a ladder lasts with none heard, and no longer', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(T * 1000));
    deliver(attempt(NOW()));
    // Silent for exactly the window: still the same Distress (a phone underground, a ladder still live).
    vi.setSystemTime(new Date((T + DISTRESS_JOINS) * 1000));
    deliver(attempt(NOW()));
    expect(board.distress).toHaveLength(1);
    // Each attempt heard keeps it open: the window runs from the newest, not the first.
    vi.setSystemTime(new Date((T + 2 * DISTRESS_JOINS) * 1000));
    deliver(attempt(NOW()));
    expect(board.distress).toHaveLength(1);
    expect(board.distress[0]!.attempts).toHaveLength(3);
    // A second past it: raised again.
    vi.setSystemTime(new Date((T + 3 * DISTRESS_JOINS + 1) * 1000));
    deliver(attempt(NOW()));
    expect(board.distress).toHaveLength(2);
  });

  it('an attempt heard again on another relay adds where it was heard, and makes nothing new', async () => {
    board.forget();
    watchList = ['wss://r', 'wss://s'];
    board.start();
    await settle();
    deliver(attempt(NOW()), 'wss://r');
    const second = attempt(NOW());
    deliver(second, 'wss://r');
    deliver(second, 'wss://s');
    expect(board.distress).toHaveLength(1);
    expect(board.distress[0]!.heardOn).toEqual(['wss://r', 'wss://s']);
  });
});

describe('what the watch is told, kept (NYC audit, 2026-11-02)', () => {
  const NOW = () => Math.floor(Date.now() / 1000);
  const raven = newSecretKey();
  const ravenPub = publicKeyOf(raven);
  const fix = { lat: 40.7505, lon: -73.9934, precision_m: 500 };

  const signOn = (at: number, routine: number | null, position: typeof fix | null = null) =>
    finalizeEvent(
      buildSignal(raven, to, 'on-station', {
        callsign: 'Raven', area: 'Midtown', expected_duration: 4 * 3600,
        routine_interval: routine, share_position: position !== null, position
      }, at),
      raven
    );

  it('moves the next check-in on when one arrives, so checking in on time is never past due', () => {
    const t0 = NOW() - 3300;
    deliver(signOn(t0, 3600));
    deliver(finalizeEvent(buildSignal(raven, to, 'routine', {}, NOW()), raven));
    const e = board.entries.find((x) => x.operator === ravenPub)!;
    expect(e.routine_due).toBeGreaterThanOrEqual(NOW() + 3600 - 2);
    // At the moment the old board marked them overdue: an interval and a grace after signing on.
    expect(board.entriesAt(t0 + 3600 + 1800 + 60).find((x) => x.operator === ravenPub)!.status).toBe('active');
  });

  it('keeps where a Distress came from: its area and the fix it carried', () => {
    deliver(signOn(NOW() - 60, null));
    deliver(finalizeEvent(buildDistress(raven, to, { position: fix, area: 'Midtown' }, NOW()), raven));
    const d = board.distress[0]!;
    expect(d.area).toBe('Midtown');
    expect(d.position).toEqual(fix);
    // The board entry follows it, so the row and the map pin show the newest fix.
    expect(board.entries.find((x) => x.operator === ravenPub)!.position).toEqual(fix);
  });

  it('keeps an Assist’s urgency, and puts one marked now above older routine traffic', () => {
    deliver(query(1));
    const sender = newSecretKey();
    deliver(finalizeEvent(buildSignal(sender, to, 'assist', { urgency: 'now', area: 'Union Sq' }, NOW()), sender));
    expect(board.waiting[0]!.type).toBe('assist');
    expect(board.waiting[0]!.urgency).toBe('now');
    expect(board.waiting[0]!.area).toBe('Union Sq');
  });

  it('takes a shared fix at sign-on, with when it was heard', () => {
    const at = NOW() - 30;
    deliver(signOn(at, 1800, fix));
    const e = board.entries.find((x) => x.operator === ravenPub)!;
    expect(e.position).toEqual(fix);
    expect(e.position_at).toBe(at);
  });

  it('refuses a position that is not one, rather than drawing it', () => {
    const sender = newSecretKey();
    deliver(finalizeEvent(
      buildDistress(sender, to, { position: { lat: 999, lon: 'x', precision_m: -1 } as never, area: null }, NOW()),
      sender
    ));
    expect(board.distress[0]!.position).toBeNull();
  });
});

describe('a position, sent while an operator moves', () => {
  const NOW = () => Math.floor(Date.now() / 1000);
  const wren = newSecretKey();
  const wrenPub = publicKeyOf(wren);
  const there = { lat: 40.7128, lon: -74.006, precision_m: 0 };

  const signOn = (at: number) =>
    finalizeEvent(
      buildSignal(wren, to, 'on-station', {
        callsign: 'Wren', area: 'Downtown', expected_duration: 7200,
        routine_interval: 1800, share_position: true, position: null
      }, at),
      wren
    );

  it('moves their fix on the board', () => {
    // The clock read once: read twice, a busy machine crossed a second between and it failed.
    const at = NOW();
    deliver(signOn(at - 600));
    deliver(finalizeEvent(buildSignal(wren, to, 'position', { position: there }, at), wren));
    const e = board.entries.find((x) => x.operator === wrenPub)!;
    expect(e.position).toEqual(there);
    expect(e.position_at).toBe(at);
  });

  it('dates a fix by when the phone took it, so an old fix sent now shows its age', () => {
    // An hourly wake that could only reread the last fix, or a fix kept while the phone was locked,
    // is sent with its own time [core Position.at]. Dated by the message, it would look current.
    const at = NOW();
    deliver(signOn(at - 7200));
    deliver(finalizeEvent(buildSignal(wren, to, 'position', { position: { ...there, at: at - 3600 } }, at), wren));
    expect(board.entries.find((x) => x.operator === wrenPub)!.position_at).toBe(at - 3600);
  });

  it('never dates a fix later than the message that carried it', () => {
    const at = NOW() - 60;
    deliver(signOn(at - 600));
    deliver(finalizeEvent(buildSignal(wren, to, 'position', { position: { ...there, at: at + 3600 } }, at), wren));
    expect(board.entries.find((x) => x.operator === wrenPub)!.position_at).toBe(at);
  });

  it('keeps a newer fix when an older one arrives in a later message', () => {
    const at = NOW();
    deliver(signOn(at - 7200));
    deliver(finalizeEvent(buildSignal(wren, to, 'position', { position: there }, at - 600), wren));
    const old = { lat: 40.7, lon: -74.1, precision_m: 0, at: at - 3600 };
    deliver(finalizeEvent(buildSignal(wren, to, 'routine', { position: old }, at), wren));
    const e = board.entries.find((x) => x.operator === wrenPub)!;
    expect(e.position).toEqual(there);
    expect(e.position_at).toBe(at - 600);
  });

  it('is not contact: it never counts as hearing from them, and never as a check-in', () => {
    // A phone saying where it is says the phone is on. Whether the person is all right is never
    // read from that [invariant 3].
    const t0 = NOW() - 600;
    deliver(signOn(t0));
    deliver(finalizeEvent(buildSignal(wren, to, 'position', { position: there }, NOW()), wren));
    const e = board.entries.find((x) => x.operator === wrenPub)!;
    expect(e.last_contact).toBe(t0);
    expect(e.routine_due).toBe(t0 + 1800);
  });

  it('puts nothing on the list of things waiting on the watch', () => {
    deliver(signOn(NOW() - 600));
    deliver(finalizeEvent(buildSignal(wren, to, 'position', { position: there }, NOW()), wren));
    expect(board.waiting).toHaveLength(0);
    expect(board.distress).toHaveLength(0);
  });

  it('keeps the newer fix when an older one arrives late', () => {
    deliver(signOn(NOW() - 600));
    deliver(finalizeEvent(buildSignal(wren, to, 'position', { position: there }, NOW()), wren));
    deliver(finalizeEvent(buildSignal(wren, to, 'position', { position: { lat: 1, lon: 1, precision_m: 0 } }, NOW() - 120), wren));
    expect(board.entries.find((x) => x.operator === wrenPub)!.position).toEqual(there);
  });

  it('is ignored for somebody not on the board', () => {
    deliver(finalizeEvent(buildSignal(wren, to, 'position', { position: there }, NOW()), wren));
    expect(board.entries).toHaveLength(0);
  });

  describe('the watch’s trail (the owner’s map decisions, 2026-11-03)', () => {
    const step = (metres: number) => ({ lat: there.lat + metres / 111_320, lon: there.lon, precision_m: 0 });
    const fixAt = (p: typeof there, at: number) => deliver(finalizeEvent(buildSignal(wren, to, 'position', { position: p }, at), wren));

    it('keeps where they were in the last ten minutes, oldest first, and nothing older', () => {
      const now = NOW();
      deliver(signOn(now - 1_200));
      fixAt(step(0), now - 700);
      fixAt(step(50), now - 300);
      fixAt(step(100), now - 60);
      expect(board.trailOf(wrenPub, now)).toEqual([
        { lat: step(50).lat, lon: step(50).lon },
        { lat: step(100).lat, lon: step(100).lon }
      ]);
    });

    it('draws no trail from rough fixes, which would be a path nobody walked', () => {
      const now = NOW();
      deliver(signOn(now - 600));
      fixAt({ lat: 40.71, lon: -74.0, precision_m: 500 }, now - 120);
      fixAt({ lat: 40.715, lon: -74.0, precision_m: 500 }, now - 60);
      expect(board.trailOf(wrenPub, now)).toEqual([]);
    });

    it('is gone when they stand down, and when this phone stands down', async () => {
      const now = NOW();
      deliver(signOn(now - 600));
      fixAt(step(0), now - 120);
      deliver(stoodDown(wren, now - 30));
      expect(board.trailOf(wrenPub, now)).toEqual([]);
      deliver(signOn(now - 20));
      fixAt(step(20), now - 10);
      expect(board.trailOf(wrenPub, now)).toHaveLength(1);
      await board.standDown();
      expect(board.trailOf(wrenPub, now)).toEqual([]);
    });

    it('is never written to storage', () => {
      // A storage that remembers every write, so anything the board or what it calls keeps is seen.
      const written: string[] = [];
      const store = new Map<string, string>();
      vi.stubGlobal('localStorage', {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => (written.push(v), store.set(k, v)),
        removeItem: (k: string) => store.delete(k),
        key: (i: number) => [...store.keys()][i] ?? null,
        get length() { return store.size; },
        clear: () => store.clear()
      });
      try {
        const now = NOW();
        deliver(signOn(now - 600));
        fixAt(step(0), now - 120);
        fixAt(step(40), now - 60);
        expect(board.trailOf(wrenPub, now)).toHaveLength(2);
        expect(written.join('\n')).not.toContain(String(step(40).lat).slice(0, 9));
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });
});

describe('asking somebody past their time to check in', () => {
  const NOW = () => Math.floor(Date.now() / 1000);
  const kite = newSecretKey();
  const kitePub = publicKeyOf(kite);
  const signOn = (at: number) =>
    finalizeEvent(
      buildSignal(kite, to, 'on-station', {
        callsign: 'Kite', area: 'Harlem', expected_duration: 3600,
        routine_interval: null, share_position: false, position: null
      }, at),
      kite
    );

  it('sends them the watch’s contact, addressed to them alone, and remembers it was asked', async () => {
    deliver(signOn(NOW() - 4 * 3600));
    expect(await board.askToCheckIn(kitePub)).toBe(true);
    const sent = published.filter((p) => p.event.kind === KIND_RESPONSE).at(-1)!.event;
    expect(sent.tags).toContainEqual(['p', kitePub]);
    expect(sent.tags.filter((t) => t[0] === 'p')).toHaveLength(1);
    expect(board.askedAt(kitePub)).not.toBeNull();
  });

  it('forgets the ask once they check in', async () => {
    deliver(signOn(NOW() - 4 * 3600));
    await board.askToCheckIn(kitePub);
    deliver(finalizeEvent(buildSignal(kite, to, 'routine', {}, NOW()), kite));
    expect(board.askedAt(kitePub)).toBeNull();
  });

  it('says it did not go when no relay took it', async () => {
    deliver(signOn(NOW() - 4 * 3600));
    relaysUp = false;
    expect(await board.askToCheckIn(kitePub)).toBe(false);
    expect(board.askedAt(kitePub)).toBeNull();
  });

  it('cannot ask somebody this board has never heard from', async () => {
    expect(await board.askToCheckIn(publicKeyOf(newSecretKey()))).toBe(false);
  });
});

/*
 * When the watch changes hands, or a holder's board reloads, every phone signed on restates its sign-on
 * by itself [session `whenWatchChangesHands`]. Read as a sign-on, it restarted each member's check-in
 * clock: somebody 95 minutes past their check-in read as checked in 15 seconds ago, with nothing pressed
 * on their phone (tutorial capture, 2026-12-15). Only a person's tap checks in [invariant 3].
 */
describe('a sign-on the phone restated by itself (2026-12)', () => {
  const NOW = () => Math.floor(Date.now() / 1000);
  const wren = newSecretKey();
  const wrenPub = publicKeyOf(wren);
  const HOUR = 3600;
  const GRACE = 1800;

  const signOn = (at: number, extra: Record<string, unknown> = {}) =>
    finalizeEvent(
      buildSignal(wren, to, 'on-station', {
        callsign: 'Wren', area: 'north side', expected_duration: 4 * HOUR,
        routine_interval: HOUR, share_position: false, position: null, ...extra
      } as never, at),
      wren
    );
  const wrenAt = (now: number) => board.entriesAt(now).find((e) => e.operator === wrenPub)!;

  it('keeps somebody past their time past it, on a board that has just taken over', () => {
    const now = NOW() - 1;
    const tapped = now - 95 * 60;
    deliver(signOn(now, { restated: true, checked_in_at: tapped, expected_duration: 4 * HOUR - 95 * 60 }));
    const e = wrenAt(now);
    expect(e.routine_due).toBe(tapped + HOUR);
    expect(e.status).toBe('overdue');
    // Heard from just now, all the same: the phone is on.
    expect(e.last_contact).toBe(now);
  });

  it('keeps an overdue already on this board overdue, and the time it was due where it was', () => {
    const now = NOW() - 1;
    const tapped = now - 95 * 60;
    deliver(signOn(tapped));
    expect(wrenAt(now).status).toBe('overdue');
    deliver(signOn(now, { restated: true, checked_in_at: tapped }));
    const e = wrenAt(now);
    expect(e.routine_due).toBe(tapped + HOUR);
    expect(e.status).toBe('overdue');
    expect(e.signed_on).toBe(tapped);
  });

  it('counts a check-in heard before the restate that puts them on this board (the field bench, 2026-12)', () => {
    // A restate held by a slow relay, the tap after it heard first: the board had no entry for the tap and
    // dropped it, and the late restate carried the check-in before, so somebody who had just checked in
    // read as past their time.
    const now = NOW() - 1;
    const tapped = now - 70;
    deliver(finalizeEvent(buildSignal(wren, to, 'routine', {} as never, tapped), wren));
    deliver(signOn(now, { restated: true, checked_in_at: now - 95 * 60 }));
    const e = wrenAt(now);
    expect(e.routine_due).toBe(tapped + HOUR);
    expect(e.status).toBe('active');
  });

  it('never reads as a fresh check-in without the phone’s record of the last one: one is due now', () => {
    const now = NOW() - 1;
    deliver(signOn(now, { restated: true }));
    const e = wrenAt(now);
    expect(e.routine_due).not.toBe(now + HOUR);
    expect(e.routine_due).toBeLessThanOrEqual(now);
    // Past the grace with nothing more, past their time.
    expect(wrenAt(now + GRACE + 1).status).toBe('overdue');
  });

  it('without that record, leaves an overdue this board already has where it was', () => {
    const now = NOW() - 1;
    const tapped = now - 95 * 60;
    deliver(signOn(tapped));
    deliver(signOn(now, { restated: true }));
    expect(wrenAt(now).routine_due).toBe(tapped + HOUR);
    expect(wrenAt(now).status).toBe('overdue');
  });

  it('never reads the phone’s last check-in later than the message that carried it', () => {
    const now = NOW() - 1;
    deliver(signOn(now, { restated: true, checked_in_at: now + 10 * HOUR }));
    expect(wrenAt(now).routine_due).toBe(now + HOUR);
  });

  it('takes a later check-in the phone knows of than this board heard, the later of the two', () => {
    const now = NOW() - 1;
    deliver(signOn(now - 95 * 60));
    deliver(signOn(now, { restated: true, checked_in_at: now - 10 * 60 }));
    expect(wrenAt(now).routine_due).toBe(now - 10 * 60 + HOUR);
    expect(wrenAt(now).status).toBe('active');
  });

  it('does not answer an ask to check in, and ends no Distress', async () => {
    const now = NOW() - 1;
    deliver(signOn(now - 95 * 60));
    await board.askToCheckIn(wrenPub);
    deliver(finalizeEvent(buildDistress(wren, to, { position: null, area: 'north side' }, now - 30), wren));
    deliver(signOn(now, { restated: true, checked_in_at: now - 95 * 60 }));
    expect(board.askedAt(wrenPub)).not.toBeNull();
    expect(wrenAt(now).status).toBe('distress');
  });

  it('a sign-on a person pressed still counts, after a restate as before it', () => {
    const now = NOW() - 1;
    deliver(signOn(now - 95 * 60));
    deliver(signOn(now - 60, { restated: true, checked_in_at: now - 95 * 60 }));
    deliver(signOn(now));
    const e = wrenAt(now);
    expect(e.routine_due).toBe(now + HOUR);
    expect(e.status).toBe('active');
  });

  /*
   * The time they gave to be back (2026-12). A restate says how long is left, which for somebody already past
   * their time is nothing: an empty board read "due back" as the restate's own moment, so the reloaded or new
   * board showed them as only just due, and past due-back again only after the grace. It carries the time.
   */
  it('keeps somebody past their due-back time past it, on a board that has just taken over', () => {
    const now = NOW() - 1;
    const due = now - 40 * 60;
    deliver(signOn(now, { restated: true, checked_in_at: now - 10 * 60, expected_duration: 0, expected_until: due }));
    // Forty minutes past it, ten past the grace: overdue at once, as the board that heard them sign on has it.
    expect(wrenAt(now).expected_until).toBe(due);
    expect(wrenAt(now).status).toBe('overdue');
  });

  it('never reads that time later than what is left says, nor later than this board has it', () => {
    const now = NOW() - 1;
    deliver(signOn(now, { restated: true, checked_in_at: now - 60, expected_duration: 3600, expected_until: now + 10 * HOUR }));
    expect(wrenAt(now).expected_until).toBe(now + 3600);
    deliver(signOn(now + 1, { restated: true, checked_in_at: now - 60, expected_duration: 7200, expected_until: now + 2 * HOUR }));
    expect(wrenAt(now).expected_until).toBe(now + 3600);
  });

  it('a sign-on with neither word, from a phone on an older build, reads as it always did', async () => {
    const now = NOW() - 1;
    deliver(signOn(now - 95 * 60));
    await board.askToCheckIn(wrenPub);
    deliver(signOn(now));
    const e = wrenAt(now);
    expect(e.routine_due).toBe(now + HOUR);
    expect(e.expected_until).toBe(now + 4 * HOUR);
    expect(e.signed_on).toBe(now);
    expect(e.status).toBe('active');
    expect(board.askedAt(wrenPub)).toBeNull();
  });
});

/*
 * A check-in pressed with no signal, sent once there is some (the field bench, 2026-12). Stamped when it
 * was pressed, a relay running strfry's defaults refused it once it was over a minute old, so it never
 * arrived. The phone now signs it when it goes and says when it was pressed (`checked_in_at`), and the
 * board counts it from then: never later than it was pressed, never later than the message.
 */
describe('a check-in held with no signal, sent once there is some (2026-12)', () => {
  const NOW = () => Math.floor(Date.now() / 1000);
  const kite = newSecretKey();
  const kitePub = publicKeyOf(kite);
  const HOUR = 3600;
  const GRACE = 1800;

  const signOn = (at: number) =>
    finalizeEvent(
      buildSignal(kite, to, 'on-station', {
        callsign: 'Kite', area: 'Gull Point', expected_duration: 4 * HOUR,
        routine_interval: HOUR, share_position: false, position: null
      }, at),
      kite
    );
  const checkIn = (at: number, payload: Record<string, unknown> = {}) =>
    finalizeEvent(buildSignal(kite, to, 'routine', payload as never, at), kite);
  const kiteAt = (now: number) => board.entriesAt(now).find((e) => e.operator === kitePub)!;

  it('counts from when it was pressed, though it was signed when it went', () => {
    const now = NOW() - 1;
    const pressed = now - 300;
    deliver(signOn(now - 50 * 60));
    deliver(checkIn(now, { checked_in_at: pressed }));
    const e = kiteAt(now);
    expect(e.routine_due).toBe(pressed + HOUR);
    // Heard from when it went: the phone reached the watch then. The check-in is the press.
    expect(e.last_contact).toBe(now);
  });

  it('keeps somebody still past their time past it when the press itself was late', () => {
    const now = NOW() - 1;
    // Signed on three hours ago, pressed with no signal 100 minutes ago and sent now: due again 40
    // minutes ago, past the 30 minutes' grace. Read when it went, the board would say they had just
    // checked in.
    deliver(signOn(now - 3 * HOUR));
    deliver(checkIn(now, { checked_in_at: now - 100 * 60 }));
    expect(kiteAt(now).routine_due).toBe(now - 100 * 60 + HOUR);
    expect(kiteAt(now).status).toBe('overdue');
  });

  it('dates the fix it carries no later than the press', () => {
    const now = NOW() - 1;
    const pressed = now - 300;
    deliver(signOn(now - 50 * 60));
    deliver(checkIn(now, { checked_in_at: pressed, position: { lat: -40.5, lon: -130.5, precision_m: 500 } }));
    expect(kiteAt(now).position_at).toBe(pressed);
  });

  it('counts from the press when it is heard before the restate that puts them on this board', () => {
    const now = NOW() - 1;
    const pressed = now - 300;
    deliver(checkIn(now - 5, { checked_in_at: pressed }));
    deliver(
      finalizeEvent(
        buildSignal(kite, to, 'on-station', {
          callsign: 'Kite', area: 'Gull Point', expected_duration: 3 * HOUR, routine_interval: HOUR,
          share_position: false, position: null, restated: true, checked_in_at: now - 95 * 60
        }, now),
        kite
      )
    );
    expect(kiteAt(now).routine_due).toBe(pressed + HOUR);
  });

  it('never reads the press later than the message that carried it', () => {
    const now = NOW() - 1;
    deliver(signOn(now - 50 * 60));
    deliver(checkIn(now, { checked_in_at: now + 10 * HOUR }));
    expect(kiteAt(now).routine_due).toBe(now + HOUR);
  });

  it('never moves the next check-in earlier for an older press arriving after a newer one', () => {
    const now = NOW() - 1;
    deliver(signOn(now - 50 * 60));
    deliver(checkIn(now - 60));
    deliver(checkIn(now, { checked_in_at: now - 600 }));
    expect(kiteAt(now).routine_due).toBe(now - 60 + HOUR);
  });

  it('a check-in from a phone on an older build, or with a word that is not a time, reads as it always did', () => {
    const now = NOW() - 1;
    deliver(signOn(now - 50 * 60));
    deliver(checkIn(now - 300));
    expect(kiteAt(now).routine_due).toBe(now - 300 + HOUR);
    deliver(checkIn(now, { checked_in_at: 'earlier' }));
    expect(kiteAt(now).routine_due).toBe(now + HOUR);
    expect(kiteAt(now + GRACE).status).toBe('active');
  });
});

describe('passing an Assist on to the others out', () => {
  const NOW = () => Math.floor(Date.now() / 1000);
  const out = (callsign: string) => {
    const key = newSecretKey();
    deliver(finalizeEvent(buildSignal(key, to, 'on-station', {
      callsign, area: 'Midtown', expected_duration: 7200, routine_interval: null, share_position: false, position: null
    }, NOW() - 60), key));
    return { key, pub: publicKeyOf(key) };
  };

  it('reaches everybody else on the board, each alone, and never the person who asked', async () => {
    const raven = out('Raven');
    const ash = out('Ash');
    const kite = out('Kite');
    deliver(finalizeEvent(buildSignal(raven.key, to, 'assist', { urgency: 'now', area: 'Union Sq' }, NOW()), raven.key));
    const item = board.waiting[0]!;
    const before = published.length;
    const reached = await board.passOn(item, 'Raven asks for someone near Union Sq, now.');
    expect(reached.sort()).toEqual(['Ash', 'Kite']);
    const sent = published.slice(before).map((p) => p.event).filter((e) => e.kind === KIND_RESPONSE);
    const to_ = new Set(sent.map((e) => e.tags.find((t) => t[0] === 'p')![1]));
    expect([...to_].sort()).toEqual([ash.pub, kite.pub].sort());
    expect(to_.has(raven.pub)).toBe(false);
    expect(board.passedTo(item.id)?.sort()).toEqual(['Ash', 'Kite']);
  });

  it('passes on nothing but an Assist', async () => {
    out('Ash');
    deliver(query(1));
    expect(await board.passOn(board.waiting[0]!, 'anything')).toEqual([]);
  });

  it('says it reached nobody when no relay took it', async () => {
    const raven = out('Raven');
    out('Ash');
    deliver(finalizeEvent(buildSignal(raven.key, to, 'assist', { urgency: 'soon' }, NOW()), raven.key));
    relaysUp = false;
    expect(await board.passOn(board.waiting[0]!, 'Raven asks for someone.')).toEqual([]);
    expect(board.passedTo(board.waiting[0]!.id)).toBeNull();
  });
});

describe('another holder of this key, heard or gone quiet', () => {
  it('names the other holder claiming it, and says when they stopped', async () => {
    board.start();
    const at = Math.floor(Date.now() / 1000);
    deliver(advertisedState('Relief', at - 30));
    expect(board.othersAt(at)).toEqual([{ holder: 'Relief', at: at - 30, holding: true }]);
    // A beat and a minute's grace with nothing more from them: quiet, and said so, not sounded.
    expect(board.othersAt(at + 200)).toEqual([{ holder: 'Relief', at: at - 30, holding: false }]);
    // Two hours on, nothing is said of them at all.
    expect(board.othersAt(at + 7_300)).toEqual([]);
  });
});


/*
 * A private team open on this watch, as the board reads it (the field bench, 2026-12): its members past
 * their time by the team's grace, as the team panel marks them, and a member it keeps who is out and
 * silent on a board that has just opened. Storage stands in for the laptop's, with the team written as
 * the team's screens write it; the key the board reads with opens what the team keeps.
 */
describe('a private team open on this watch (the field bench, 2026-12)', () => {
  const MIN = 60;
  const MISSION = 'ab'.repeat(16);
  const kite = newSecretKey();
  const kitePub = publicKeyOf(kite);
  const raven = newSecretKey();
  const ravenPub = publicKeyOf(raven);
  const NOW = () => Math.floor(Date.now() / 1000);
  /** A sign-on pressed at `at`, or one the phone restated, checking in every 30 minutes. */
  const signOn = (who: Uint8Array, callsign: string, at: number, extra: Record<string, unknown> = {}) =>
    finalizeEvent(
      buildSignal(who, to, 'on-station', {
        callsign, area: 'with the team', expected_duration: 6 * 3600,
        routine_interval: 30 * MIN, share_position: false, position: null, ...extra
      } as never, at),
      who
    );
  const rowOf = (b: typeof board, pub: string, now: number) => b.entriesAt(now).find((e) => e.operator === pub);
  /** The board after this laptop's page reloads: a fresh module, the same storage. */
  const reloaded = async () => {
    vi.resetModules();
    const fresh = (await import('./board.svelte')).board;
    fresh.start();
    await settle();
    return fresh;
  };

  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      key: (i: number) => [...store.keys()][i] ?? null,
      get length() { return store.size; },
      clear: () => store.clear()
    });
    // A team checking in every 30 minutes with 15 minutes' grace, with Kite let in; Raven is not on it.
    localStorage.setItem('navcom.wipeable', JSON.stringify({
      internal_held: {
        [MISSION]: {
          id: MISSION, visibility: 'internal', label: 'Night', key: '00'.repeat(32), watch: watchPub,
          cadence: 30, grace: 15, precision: 'coarse', startedAt: NOW() - 3 * 3600, ends: NOW() + 86_400,
          keepDays: 0, holderNames: ['Watch'], links: []
        }
      },
      internal_roster: {
        [MISSION]: [{ pubkey: kitePub, callsign: 'Kite', print: null, joinedAt: NOW() - 3 * 3600, lastSignOn: NOW() - 3 * 3600, mark: null }]
      }
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('marks a member past their time by the team’s grace, and anybody else by the watch’s', () => {
    const now = NOW();
    // Both signed on 50 minutes ago and have not checked in since: due 20 minutes ago.
    deliver(signOn(kite, 'Kite', now - 50 * MIN));
    deliver(signOn(raven, 'Raven', now - 50 * MIN));
    expect(rowOf(board, kitePub, now)?.status).toBe('overdue');
    expect(rowOf(board, ravenPub, now)?.status).toBe('active');
    // Ten minutes earlier, Kite was inside the team's 15.
    expect(rowOf(board, kitePub, now - 10 * MIN)?.status).toBe('active');
  });

  it('with no team open, reads every row by the watch’s grace, as it always did', () => {
    localStorage.clear();
    const now = NOW();
    deliver(signOn(kite, 'Kite', now - 50 * MIN));
    expect(rowOf(board, kitePub, now)?.status).toBe('active');
  });

  it('keeps a member who is out and silent on a reloaded board, past their time from the check-in they pressed', async () => {
    const now = NOW();
    deliver(signOn(kite, 'Kite', now - 70 * MIN));
    // Kite checks in once, by a tap, then is heard no more.
    deliver(finalizeEvent(buildSignal(kite, to, 'routine', {}, now - 55 * MIN), kite));
    const fresh = await reloaded();
    const row = rowOf(fresh, kitePub, now);
    expect(row, 'Kite, out and silent, is not on the reloaded board').toBeDefined();
    expect(row).toMatchObject({ callsign: 'Kite', routine_due: now - 25 * MIN, last_contact: now - 55 * MIN, status: 'overdue' });
    // Read, never kept: the board still holds nothing it was not told.
    expect(fresh.heardSignOn(kitePub)).toBe(false);
    fresh.forget();
  });

  it('never shows a member whose last word was a stand-down, in whatever order the two arrive', async () => {
    const now = NOW();
    deliver(signOn(kite, 'Kite', now - 70 * MIN));
    deliver(finalizeEvent(buildSignal(kite, to, 'stood-down', {}, now - 20 * MIN), kite));
    let fresh = await reloaded();
    expect(rowOf(fresh, kitePub, now)).toBeUndefined();
    // A relay hands a reloaded board the stand-down first and the older sign-on after: still home.
    fresh.forget();
    fresh = await reloaded();
    deliver(signOn(kite, 'Kite', now - 70 * MIN));
    fresh.forget();
    fresh = await reloaded();
    expect(rowOf(fresh, kitePub, now)).toBeUndefined();
    // Out again by a later sign-on: shown again.
    deliver(signOn(kite, 'Kite', now - 10 * MIN));
    fresh.forget();
    fresh = await reloaded();
    expect(rowOf(fresh, kitePub, now)?.status).toBe('active');
    fresh.forget();
  });

  it('shows nobody this team does not keep: a key that is not on it is shown only while this board hears it', async () => {
    const now = NOW();
    deliver(signOn(raven, 'Raven', now - 70 * MIN));
    expect(rowOf(board, ravenPub, now)).toBeDefined();
    const fresh = await reloaded();
    expect(rowOf(fresh, ravenPub, now)).toBeUndefined();
    fresh.forget();
  });

  it('puts their own row in the kept one’s place once this board hears them, one row each', async () => {
    const now = NOW();
    deliver(signOn(kite, 'Kite', now - 70 * MIN));
    const fresh = await reloaded();
    deliver(signOn(kite, 'Kite', now - 5, { restated: true, checked_in_at: now - 70 * MIN }));
    const rows = fresh.entriesAt(now).filter((e) => e.operator === kitePub);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ last_contact: now - 5, routine_due: now - 40 * MIN, status: 'overdue' });
    expect(fresh.heardSignOn(kitePub)).toBe(true);
    fresh.forget();
  });

  it('reads their Distress on their row, kept or heard', async () => {
    const now = NOW();
    deliver(signOn(kite, 'Kite', now - 70 * MIN));
    const fresh = await reloaded();
    deliver(finalizeEvent(buildDistress(kite, to, { position: null, area: 'with the team' }, now - 5), kite));
    expect(rowOf(fresh, kitePub, now)?.status).toBe('distress');
    fresh.forget();
  });
});
