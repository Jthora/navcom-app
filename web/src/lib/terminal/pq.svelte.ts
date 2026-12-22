/**
 * Post-quantum keys: publishing your own, and collecting the ones you can use.
 *
 * ## Publishing
 *
 * Your ML-KEM public key is derived from your identity secret, so there is nothing to
 * generate or back up — but nobody can send you covered messages until they have it, and
 * they get it from a relay. Publishing is therefore something this device does quietly
 * whenever it is running, not something an operator has to know about: except while a
 * sign-on is held near where it was made, when nothing leaves [`publishOwnKey`].
 *
 * ## Collecting
 *
 * For every pubkey this device might send to: peers, and whoever holds the watch. Cached in
 * the accruing tier, because a bundle is derived from an identity and does not change —
 * refetching it nightly would be traffic for nothing.
 *
 * A cached key is only ever accepted if it was signed by the pubkey it claims to be for
 * [`readKeyBundle`], so a hostile relay cannot substitute one. What it **can** do is serve
 * nothing, and let the sender fall back to classical. That is why the fallback is reported.
 */

import type { Event } from 'nostr-tools/core';
import { buildKeyBundle, KIND_KEY_BUNDLE, readKeyBundle } from '@navcom/core';
import { loadIdentity } from './identity';
import { loadConfig } from './config';
import { contactPubkey } from './card';
import { peerPubkeys } from './peers';
import { relays, watchRelays } from './relays';
import { pool } from './pool';
import { subscribeLive } from './subscribe';
import { get, set } from './storage';

const FIELD = 'kem_keys';

let known = $state<Record<string, string>>({});
let closer: { close(): void } | null = null;

/** Everybody this device might send to: peers, and the watch with its holders and executor. */
function sendsTo(): { peerKeys: string[]; watchKeys: string[]; wanted: string[] } {
  const config = loadConfig();
  const once = (k: string, i: number, all: string[]) => all.indexOf(k) === i;
  const peerKeys = peerPubkeys().filter(once);
  // The executor's own key where the watch names one [G3]: an acknowledgement and a request to
  // wake the others are sealed to it too, and its wrap stays classical until its key is here.
  const watchKeys = (config ? [config.pubkey, ...config.holders, ...(config.executor ? [config.executor] : [])] : [])
    .filter(once);
  return { peerKeys, watchKeys, wanted: [...peerKeys, ...watchKeys].filter(once) };
}

/**
 * Whether tonight's sign-on is still held by the departure rule [S3 decision memo §1.5]: read from the
 * sign-on as the session keeps it, so that no caller has to remember to ask.
 */
function signOnHeld(): boolean {
  return get<{ held?: unknown }>('wipeable', 'signon')?.held === true;
}

/**
 * Ours, so anybody who can reach us can cover their messages from the first one.
 *
 * **Not while a sign-on is held.** A bundle is a key and nothing else, but it is signed with the
 * operator's key and carries the moment it was made, and Status opens, and so published it, as a
 * sign-on lands. Under the departure rule nothing leaves near the door, the sign-on included,
 * because the press's own time is the anchor (memo §1.5); a bundle stamped that second, on the
 * relays the watch reads, gave the anchor back (caught by `e2e/departure-hold.spec.ts`, which counts
 * every event the operator's key signs). So it waits like everything else, and goes once the hold
 * ends [`session.svelte.ts` `announce`]: after a Distress that ended it, never before.
 *
 * The key is usually on the relays already, from any earlier night: holding the republish costs a
 * fresh copy of something already there, and nobody's messages to this operator in the meantime.
 *
 * **Nobody to talk to means nothing is published.** An earlier version published the bundle
 * unconditionally, so an operator who had paired with nobody and configured no watch still put a
 * signed event carrying their pubkey onto two strangers' relays every time they opened the app.
 * **That operator is the common case**, and the design's whole position is that they generate
 * nothing. A key bundle is only ever useful to somebody who might send to us, so it goes up when
 * such a person exists: a peer, a watch, or a published card that lets a stranger ask. Caught by a
 * browser test counting sockets, which is the only way this would ever have been noticed.
 */
export function publishOwnKey(): void {
  const identity = loadIdentity();
  const urls = relays();
  if (!identity || urls.length === 0 || signOnHeld()) return;
  if (sendsTo().wanted.length === 0 && !contactPubkey()) return;
  void Promise.allSettled(
    pool().publish(urls, buildKeyBundle(identity.secretKey, Math.floor(Date.now() / 1000)))
  );
}

