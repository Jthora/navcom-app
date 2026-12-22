/**
 * Who else is out, as this device sees it.
 *
 * The thing that matters here is what *silence* is allowed to mean. A peer we have not heard
 * from is unknown — never home, never in trouble — and how long it has been since we heard
 * from them is a question only this phone can answer.
 */

import { describe, expect, it, beforeEach, vi } from 'vitest';
import type { Event } from 'nostr-tools/core';
import { buildPresence, newSecretKey, publicKeyOf } from '@navcom/core';

const me = newSecretKey();
const myPubkey = publicKeyOf(me);
const raven = newSecretKey();
const ravenPubkey = publicKeyOf(raven);

let deliver: (event: Event) => void = () => {};
/** The relay saying end-of-stored-events: what it sends after is live, and before it was kept. */
let eose: () => void = () => {};

vi.mock('./identity', () => ({
  loadIdentity: () => ({ secretKey: me, pubkey: myPubkey, callsign: 'Wren' })
}));
vi.mock('./peers', () => ({
  peers: () => [{ pubkey: ravenPubkey, callsign: 'Raven', since: 0 }],
  peerPubkeys: () => [ravenPubkey],
  buddies: () => []
}));
vi.mock('./relays', () => ({ relays: () => ['wss://fake.relay'] }));
vi.mock('./pq.svelte', () => ({ kemKeys: () => ({}) }));
vi.mock('./pool', () => ({
  pool: () => ({
    subscribeMany: (_u: string[], _f: unknown, p: { onevent: (e: Event) => void; oneose?: () => void }) => {
      deliver = p.onevent;
      eose = p.oneose ?? (() => {});
      return { close: () => {} };
    },
    publish: () => [Promise.resolve('ok')]
  })
}));

const { presence } = await import('./presence.svelte');

/** A heartbeat from Raven, stamped with whatever Raven's phone thinks the time is. */
const heartbeat = (theirClock: number): Event =>
  buildPresence(raven, [myPubkey], {
    callsign: 'Raven', status: 'out', area: 'north side', until: theirClock + 3600
  }, theirClock)[0]!;

beforeEach(() => {
  presence.stop();
  presence.start();
  // Heard live unless a test says otherwise.
  eose();
});

describe("a peer whose phone has the wrong time", () => {
  it('is still out when their clock runs slow', () => {
    // Ten minutes slow. Measured against their own timestamp this read as unknown while
    // they were actively out — and a buddy watching them would have acted on that.
    const theirs = Math.floor(Date.now() / 1000) - 600;
    deliver(heartbeat(theirs));
    expect(presence.out.map((p) => p.callsign)).toContain('Raven');
    expect(presence.unknown.map((p) => p.callsign)).not.toContain('Raven');
  });

  it('goes unknown on our silence, not on their clock', () => {
    // An hour fast, and they stopped half an hour ago. Measured against their timestamp
    // this read as OUT — telling a buddy somebody is fine when nothing has been heard,
    // which is the one thing this module says it will never do.
    vi.useFakeTimers();
    try {
      deliver(heartbeat(Math.floor(Date.now() / 1000) + 3600));
      expect(presence.out.map((p) => p.callsign)).toContain('Raven');

      vi.advanceTimersByTime(31 * 60 * 1000);
      expect(presence.out.map((p) => p.callsign)).not.toContain('Raven');
      expect(presence.unknown.map((p) => p.callsign)).toContain('Raven');
    } finally {
      vi.useRealTimers();
    }
  });

  it('still uses their clock to order two of their own heartbeats', () => {
    // It is the only thing that can say which of two came later, and relays deliver out of
    // order as a matter of course.
    const theirs = Math.floor(Date.now() / 1000);
    deliver(heartbeat(theirs));
    const stale = buildPresence(raven, [myPubkey], {
      callsign: 'Raven', status: 'stood-down', area: null, until: theirs
    }, theirs - 300)[0]!;
    deliver(stale);
    expect(presence.out.map((p) => p.callsign)).toContain('Raven');
  });
});

describe('the outgoing heartbeat', () => {
  it('is not stopped by the screen that stops the listening', () => {
    /*
     * `presence.stop()` is the Status screen's `onMount` cleanup, and it used to clear the beat
     * as well as the subscription. So the first time an operator left Status for any other
     * screen, their own heartbeat stopped while they were still out — and three minutes later
     * every paired peer moved them to `unknown · nothing heard`, where a buddy who agreed to
     * watch could no longer tell a flat battery from trouble.
     */
    vi.useFakeTimers();
    let beats = 0;
    presence.beat(() => {
      beats++;
      return { callsign: 'Wren', status: 'out', area: 'north side', until: 0 };
    });

    presence.stop();
    vi.advanceTimersByTime(180_000);
    expect(beats, 'the beat belongs to the patrol, not to a screen').toBeGreaterThan(0);

    // It ends where the patrol does.
    presence.stopBeat();
    const after = beats;
    vi.advanceTimersByTime(180_000);
    expect(beats).toBe(after);
    vi.useRealTimers();
  });
});

