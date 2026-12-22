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
vi.mock('./pq.svelte', () => ({ kemKeys: () => ({}), publishOwnKey: () => {} }));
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
    // A minute slow, as far as a relay keeping strfry's rules takes. Measured against their own
    // timestamp this read as unknown while they were actively out — and a buddy watching them
    // would have acted on that.
    const theirs = Math.floor(Date.now() / 1000) - 60;
    deliver(heartbeat(theirs));
    expect(presence.out.map((p) => p.callsign)).toContain('Raven');
    expect(presence.unknown.map((p) => p.callsign)).not.toContain('Raven');
  });

  it('ten minutes slow, on a relay that took it, reads older by what is past 75 s, never younger (R5)', async () => {
    // strfry refuses it, and a phone that measured its clock stamps on the measurement. A relay that
    // took it anyway cannot be told from one holding a correct clock's beat ten minutes: the reader
    // caps it at its stamp plus 75 s rather than read it as new [core `dateEvent`].
    vi.resetModules();
    const { presence: fresh } = await import('./presence.svelte');
    fresh.start();
    eose();
    const now = Math.floor(Date.now() / 1000);
    deliver(heartbeat(now - 600));
    const raven = fresh.lastHeard.find((p) => p.callsign === 'Raven')!;
    expect(raven.dated.sentBasis).toBe('live');
    expect(raven.heard).toBe(now - 600 + 75);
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

  /*
   * Kept for the tab, a peer's last place had no end on a watch held all night. The owner's ruling C2
   * (2026-12-22): kept until the time they gave in their own heartbeat, and then gone -- the end is
   * their own act, and never a judgement about them [invariant 3].
   */
  it('is kept where they were last heard until the time they gave, and then let go', async () => {
    vi.useFakeTimers();
    try {
      const p = await opened();
      const t0 = Math.floor(Date.now() / 1000);
      // Back in ten minutes, they said.
      deliver(buildPresence(raven, [myPubkey], { callsign: 'Raven', status: 'out', area: null, until: t0 + 600, position: at }, t0)[0]!);
      vi.advanceTimersByTime(4 * 60 * 1000);
      expect(p.out.map((x) => x.callsign), 'three heartbeats missed').not.toContain('Raven');
      expect(p.lastHeard.map((x) => x.callsign), 'their last place, kept').toEqual(['Raven']);
      vi.advanceTimersByTime(6 * 60 * 1000 - 1000);
      expect(p.lastHeard.map((x) => x.callsign)).toEqual(['Raven']);
      vi.advanceTimersByTime(1000);
      expect(p.lastHeard, 'past the time they gave').toEqual([]);
      // Not a judgement: Status names them as nothing heard, as it does anybody quiet.
      expect(p.unknown.map((x) => x.callsign)).toContain('Raven');
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads the time they gave on this phone’s clock, whatever theirs says', async () => {
    vi.useFakeTimers();
    try {
      const p = await opened();
      const t0 = Math.floor(Date.now() / 1000);
      // Their phone runs ten minutes fast; "back in ten minutes" is ten of ours, not twenty.
      deliver(buildPresence(raven, [myPubkey], { callsign: 'Raven', status: 'out', area: null, until: t0 + 600 + 600, position: at }, t0 + 600)[0]!);
      vi.advanceTimersByTime(10 * 60 * 1000 - 1000);
      expect(p.lastHeard.map((x) => x.callsign)).toEqual(['Raven']);
      vi.advanceTimersByTime(1000);
      expect(p.lastHeard).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stays while they are still heard, past the time they gave', async () => {
    vi.useFakeTimers();
    try {
      const p = await opened();
      const t0 = Math.floor(Date.now() / 1000);
      deliver(buildPresence(raven, [myPubkey], { callsign: 'Raven', status: 'out', area: null, until: t0 + 60, position: at }, t0)[0]!);
      vi.advanceTimersByTime(120_000);
      const t1 = Math.floor(Date.now() / 1000);
      deliver(buildPresence(raven, [myPubkey], { callsign: 'Raven', status: 'out', area: null, until: t0 + 60, position: at }, t1)[0]!);
      expect(p.lastHeard.map((x) => x.callsign), 'heard now, though past their time').toEqual(['Raven']);
      vi.advanceTimersByTime(181_000);
      expect(p.lastHeard, 'quiet, and past their time').toEqual([]);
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

  /*
   * The last heartbeat heard live bounds a kept one, and only ever makes it older (S2 decision §1.1,
   * Adv F7). A learned offset that made one younger carried a step in their clock into every reading
   * after it: a phone whose clock was set back read ten minutes old for the rest of the night.
   */
  it('is never dated later than their last heartbeat heard live allows', async () => {
    vi.useFakeTimers();
    try {
      const p = await opening();
      eose();
      const t0 = Math.floor(Date.now() / 1000);
      // Ten minutes fast, heard live: it arrived 600 s before its stamp.
      deliver(heartbeat(t0 + 600));
      vi.advanceTimersByTime(120_000);
      // The screen changes; the next subscription is handed one they sent a minute after. Its stamp
      // is ahead of its arrival, and by itself it would read as just sent.
      p.stop();
      p.start();
      deliver(heartbeat(t0 + 600 + 60));
      expect(p.lastHeard[0]!.heard).toBe(t0 + 60 + 15);
      expect(p.lastHeard[0]!.dated.sentBasis).toBe('about');
      expect(p.out.map((x) => x.callsign)).toContain('Raven');
    } finally {
      vi.useRealTimers();
    }
  });

  it('and no heartbeat heard live makes a kept one younger than its own stamp', async () => {
    vi.useFakeTimers();
    try {
      const p = await opening();
      eose();
      const t0 = Math.floor(Date.now() / 1000);
      // A minute slow, heard live.
      deliver(heartbeat(t0 - 60));
      vi.advanceTimersByTime(120_000);
      p.stop();
      p.start();
      deliver(heartbeat(t0 - 60 + 60));
      expect(p.lastHeard[0]!.heard).toBe(t0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('once the relay says what it kept is over, what comes is dated live: by its arrival, never more than 75 s past its stamp', async () => {
    const p = await opening();
    eose();
    const now = Math.floor(Date.now() / 1000);
    deliver(heartbeat(now - 30));
    expect(p.lastHeard[0]!.dated.sentBasis).toBe('live');
    expect(p.lastHeard[0]!.heard).toBeGreaterThanOrEqual(now);
    expect(p.out.map((x) => x.callsign)).toContain('Raven');
  });

  it('a beat a relay held, handed over live, is not read as just heard', async () => {
    const p = await opening();
    eose();
    const now = Math.floor(Date.now() / 1000);
    deliver(heartbeat(now - 240));
    expect(p.lastHeard[0]!.heard).toBe(now - 240 + 75);
  });
});
