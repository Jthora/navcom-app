/**
 * Who else is out, as this device sees it.
 *
 * Derived, never held. Each phone builds its own picture from the presence events it can
 * decrypt — there is no server-side list, nothing is persisted, and it expires on its own.
 *
 * **Absence reads as unknown**, never as home and never as in trouble. A peer whose
 * heartbeat stops has a flat battery, no signal, or a phone in a pocket, and the system
 * saying anything more than "I do not know" would be inventing a fact [invariant 3].
 */

import type { Event } from 'nostr-tools/core';
import {
  buddyState,
  buildPresence,
  dateEvent,
  KIND_PEER_PRESENCE,
  onEventClock,
  readPresence,
  senderSeconds,
  supersedes,
  type BuddyState,
  type Dated,
  type LocalInstant,
  type PresencePayload,
  type SenderSeconds
} from '@navcom/core';
import { loadIdentity } from './identity';
import { buddies, peerPubkeys, peers } from './peers';
import { relays } from './relays';
import { sendRoutine } from './refusing.svelte';
import { subscribeLive } from './subscribe';
import { kemKeys } from './pq.svelte';
import { onWipe } from './storage';
import { measuredClock } from './measured-clock';

/** How often presence is republished, and therefore how quickly a peer appears. */
export const HEARTBEAT_SECONDS = 60;

/**
 * How many missed heartbeats before a peer reads as unknown.
 *
 * Three rather than one: a single missed beat is a subway, a lift, or a relay hiccup, and
 * flipping somebody to "unknown" every time they walk past a building would make the whole
 * view worthless.
 */
const MISSES_BEFORE_UNKNOWN = 3;

export interface PeerPresence {
  pubkey: string;
  /** What you call them, from your own peer list. Never what they call themselves. */
  callsign: string;
  payload: PresencePayload;
  /**
   * What their phone said the time was. **Never read against this phone's clock**, which the type
   * enforces: a number chosen by another device, on a clock that can be minutes off or set mid-night.
   * A peer with a slow clock read as *unknown* while they were actively out, and one with a fast clock
   * as *out* for half an hour after they had stopped, which tells a buddy somebody is fine when nothing
   * has been heard. Read only through {@link dated}.
   */
  at: SenderSeconds;
  /** This heartbeat on this phone's clock [core `dateEvent`]: when it was sent, its fix, their deadline. */
  dated: Dated;
  /**
   * When it was sent, on this phone's wall clock, in whole seconds: what staleness is measured from.
   * Heard live, when it arrived, and never later than its stamp allows; kept by a relay from before
   * this phone was listening, when it was sent and never later than it arrived, marked *about* in
   * `dated` (map audit LF11).
   *
   * The only honest answer to *"how long since I heard from them"* is one this phone can
   * observe. Somebody else's clock is not evidence about our own silence.
   */
  heard: number;
  /**
   * When their fix was taken, on this phone's wall clock, in whole seconds: when it was sent, less how
   * long before that their phone took it, both read on their own clock (map audit LF4, the peers'
   * side). Null where it cannot be known -- a fix with no time, or none that is one -- which is never
   * current [invariant 7].
   */
  fixAt: number | null;
  /** The time they gave to be back, on this phone's wall clock: what was left when they said it. */
  untilAt: number | null;
}

let seen = $state<Record<string, PeerPresence>>({});

/**
 * Each peer's last live sample: how far after its stamp their latest heartbeat heard live arrived, and
 * when. **Only ever makes a kept heartbeat older** [core `dateEvent` `d_last`]: a learned offset that
 * made anything younger carried a step in their clock into every reading after it (S2 decision §1.1).
 * In memory, gone on a reload, a wipe or a burn.
 */
const samples = new Map<string, { at: number; d: number }>();

/**
 * Whether this phone still holds where a peer was, at `now`: while they are heard (three missed
 * heartbeats, as `out`), and once they are not, until the time they gave to be back (C2).
 */
function kept(p: PeerPresence, now: number): boolean {
  if (p.heard >= now - HEARTBEAT_SECONDS * MISSES_BEFORE_UNKNOWN) return true;
  return p.untilAt !== null && now < p.untilAt;
}

/** This phone's clocks now, read together, in seconds. */
function localNow(): LocalInstant {
  const wall = Date.now();
  return { wall: wall / 1000, mono: (typeof performance !== 'undefined' ? performance.now() : wall) / 1000 };
}
let connected = $state(false);
let closer: { close(): void } | null = null;
let beat: ReturnType<typeof setInterval> | null = null;

