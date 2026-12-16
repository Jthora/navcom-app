/**
 * Sends one fix from the app to the watch: a `position` signal (kind 20910), sealed to the watch's
 * holders, on the relays routine traffic uses. **A `position`, never a `routine`**: the board moves a blip
 * with it and nothing else. An automatic fix proves the phone, not the person [invariant 3].
 *
 * **A fresh, precise fix goes through the internal mission's own hook for the hourly tick**,
 * `shareFixNow` [`terminal/internal/api.ts`]. It rounds the fix to what the member chose, and every guard
 * the session keeps applies to it, the internal mission's send guard among them.
 *
 * **Two kinds of fix go here, dated by when the phone took them**, in the position's own `at`:
 *
 * - **A fix that is not fresh**: the last one the phone had, or one sent again after no relay took it.
 *   The watch's board and panel date a fix by its `at`, never later than the signal [core
 *   `Position.at`], so an hour-old fix reads an hour old [invariant 7].
 * - **A fix Android gave only approximately**: `shareFixNow` would put it on the 500 m grid and claim
 *   500 m for a fix a couple of kilometres wide [`fix.ts`].
 *
 * **The signal itself is signed when it is sent** (the field bench, 2026-12). A `position` is an
 * ephemeral event, and relays running strfry's defaults (`relay.damus.io`, `nos.lol`) refuse one
 * stamped more than a minute before their clock: stamped with the fix's time, a kept fix, and every
 * retry of one no relay took, was refused for good.
 */
import { PublishError, sendSignal, watchtowerAt, type PublishResult } from '@navcom/core';
import { loadConfig } from '$lib/terminal/config';
import { loadIdentity } from '$lib/terminal/identity';
import { kemKeys } from '$lib/terminal/pq.svelte';
import { pool } from '$lib/terminal/pool';
import { watchTargets } from '$lib/terminal/watch-targets';
import { routineTo } from '$lib/terminal/refusing.svelte';
import { heard } from '$lib/terminal/heard.svelte';
import { operator } from '$lib/terminal/session.svelte';
import { precision } from '$lib/terminal/position.svelte';
import { shareFixNow } from '$lib/terminal/internal/api';
import { positionFromFix, type TimedPosition } from './fix';
import type { NativeFix } from './sharing';

/** `not-shared`: the member shares no position now; `no-watch`: no watch held on phones or laptops. */
export type FixOutcome = 'sent' | 'failed' | 'not-signed-on' | 'not-shared' | 'no-watch';

/** Fresh: taken within two minutes of being sent, as the app counts it [SharingSchedule.FRESH_MS]. */
export const FRESH_SECONDS = 120;

/** What became of a fix, and what was made of it, rounded: never finer than what went. */
export interface Sent {
  outcome: FixOutcome;
  position: TimedPosition | null;
}

export async function sendFixToWatch(fix: NativeFix, now: number): Promise<Sent> {
  if (!operator.session) return { outcome: 'not-signed-on', position: null };
  const made = positionFromFix(fix, precision(), now);
  if (!made) return { outcome: 'not-shared', position: null };
  if (!fix.approximate && now - made.createdAt <= FRESH_SECONDS) {
    return { outcome: await shareFixNow({ lat: fix.lat, lon: fix.lon, at: made.createdAt }), position: made.position };
  }
  return { outcome: await sendDated(made.position), position: made.position };
}

/**
 * A rounded fix sent carrying when the phone took it (`at`), in a signal signed now: for a kept fix, an
 * approximate one, and every try again after no relay took one. Only while signed on and sharing, and
 * only to a watch held on phones or laptops, as the session's own fix beat sends.
 */
export async function sendDated(position: TimedPosition): Promise<FixOutcome> {
  if (!operator.session) return 'not-signed-on';
  const p = precision();
  if (p !== 'coarse' && p !== 'exact') return 'not-shared';
  const identity = loadIdentity();
  const config = loadConfig();
  if (!identity || !config || config.holders.length === 0) return 'no-watch';
  const relays = routineTo(watchTargets());
  if (relays.length === 0) return 'failed';
  const address = watchtowerAt(config.pubkey, config.holders, kemKeys(), config.executor);
  try {
    await sendSignal(pool(), relays, identity.secretKey, address, 'position', { position }, (r: PublishResult) => heard.answered(r));
    return 'sent';
  } catch (e) {
    if (e instanceof PublishError && e.result) heard.answered(e.result);
    return 'failed';
  }
}
