/**
 * Points a member drops on the mission area's map: a word from a short list about a place, and a line
 * of text if they want, for the mission's watch (the operator, 15 Dec 2026, map decision 31).
 *
 * - **Placed by hand, never from GPS.** The middle of the map where the member put it, rounded to what
 *   the zoom shows. Nothing here reads the phone's position.
 * - **Words about places, none about people** [invariant 1]. The list is closed; text is a line.
 * - **Kept until sent.** With no signal a point waits on the phone and goes when the watch can be
 *   reached; a panic wipe deletes every one, sent or not [invariant 5]. Kept under
 *   `navcom.wipeable.area-points`, which the wipe destroys by its name.
 * - **Sealed to the watch, readable by everyone holding the mission's watch key**, as every signal is
 *   [`signals.spec.md`]. The send itself is the team's: a signed-on member's phone registers it
 *   (`setSpotSender`, from `terminal/internal/team-area.ts`) as a `spot` signal; until then a point is
 *   kept and drawn here and says it has not gone.
 */
import { SPOT_TAGS, type SpotTag } from '@navcom/core';
import { generation } from '$lib/terminal/storage';

export const POINTS_KEY = 'navcom.wipeable.area-points';

/**
 * The words, about places only. A first list for the operator to replace with the team's own; nothing
 * in it can describe a person, and nothing outside it is accepted. Core's one list [`SPOT_TAGS`], the
 * same a spot report on Status ticks from, because the watch refuses, whole, a spot with any other word.
 */
export const SPOT_WORDS = SPOT_TAGS;
export type SpotWord = SpotTag;
export const SPOT_TEXT_MAX = 280;
export const POINTS_MAX = 200;

export interface DroppedPoint {
  id: string;
  at: { lat: number; lon: number; precision_m: number };
  tag: SpotWord;
  text: string | null;
  /** When the member dropped it, unix seconds. */
  seen_at: number;
  /** The area it was dropped in: its id, which names nothing. */
  area: string;
  /** When it went to the watch, unix seconds, or null while it waits. */
  sent: number | null;
}

/** What goes to the watch, sealed: the point without its local bookkeeping. `visibility` is fixed. */
export interface SpotPayload {
  visibility: 'internal';
  tags: [SpotWord];
  text?: string;
  at: { lat: number; lon: number; precision_m: number };
  seen_at: number;
  area: string;
}

export function keptPoints(): DroppedPoint[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = JSON.parse(localStorage.getItem(POINTS_KEY) ?? '[]') as unknown;
    return Array.isArray(raw) ? (raw.filter(isPoint) as DroppedPoint[]) : [];
  } catch {
    return [];
  }
}

function isPoint(x: unknown): boolean {
  const p = x as DroppedPoint;
  return typeof p === 'object' && p !== null && typeof p.id === 'string' && (SPOT_WORDS as readonly string[]).includes(p.tag) && Number.isFinite(p.at?.lat) && Number.isFinite(p.at?.lon);
}

function write(points: DroppedPoint[], since: number): boolean {
  if (since !== generation('wipeable')) return false;
  try {
    localStorage.setItem(POINTS_KEY, JSON.stringify(points.slice(-POINTS_MAX)));
    return true;
  } catch {
    return false;
  }
}

/** Rounded to what is shown: no more decimals than the precision earns, so a point is never finer than it was placed. */
export function rounded(lat: number, lon: number, precision_m: number): { lat: number; lon: number; precision_m: number } {
  const p = Math.max(10, Math.round(precision_m));
  const decimals = p >= 1000 ? 2 : p >= 100 ? 3 : 4;
  const f = 10 ** decimals;
  return { lat: Math.round(lat * f) / f, lon: Math.round(lon * f) / f, precision_m: p };
}

export type Dropped = { ok: true; point: DroppedPoint } | { ok: false; why: string };

/** Keeps a point the member placed. Refuses a word outside the list, and text past a line. */
export function dropPoint(input: { lat: number; lon: number; precision_m: number; tag: string; text?: string | null; area: string }, now = Date.now()): Dropped {
  if (!(SPOT_WORDS as readonly string[]).includes(input.tag)) return { ok: false, why: 'pick one of the words' };
  const text = input.text?.trim() || null;
  if (text !== null && [...text].length > SPOT_TEXT_MAX) return { ok: false, why: `keep it to ${SPOT_TEXT_MAX} characters` };
  if (!Number.isFinite(input.lat) || !Number.isFinite(input.lon) || Math.abs(input.lat) > 90 || Math.abs(input.lon) > 180) return { ok: false, why: 'not a place on the map' };
  const since = generation('wipeable');
  const point: DroppedPoint = {
    id: [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join(''),
    at: rounded(input.lat, input.lon, input.precision_m),
    tag: input.tag as SpotWord,
    text,
    seen_at: Math.floor(now / 1000),
    area: input.area,
    sent: null
  };
  if (!write([...keptPoints(), point], since)) return { ok: false, why: 'not kept: this phone is out of room' };
  void sendKept();
  return { ok: true, point };
}

/** Every point on this phone, sent or not: the member left the team, or the holder closed it. */
export function forgetPoints(): void {
  try {
    localStorage.removeItem(POINTS_KEY);
  } catch {
    /* nothing to remove */
  }
}

export function removePoint(id: string): void {
  write(
    keptPoints().filter((p) => p.id !== id),
    generation('wipeable')
  );
}

export function spotPayload(p: DroppedPoint): SpotPayload {
  return { visibility: 'internal', tags: [p.tag], ...(p.text ? { text: p.text } : {}), at: p.at, seen_at: p.seen_at, area: p.area };
}

/** Seals and sends one spot to the mission's watch; true once a relay took it. Registered by the watch's own code. */
export type SpotSender = (payload: SpotPayload) => Promise<boolean>;
let sender: SpotSender | null = null;
export function setSpotSender(s: SpotSender | null): void {
  sender = s;
  if (s) void sendKept();
}
export const canSend = (): boolean => sender !== null;

let sending: Promise<number> | null = null;
/** Asked again while a run was going: one more run follows it, so no ask is lost. */
let again = false;
/** Sends every point still waiting, oldest first; stops at the first that does not go. How many went. */
export function sendKept(now = Date.now()): Promise<number> {
  if (!sender) return Promise.resolve(0);
  if (sending) {
    again = true;
    return sending;
  }
  const send = sender;
  sending = (async () => {
    const since = generation('wipeable');
    let went = 0;
    // Read again after each send, so a point dropped while another was going goes in this same run
    // rather than waiting for the next drop or the next visit.
    for (;;) {
      const p = keptPoints().find((x) => x.sent === null);
      if (!p) break;
      let ok = false;
      try {
        ok = await send(spotPayload(p));
      } catch {
        ok = false;
      }
      if (!ok || since !== generation('wipeable')) break;
      const marked = write(
        keptPoints().map((x) => (x.id === p.id ? { ...x, sent: Math.floor(now / 1000) } : x)),
        since
      );
      went++;
      // Not marked (out of room): stop, rather than send the same point again.
      if (!marked) break;
    }
    return went;
  })().finally(() => {
    sending = null;
    if (again) {
      again = false;
      void sendKept();
    }
  });
  return sending;
}