export const presence = {
  /** Everyone heard from recently enough to say anything about. */
  get out(): PeerPresence[] {
    const cutoff = Math.floor(Date.now() / 1000) - HEARTBEAT_SECONDS * MISSES_BEFORE_UNKNOWN;
    return Object.values(seen)
      .filter((p) => p.heard >= cutoff && p.payload.status === 'out')
      .sort((a, b) => a.callsign.localeCompare(b.callsign));
  },

  /**
   * Everybody heard saying they were out, for the map, which keeps a peer where they were last heard
   * (map audit LC4, 2026-12-22) **until the time they gave to be back, and then lets them go** (the
   * owner's ruling C2, 2026-12-22).
   *
   * `out` lets somebody go at three missed heartbeats, before the map's five minutes to hollow, so a
   * phone that stopped vanished from the map instead of staying where it was last heard, and that last
   * place is the one worth having. The map says when, and nothing more [invariant 3]. Kept for the rest
   * of the tab, it had no end at all on a watch: a second bend of *never where you were*. Its end is
   * now their own word, the `until` in their own heartbeat, read on this phone's clock as what was left
   * when they said it [core `dateEvent`]. Somebody still being heard is current, not last known, and
   * stays whatever their time. Only what this tab holds in memory, as everything here is: nothing is
   * written down, a reload forgets it, a wipe or a burn ends it, and nobody unpaired since is on it.
   */
  get lastHeard(): PeerPresence[] {
    const paired = new Set(peerPubkeys());
    const now = Math.floor(Date.now() / 1000);
    return Object.values(seen)
      .filter((p) => p.payload.status === 'out' && paired.has(p.pubkey) && kept(p, now))
      .sort((a, b) => a.callsign.localeCompare(b.callsign));
  },

  /**
   * Peers we have not heard from lately.
   *
   * Reported as unknown, deliberately and by name. Leaving them off the screen entirely
   * would read as "not out", which is a claim nobody made.
   */
  get unknown(): { pubkey: string; callsign: string }[] {
    const cutoff = Math.floor(Date.now() / 1000) - HEARTBEAT_SECONDS * MISSES_BEFORE_UNKNOWN;
    return peers()
      .filter((p) => {
        const last = seen[p.pubkey];
        return !last || last.heard < cutoff;
      })
      .map((p) => ({ pubkey: p.pubkey, callsign: p.callsign }));
  },

  get connected(): boolean {
    return connected;
  },

  /** Starts listening. Safe to call repeatedly. */
  start(): void {
    const identity = loadIdentity();
    const urls = relays();
    if (!identity || urls.length === 0 || peerPubkeys().length === 0) return;

    closer?.close();
    closer = subscribeLive(
      urls,
      { kinds: [KIND_PEER_PRESENCE], '#p': [identity.pubkey] },
      {
        onevent: (event: Event, _url: string, how: { stored: boolean }) => {
          const read = readPresence(identity.secretKey, event, peerPubkeys());
          if (!read) return;
          const known = peers().find((p) => p.pubkey === read.from);
          if (!known) return;

          /*
           * On this phone's clock [core `dateEvent`]. Heard live, when it arrived, never later than its
           * stamp allows. One a relay kept and handed over as the subscription opened (strfry keeps
           * ephemeral events five minutes) was sent before this phone was listening, and read as heard
           * now it made a phone silent for four minutes look just heard (map audit LF11, 2026-12-22):
           * it is dated by when they sent it, never later than it arrived, and never later than their
           * last heartbeat heard live allows [subscribe.ts `stored`].
           */
          const at = senderSeconds(read.at);
          const position = read.payload.position as { at?: unknown } | undefined;
          const dated = dateEvent({
            created_at: at,
            received: localNow(),
            stored: how.stored,
            self: measuredClock.offset(),
            d_last: samples.get(read.from)?.d ?? null,
            ...(position && 'at' in position ? { fixAt: position.at } : {}),
            deadlines: { until: read.payload.until }
          });
          if (dated.sentBasis === 'live' && dated.sample !== null) {
            const last = samples.get(read.from);
            if (!last || dated.sent.wall >= last.at) samples.set(read.from, { at: dated.sent.wall, d: dated.sample });
          }

          // Out-of-order delivery is normal on relays. An older heartbeat must not overwrite a newer
          // one and make somebody look stale who is not -- and their stamp alone cannot say which is
          // older once their clock can step [core `supersedes`].
          const existing = seen[read.from];
          if (existing && !supersedes({ created_at: at, sent: dated.sent, sentBasis: dated.sentBasis }, { created_at: existing.at, sent: existing.dated.sent, sentBasis: existing.dated.sentBasis })) {
            return;
          }

          // And whoever is neither heard nor inside the time they gave is let go from memory too (C2).
          const now = Math.floor(Date.now() / 1000);
          const still = Object.fromEntries(Object.entries(seen).filter(([, p]) => p.payload.status !== 'out' || kept(p, now)));
          seen = {
            ...still,
            [read.from]: {
              pubkey: read.from,
              callsign: known.callsign,
              payload: read.payload,
              at,
              dated,
              heard: Math.floor(dated.sent.wall),
              fixAt: dated.fix ? Math.floor(dated.fix.wall) : null,
              untilAt: dated.until ? Math.floor(dated.until.wall) : null
            }
          };
        }
      }
    );
    connected = true;
  },

  /**
   * Who has told you they are watching for you tonight.
   *
   * Only what they said — never inferred from you watching them. Two people can each think
   * they are the one keeping an eye out, and the app must not paper over that by assuming
   * symmetry nobody agreed to.
   */
  get watchingYou(): string[] {
    const cutoff = Math.floor(Date.now() / 1000) - HEARTBEAT_SECONDS * MISSES_BEFORE_UNKNOWN;
    return Object.values(seen)
      .filter((p) => p.payload.watching === true && p.heard >= cutoff)
      .map((p) => p.callsign)
      .sort();
  },

  /** What a buddy's phone should say about them. Never anything that reads as an alarm. */
  stateOf(p: PeerPresence, now = Math.floor(Date.now() / 1000)): BuddyState {
    // Their deadline as what was left when they said it, from when this phone dates the saying.
    return buddyState(p.payload, p.heard, now, p.untilAt === null ? {} : { untilAt: p.untilAt });
  },

  /** Publishes where you are to the peers you paired with, and to nobody else. */
  async announce(payload: PresencePayload): Promise<void> {
    const identity = loadIdentity();
    const urls = relays();
    const to = peerPubkeys();
    if (!identity || urls.length === 0 || to.length === 0) return;

    // `watching` differs by recipient. Telling every peer you are watching them when you
    // are watching one would be a lie told to several people at once.
    const watched = new Set(buddies().map((b) => b.pubkey));
    /*
     * On the measured clock: a `20913` is ephemeral, and strfry refuses one a minute behind its own. And
     * the time they gave to be back, and when their fix was taken, on the same clock as the stamp (S2
     * S-6), so a peer reads both as intervals from it: one read for the whole beat.
     */
    const clock = measuredClock.event();
    const sealed = onEventClock(payload, clock);
    const events = buildPresence(
      identity.secretKey,
      to,
      (peer) => ({ ...sealed, watching: watched.has(peer) }),
      clock.created_at,
      kemKeys()
    );
    // Settled, not raced: one peer's relay failing must not stop the others being told. Routine, so
    // a relay refusing this phone for volume is left alone until it cools down [refusing].
    await Promise.allSettled(events.map((e) => sendRoutine(urls, e)));
  },

  /** Republishes on a heartbeat, because relays store none of this. */
  beat(payload: () => PresencePayload | null): void {
    if (beat) clearInterval(beat);
    beat = setInterval(() => {
      const p = payload();
      if (p) void this.announce(p);
    }, HEARTBEAT_SECONDS * 1000);
  },

  /**
   * Stops **listening**. The outgoing beat is not ended here, and that is the fix.
   *
   * This cleared the interval too, and the only caller is the Status screen's `onMount`
   * cleanup — so the first time an operator left Status for any other screen, their own
   * heartbeat stopped while they were still out. Nothing restarted it: `start()` touches only
   * the subscription, and only a fresh `signOn()` calls `beat()`. Three minutes later every
   * paired peer moved them to `unknown · nothing heard`, and a buddy who agreed to watch could
   * no longer tell a flat battery from trouble.
   *
   * The asymmetry was the tell: `stopListed()`, the public board's beat, is deliberately absent
   * from that cleanup for exactly this reason.
   */
  stop(): void {
    closer?.close();
    closer = null;
    connected = false;
  },

  /** Ends the outgoing heartbeat. Belongs to the patrol: stand-down, or a wipe. */
  stopBeat(): void {
    if (beat) clearInterval(beat);
    beat = null;
  },

  /**
   * Everybody heard tonight, gone, and nothing more heard or sent: for a panic wipe and a burn
   * [invariant 5].
   *
   * Nothing forgot `seen`. The wipe screen stops the patrol and the watch it can name, and goes back
   * to Status without a reload, so the tab that wiped went on drawing peers' callsigns and where they
   * were, on Status and on the map — and the map keeps a peer who stopped for the rest of the night
   * (map audit F4, 2026-12-22). A wipe leaves the pairing, so a screen that listens again hears them
   * afresh; a burn leaves nobody to hear.
   */
  forget(): void {
    this.stop();
    this.stopBeat();
    seen = {};
    samples.clear();
  }
};

/*
 * Through `onWipe` rather than the wipe screen, so a wipe or a burn in this tab, another one, or while
 * this page sat in the back-forward cache ends it all the same [`wiped-elsewhere.ts`].
 */
onWipe(() => presence.forget());
