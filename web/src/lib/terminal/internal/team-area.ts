/**
 * Where the private team [this folder] meets its sealed area and the points members drop on its map
 * [`$lib/areas`]. Three joins, each small:
 *
 * - **The area arrives with the join.** A join link that carries an area's ticket (`a`, `ak`, `au`,
 *   under the watch's signature [core `join-link.ts`]) hands it to `arrive` [`areas/store.ts`]: on
 *   joining, and again whenever Status or the map opens without it, so a join made with no signal
 *   still gets its map once there is some. A device holding an open team with a ticket keeps the same
 *   area, so the holder's own map draws it too.
 * - **Points go to the watch as spot reports** [core `readSpot`]: the point's word from the one list,
 *   its line of text, and the place it was dropped as the report's position. Only from a member's phone
 *   that is signed on; until then they wait on the phone and say so.
 * - **Leaving takes them.** The area, its pack and every point go when the member leaves, or when the
 *   holder closes the team, as the team's copy and key already do.
 *
 * The area modules arrive by `import()`, through their one entry [`$lib/areas/team`], so nothing here
 * adds to a screen's first paint, and the budget charges them to the team's own line.
 */

import { accuracyOf, type SpotPayload } from '@navcom/core';
import type { SpotPayload as PointPayload } from '$lib/areas/points';
import type { Arrived } from '$lib/areas/store';
import { operator } from '../session.svelte';
import { joinedMission, openMission } from './mission';

export interface TeamAreaTicket {
  id: string;
  key: string;
  from?: string;
}

/** The area ticket of the team this device is in now: the one it joined, else the open one it holds. */
export function teamAreaTicket(): TeamAreaTicket | null {
  const m = joinedMission() ?? openMission();
  if (!m?.area || !m.areaKey) return null;
  return { id: m.area, key: m.areaKey, ...(m.areaFrom ? { from: m.areaFrom } : {}) };
}

let arriving: Promise<Arrived | null> | null = null;

/**
 * Opens and keeps the team's area, unless this device already holds that one. Null when there is
 * nothing to do; otherwise what `arrive` said. One at a time, so the join screen and Status never
 * fetch it twice.
 */
export function arriveTeamArea(): Promise<Arrived | null> {
  if (arriving) return arriving;
  const ticket = teamAreaTicket();
  if (!ticket) return Promise.resolve(null);
  arriving = (async () => {
    const { store } = await import('$lib/areas/team');
    if (store.keptArea()?.id === ticket.id) return null;
    return store.arrive(ticket);
  })().finally(() => {
    arriving = null;
  });
  return arriving;
}

/** A dropped point as the spot report the watch reads: its word, its line, and where it was placed. */
export function spotOfPoint(p: PointPayload): SpotPayload {
  return {
    visibility: 'internal',
    tags: [...p.tags],
    ...(p.text ? { text: p.text } : {}),
    position: { lat: p.at.lat, lon: p.at.lon, precision_m: p.at.precision_m, ...accuracyOf(p.at) },
    seen_at: p.seen_at
  };
}

/**
 * Lets dropped points go to the watch while this phone is a signed-on member of a team, and stops them
 * otherwise. Letting them go sends whatever is waiting, oldest first. Returns whether points can go.
 */
export async function wireTeamPoints(): Promise<boolean> {
  const { points } = await import('$lib/areas/team');
  if (joinedMission() && operator.session) {
    points.setSpotSender((p) => operator.sendSpot(spotOfPoint(p)));
    return true;
  }
  points.setSpotSender(null);
  return false;
}

/**
 * The member left, or the holder closed the team: the area, its pack and the points go from this
 * device. Given an area's id, only that area goes, so closing one team never takes another's map.
 */
export async function forgetTeamArea(onlyId?: string): Promise<void> {
  const { store, points } = await import('$lib/areas/team');
  if (onlyId !== undefined && store.keptArea()?.id !== onlyId) return;
  points.setSpotSender(null);
  points.forgetPoints();
  await store.forgetArea();
}