/** Published keys this device has collected, by pubkey. */
export function kemKeys(): Record<string, string> {
  return known;
}

export const pq = {
  get known(): Record<string, string> {
    return known;
  },

  /**
   * Whether everybody we would send to has published a key.
   *
   * The honest summary for a screen: false the moment one recipient is missing, because a
   * message sealed for a group is only as covered as its weakest wrap.
   */
  covered(recipients: readonly string[]): boolean {
    return recipients.length > 0 && recipients.every((r) => typeof known[r] === 'string');
  },

  /**
   * Everybody this device would send to who has not published a key.
   *
   * Returned as a list rather than a boolean so a screen can say *how many*, and as pubkeys
   * rather than callsigns so this module needs to know nothing about naming.
   */
  uncovered(): string[] {
    const config = loadConfig();
    const all = [
      ...peerPubkeys(),
      ...(config ? config.holders.length ? config.holders : [config.pubkey] : [])
    ].filter((k, i, list) => list.indexOf(k) === i);
    return all.filter((k) => typeof known[k] !== 'string');
  },

  /**
   * Publishes ours, unless a sign-on is held, and fetches theirs. Safe to call repeatedly.
   *
   * Status calls this as it opens, and Status is where a sign-on lands. Its bundle went at that
   * moment, the departure rule's hold or not, and its `created_at` put the press's own time on the
   * relays: the anchor the hold exists to keep [`publishOwnKey`].
   */
  start(): void {
    known = get<Record<string, string>>('accruing', FIELD) ?? {};

    const identity = loadIdentity();
    const urls = relays();
    if (!identity || urls.length === 0) return;

    const { peerKeys, watchKeys, wanted } = sendsTo();

    /*
     * Keys for people this device no longer sends to are dropped.
     *
     * Nothing removed them. `unpair` takes somebody out of the peer list — *"unilateral,
     * immediate, and nobody is told"* — and left their key here, so this map became a
     * **shadow copy of every relationship the device has ever had**, in the accruing tier,
     * which survives a panic wipe. An operator who unpaired somebody had done so everywhere
     * except the one place a seized phone would still show it.
     *
     * Pruned here rather than in `unpair`, because the same is true of leaving a watch or
     * withdrawing a card, and a rule that every caller has to remember is one that gets
     * missed — which is exactly how this happened.
     */
    const stale = Object.keys(known).filter((k) => !wanted.includes(k));
    if (stale.length > 0) {
      known = Object.fromEntries(Object.entries(known).filter(([k]) => wanted.includes(k)));
      set('accruing', FIELD, known);
    }

    publishOwnKey();

    if (wanted.length === 0) return;

    /*
     * Asked for where each one is, and named nowhere else [audit: relay paths, review].
     *
     * One request named every peer, the watch and each of its holders, and once the watch's
     * relays were added to the rest it went to the shipped public relays too — on the connection
     * carrying this operator's own bundle and card. Strangers' relays could then read, member by
     * member, who holds a watch its squad had kept off them. The watch's and its holders' bundles
     * are where the watch is, so they are asked for there; peers' are asked for where peers are.
     */
    const keep = (from: string[]) => (event: Event) => {
      // Checked against the pubkeys we asked for, so a relay answering with a key it
      // generated is refused rather than cached.
      const bundle = readKeyBundle(event, from);
      if (!bundle) return;
      if (known[bundle.pubkey] === bundle.kem) return;
      known = { ...known, [bundle.pubkey]: bundle.kem };
      set('accruing', FIELD, known);
    };
    const filter = (authors: string[]) => ({ kinds: [KIND_KEY_BUNDLE], authors });

    closer?.close();
    const open = [
      ...(peerKeys.length > 0 ? [subscribeLive(urls, filter(peerKeys), { onevent: keep(peerKeys) })] : []),
      ...(watchKeys.length > 0
        ? [subscribeLive(watchRelays(), filter(watchKeys), { onevent: keep(watchKeys) })]
        : [])
    ];
    closer = { close: () => open.forEach((sub) => sub.close()) };
  },

  stop(): void {
    closer?.close();
    closer = null;
  }
};