/*
 * `out` lets a peer go at three missed heartbeats, before the map's five minutes to hollow, so a phone
 * that stopped vanished from the map rather than staying where it was last heard (map audit LC4).
 */
describe('a peer who stops being heard', () => {
  /** Presence as a page that has just opened has it: nothing heard yet. */
  async function opened() {
    vi.resetModules();
    const { presence: fresh } = await import('./presence.svelte');
    fresh.start();
    eose();
    return fresh;
  }
  const at = { lat: 40.7506, lon: -73.9935, precision_m: 500 };
  const beat = (theirClock: number, status: 'out' | 'stood-down' = 'out'): Event =>
    buildPresence(raven, [myPubkey], { callsign: 'Raven', status, area: null, until: theirClock + 3600, position: at }, theirClock)[0]!;

  it('leaves the list of who is out at three minutes, and stays where they were last heard for the map', async () => {
    vi.useFakeTimers();
    try {
      const p = await opened();
      deliver(beat(Math.floor(Date.now() / 1000)));
      expect(p.lastHeard.map((x) => x.callsign)).toEqual(['Raven']);

      vi.advanceTimersByTime(4 * 60 * 1000);
      expect(p.out.map((x) => x.callsign)).not.toContain('Raven');
      expect(p.unknown.map((x) => x.callsign)).toContain('Raven');
      // Where, and when this phone heard it; what the map draws hollow beside the time.
      expect(p.lastHeard.map((x) => [x.callsign, x.payload.position])).toEqual([['Raven', at]]);
      expect(Math.floor(Date.now() / 1000) - p.lastHeard[0]!.heard).toBe(240);
    } finally {
      vi.useRealTimers();
    }
  });

  it('is not kept once they said they were home', async () => {
    const p = await opened();
    const now = Math.floor(Date.now() / 1000);
    deliver(beat(now - 30));
    deliver(beat(now, 'stood-down'));
    expect(p.lastHeard).toEqual([]);
  });
});

/*
 * A relay keeps ephemeral presence for a while (strfry, five minutes) and hands it over as a subscription
 * opens. It was read as heard now, so a phone that had been silent four minutes read as just heard on a
 * screen that had just opened (map audit LF11, 2026-12-22).
 */
describe('a heartbeat a relay kept from before this phone was listening', () => {
  async function opening() {
    vi.resetModules();
    const { presence: fresh } = await import('./presence.svelte');
    fresh.start();
    return fresh;
  }

  it('is dated by when it was sent, not as just heard', async () => {
    const p = await opening();
    const now = Math.floor(Date.now() / 1000);
    deliver(heartbeat(now - 240));
    expect(p.out.map((x) => x.callsign)).not.toContain('Raven');
    expect(p.lastHeard.map((x) => [x.callsign, x.heard])).toEqual([['Raven', now - 240]]);
  });

  it('kept from half a minute ago, is still out', async () => {
    const p = await opening();
    const now = Math.floor(Date.now() / 1000);
    deliver(heartbeat(now - 30));
    expect(p.out.map((x) => x.callsign)).toContain('Raven');
  });

  it('is never dated later than now, whatever their clock says', async () => {
    const p = await opening();
    const now = Math.floor(Date.now() / 1000);
    deliver(heartbeat(now + 3600));
    expect(p.lastHeard[0]!.heard).toBeLessThanOrEqual(Math.floor(Date.now() / 1000));
    expect(p.lastHeard[0]!.heard).toBeGreaterThanOrEqual(now);
  });

  it('is moved into our clock by the skew measured from them live', async () => {
    vi.useFakeTimers();
    try {
      const p = await opening();
      eose();
      const t0 = Math.floor(Date.now() / 1000);
      // Ten minutes slow, heard live: their clock is measured.
      deliver(heartbeat(t0 - 600));
      vi.advanceTimersByTime(120_000);
      // The screen changes; the next subscription is handed one they sent a minute after.
      p.stop();
      p.start();
      deliver(heartbeat(t0 - 600 + 60));
      expect(p.lastHeard[0]!.heard).toBe(t0 + 60);
      expect(p.out.map((x) => x.callsign)).toContain('Raven');
    } finally {
      vi.useRealTimers();
    }
  });

  it('once the relay says what it kept is over, what comes is heard now', async () => {
    const p = await opening();
    eose();
    const now = Math.floor(Date.now() / 1000);
    deliver(heartbeat(now - 240));
    expect(p.out.map((x) => x.callsign)).toContain('Raven');
  });
});
