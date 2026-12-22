/**
 * Spot reports from a member's phone (the operator's decision 31): a few words from a closed list,
 * optional short text, and a position only when the member presses for it, rounded to about 500 m.
 *
 * With no signal they are kept on the phone and sent later, oldest first; a panic wipe deletes them
 * with everything else in the Wipeable tier. Sent sealed to the holders, like a query.
 */

import { SPOT_TEXT_MAX, type SpotPayload, type SpotTag } from '@navcom/core';
import { clearField, get, set } from '../storage';
import { operator } from '../session.svelte';
import { position } from '../position.svelte';

const QUEUE = 'internal_spots_out';

/** How many are waiting for signal on this phone. */
export function spotsWaiting(): number {
  return (get<SpotPayload[]>('wipeable', QUEUE) ?? []).length;
}

/** Builds a spot report from what the member picked. Their position only if they asked, and only rounded. */
export function spotOf(tags: SpotTag[], text: string, withPosition: boolean, now: number = Math.floor(Date.now() / 1000)): SpotPayload {
  // Rounded by the one path every position that leaves takes, never finer than about 500 m [core `forSend`].
  const fix = withPosition ? position.spot() : null;
  const words = text.trim().slice(0, SPOT_TEXT_MAX);
  return {
    visibility: 'internal',
    tags: [...new Set(tags)],
    ...(words ? { text: words } : {}),
    ...(fix ? { position: fix } : {}),
    seen_at: now
  };
}

/** Sends it now if anything takes it; otherwise keeps it to send later. Then tries any kept ones. */
export async function sendSpot(spot: SpotPayload): Promise<'sent' | 'kept'> {
  const queue = [...(get<SpotPayload[]>('wipeable', QUEUE) ?? []), spot];
  const left: SpotPayload[] = [];
  for (const s of queue) {
    if (left.length > 0 || !(await operator.sendSpot(s))) left.push(s);
  }
  if (left.length === 0) clearField('wipeable', QUEUE);
  else set('wipeable', QUEUE, left.slice(-50));
  return left.includes(spot) ? 'kept' : 'sent';
}

/** Tries the kept ones again, oldest first: on signal coming back, or on opening Status. */
export async function flushSpots(): Promise<number> {
  const queue = get<SpotPayload[]>('wipeable', QUEUE) ?? [];
  if (queue.length === 0) return 0;
  let sent = 0;
  const left: SpotPayload[] = [];
  for (const s of queue) {
    if (left.length === 0 && (await operator.sendSpot(s))) sent++;
    else left.push(s);
  }
  if (left.length === 0) clearField('wipeable', QUEUE);
  else set('wipeable', QUEUE, left);
  return sent;
}
