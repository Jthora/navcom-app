/**
 * Sends one fix to the watch, as the page's own fix beat does [`session.svelte.ts` `sendFix`]: a
 * `position` signal (kind 20910), sealed to the watch's holders, on the relays routine traffic uses.
 *
 * **A `position`, never a `routine`.** The board moves a fix with it and nothing else: not contact, not a
 * check-in, and nobody waits on it. An automatic fix proves the phone, not the person [invariant 3].
 *
 * Built from the same pieces as the session's private `signal()` — the stored identity and watch, the
 * relays `watchTargets()` names less any refusing this phone, the watch's address with its post-quantum
 * keys, core's `sendSignal`, and `heard.answered` for what each relay said — because the session keeps
 * its sender private.
 *
 * **The hook to swap in:** when the session exports one (suggested: `operator.shareFix(position, at)`,
 * its `sendFix` without the beat's dedupe, returning this file's `FixOutcome`), this file becomes a
 * one-line call to it, and every guard the session adds — an internal mission's send guard among them —
 * applies here by construction.
 */
import { PublishError, sendSignal, watchtowerAt, type Position, type PublishResult } from '@navcom/core';
import { loadConfig } from '$lib/terminal/config';
import { loadIdentity } from '$lib/terminal/identity';
import { kemKeys } from '$lib/terminal/pq.svelte';
import { pool } from '$lib/terminal/pool';
import { watchTargets } from '$lib/terminal/watch-targets';
import { routineTo } from '$lib/terminal/refusing.svelte';
import { heard } from '$lib/terminal/heard.svelte';
import { operator } from '$lib/terminal/session.svelte';

/** `no-watch`: no watch, or one held by a box, which no screen shows a fix on. */
export type FixOutcome = 'sent' | 'failed' | 'not-signed-on' | 'no-watch';

export async function sendFixToWatch(position: Position, createdAt: number): Promise<FixOutcome> {
  // Only while signed on, so nobody broadcasts from their kitchen [position.svelte.ts].
  if (!operator.session) return 'not-signed-on';
  const identity = loadIdentity();
  const config = loadConfig();
  if (!identity || !config || config.holders.length === 0) return 'no-watch';
  const relays = routineTo(watchTargets());
  if (relays.length === 0) return 'failed';
  const address = watchtowerAt(config.pubkey, config.holders, kemKeys(), config.executor);
  try {
    await sendSignal(pool(), relays, identity.secretKey, address, 'position', { position }, (r: PublishResult) => heard.answered(r), createdAt);
    return 'sent';
  } catch (e) {
    if (e instanceof PublishError && e.result) heard.answered(e.result);
    return 'failed';
  }
}
