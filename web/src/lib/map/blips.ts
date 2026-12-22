/**
 * What the live map draws: blips, each a person who chose to share where they are, or a place on
 * record somebody is going to (the owner's map decisions, 2026-11-03).
 *
 * **Never anybody else.** The watch sees everybody on its board who shares; an operator sees the
 * peers they paired with who share, and their own destination. Nobody being served is ever a blip,
 * and nothing here takes a coordinate from anywhere but a person's own phone or the directory
 * [invariant 1]. Each blip carries how old its fix is and how precise, because a dot reads as
 * *here, now* and is only ever *there, then* [invariant 7].
 */
import { accuracyOf, isValidPosition, r95, type BoardEntry, type Position } from '@navcom/core';
import { ago } from '../terminal/heard-copy';
import type { Tone } from '../terminal/panel';

export type BlipKind = 'self' | 'operator' | 'place';
export type BlipState = 'out' | 'overdue' | 'distress';

export interface Blip {
  /** An operator's key, `self`, or a record's id. */
  id: string;
  kind: BlipKind;
  label: string;
  team: string | null;
  lat: number;
  lon: number;
  /** How far it may be from where it is drawn; 0 for exact. */
  precision_m: number;
  /** The phone's own 68% error, where its position said, for the ring alone [core `r95`]. */
  accuracy_m?: number;
  /**
   * When its fix was taken, in this device's seconds; null for a place, which does not move. A person's
   * blip with none reads as unknown and hollow, never as current [freshness].
   */
  at: number | null;
  /**
   * When they were last heard, where that is later than their fix: a phone heard now can carry a fix
   * from half an hour ago, and its age is the fix's, but they are not *last heard* then [ageWords].
   */
  heard?: number;
  state: BlipState | null;
  /** An Assist or a Distress of theirs the watch has not dealt with. */
  asking: 'assist' | 'distress' | null;
  /** Where they were in the last ten minutes, oldest first: on the watch only, and never kept [board.svelte.ts]. */
  trail?: { lat: number; lon: number }[];
}

/**
 * How far from where it is drawn the person may be, at 95%: the radius of its one ring, or null for none
 * (a place, or an exact fix that gave no accuracy) [core `r95`; S3 decision memo §2.3].
 */
export function ringOf(b: Pick<Blip, 'precision_m' | 'accuracy_m'>): number | null {
  const r = r95(b);
  return r !== null && r > 0 ? r : null;
}

/** A blip's trail, ending where it is now, with the point it already ends on not drawn twice. */
export function trailLine(b: Blip): { lat: number; lon: number }[] {
  const pts = [...(b.trail ?? [])];
  const last = pts[pts.length - 1];
  if (!last || last.lat !== b.lat || last.lon !== b.lon) pts.push({ lat: b.lat, lon: b.lon });
  return pts;
}

/**
 * Past this, a blip is drawn hollow: nothing heard for five minutes is not the same as there. Five,
 * since a phone standing still says so once in four [session.svelte.ts FIX_STILL_SECONDS]: at three, a
 * still operator read as gone between their fixes. Status lists a paired peer as not heard sooner, at
 * three missed heartbeats (three minutes, presence.svelte.ts); the map keeps them where they were last
 * heard, aging and then hollow, with the time beside them [presence `lastHeard`].
 */
export const BLIP_STALE_SECONDS = 300;
/** Past this, it starts to fade. */
export const BLIP_AGING_SECONDS = 60;

/**
 * How long ago a fix was taken, or null when that cannot be known: no time, or one that is not a finite
 * number, or a clock that is not. A `NaN` fails every comparison, so it read as younger than a minute:
 * fresh, for as long as the screen was open (map audit RC42). Every reader of a blip's age goes through
 * this, so a new one cannot read it raw.
 */
function ageOf(at: unknown, now: number): number | null {
  if (typeof at !== 'number' || typeof now !== 'number') return null;
  const age = now - at;
  return Number.isFinite(age) ? age : null;
}

export function freshness(b: Blip, now: number): 'fresh' | 'aging' | 'stale' {
  // Only a place on record has no age. A person's fix with no time is unknown, never fresh (map audit LF5).
  const age = ageOf(b.at, now);
  if (age === null) return b.kind === 'place' ? 'fresh' : 'stale';
  return age >= BLIP_STALE_SECONDS ? 'stale' : age >= BLIP_AGING_SECONDS ? 'aging' : 'fresh';
}

/**
 * Somebody in Distress: by their state, or by a Distress of theirs the watch has not dealt with.
 *
 * **It comes before how old their fix is, on every view.** A Distress is never faded and never hollow:
 * it keeps the alarm's colour and its ring, and an old one says so by a broken ring and the time beside
 * its name, which are shapes and words, never dimmer. Freshness was tested first, so a Distress whose
 * phone sent no new fix was drawn grey and its ring faded below 3:1, the sealed channel quietest at the
 * moment it matters most (map audit RC4).
 */
export function inDistress(b: Pick<Blip, 'state' | 'asking'>): boolean {
  return b.state === 'distress' || b.asking === 'distress';
}

/** Past this, a time of day no longer says which night, so an age is said as how long ago instead. */
export const CLOCK_FOR_SECONDS = 12 * 3600;

/** A time of day as this phone keeps it, on a 24-hour clock: `23:41`. */
export function clockOf(at: number): string {
  const d = new Date(at * 1000);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * How old a blip is, as the list and its panel say it: seconds or minutes while it is current, and once
 * it is hollow the time it was last heard, *last heard 23:41*, since somebody who has stopped being heard
 * is somewhere they were, at a time. Nothing more than that: never missing, never late [invariant 3].
 * Null for a place on record, which does not move; *unknown* for a person whose fix has no time.
 */
export function ageWords(b: Blip, now: number): string | null {
  const known = ageOf(b.at, now);
  if (known === null) return b.kind === 'place' ? null : 'unknown';
  const at = b.at as number;
  const age = Math.max(0, known);
  if (age < BLIP_STALE_SECONDS) return `${ago(age)} ago`;
  // Heard since the fix was taken: the place is from then, and they are not *last heard* then.
  const last = b.kind === 'self' ? 'last fix' : b.heard !== undefined && b.heard - at >= BLIP_AGING_SECONDS ? 'fix from' : 'last heard';
  return age < CLOCK_FOR_SECONDS ? `${last} ${clockOf(at)}` : `${last} ${ago(age)} ago`;
}

/**
 * The time a hollow blip carries beside its name on the map; nothing while it is current. A person whose
 * fix has no time it can be read by carries *unknown*, as their row says, rather than nothing [invariant 7].
 */
export function stampOf(b: Blip, f: 'fresh' | 'aging' | 'stale', now: number): string | null {
  if (f !== 'stale') return null;
  const age = ageOf(b.at, now);
  if (age === null) return b.kind === 'place' ? null : 'unknown';
  return age < CLOCK_FOR_SECONDS ? clockOf(b.at as number) : `${ago(age)} ago`;
}

/** This phone's own fix, as the position store has it. */
export interface OwnFix {
  /** The operator chose to share and the phone refused. */
  denied: boolean;
  /** Permission is there and no fix comes: indoors, weak signal, a timeout. */
  unavailable: boolean;
  /** When the last fix it holds was taken; null for none. */
  at: number | null;
}

/**
 * What the map says about this phone's own fix when it is refused, not coming, or old; nothing while
 * it is current (map audit LC3). The page read none of it, so a phone that had lost its GPS drew *You*
 * where it had been, as now. Plain words about what the phone has, never about what that means.
 */
export function ownFix(s: OwnFix, now: number): { value: string; tone: Tone; sub: string | null } | null {
  // Five words at most, as a readout is [panel.ts READOUT_WORD_LIMIT].
  const age = ageOf(s.at, now);
  const none = age === null ? null : age < CLOCK_FOR_SECONDS ? `No new fix since ${clockOf(s.at as number)}` : `No fix for ${ago(age)}`;
  if (s.denied) return { value: 'Refused', tone: 'warn', sub: `check this phone’s location permission${none ? ` · ${none.toLowerCase()}` : ''}` };
  if (s.unavailable) return { value: none ?? 'No fix', tone: 'warn', sub: 'weak signal or indoors' };
  // A time that is not a number is read as none, so nothing here says `NaN` (map audit RC42).
  if (none && age! >= BLIP_STALE_SECONDS) return { value: none, tone: 'cold', sub: 'your mark is where you were then' };
  return null;
}

interface Asking {
  operator: string;
  callsign: string;
  type: string;
  position: Position | null;
  team?: string;
  /** When the board had it [board.svelte.ts `Waiting.at`]. */
  at: number;
  /** When its sender says they sent it, never later than it arrived: one handed over as history. */
  before?: number;
}

/** The watch's blips: everybody on its board who shares where they are, with what they are asking. */
export function watchBlips(entries: readonly BoardEntry[], waiting: readonly Asking[]): Blip[] {
  const asks = new Map<string, 'assist' | 'distress'>();
  for (const w of waiting) {
    if (w.type === 'distress') asks.set(w.operator, 'distress');
    else if (w.type === 'assist' && !asks.has(w.operator)) asks.set(w.operator, 'assist');
  }
  const out: Blip[] = [];
  for (const e of entries) {
    if (!e.position || e.position_at === null || !isValidPosition(e.position)) continue;
    out.push({
      id: e.operator,
      kind: 'operator',
      label: e.callsign,
      team: e.team ?? null,
      lat: e.position.lat,
      lon: e.position.lon,
      precision_m: e.position.precision_m,
      ...accuracyOf(e.position),
      at: e.position_at,
      state: e.status === 'active' ? 'out' : e.status,
      asking: asks.get(e.operator) ?? null
    });
  }
  // Somebody asking from a fix, who is not on this board: a Distress before their sign-on was heard.
  for (const w of waiting) {
    if (out.some((b) => b.id === w.operator) || !w.position || !isValidPosition(w.position)) continue;
    if (w.type !== 'distress' && w.type !== 'assist') continue;
    out.push({
      id: w.operator,
      kind: 'operator',
      label: w.callsign,
      team: w.team ?? null,
      lat: w.position.lat,
      lon: w.position.lon,
      precision_m: w.position.precision_m,
      ...accuracyOf(w.position),
      /*
       * Dated by the signal it came in, or its fix's own time where that is earlier, as the board dates
       * a fix [board.svelte.ts `fixAt`]. It was null, which read fresh for as long as the screen was
       * open and was labelled a place on record (map audit LF5).
       */
      at: fixTime(w.position, w.before ?? w.at),
      state: w.type === 'distress' ? 'distress' : 'out',
      asking: w.type === 'distress' ? 'distress' : 'assist'
    });
  }
  return out;
}

/** When a fix was taken: its own time where it gives one, never later than `bound`; `bound` otherwise. */
function fixTime(p: Position, bound: number): number {
  return typeof p.at === 'number' && Number.isFinite(p.at) ? Math.min(p.at, bound) : bound;
}

interface Peer {
  pubkey: string;
  callsign: string;
  /** When this phone heard them, in its own clock [presence.svelte.ts `heard`]. */
  heard: number;
  /** When their phone says it sent that, in its clock: only ever compared with their own fix's time. */
  at?: number;
  payload: { position?: unknown };
}

/**
 * When a peer's fix was taken, in this phone's clock: when they were heard, less how long before
 * sending it their phone took the fix, both of those read on their own clock, so a phone whose clock is
 * off is drawn neither older nor newer for it [presence `skewOf`]. Without the message's time, the
 * older of the fix's own and when they were heard. Never later than when they were heard.
 */
function peerFixTime(p: Peer, fix: Position): number {
  if (typeof fix.at !== 'number' || !Number.isFinite(fix.at)) return p.heard;
  if (typeof p.at === 'number' && Number.isFinite(p.at)) return p.heard - Math.max(0, p.at - fix.at);
  return Math.min(fix.at, p.heard);
}

/** A place on record somebody is going to: the one an answer came from, or one opened by its id. */
export interface Destination {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

/** An operator's blips: themselves, the peers they paired with who share, and where they are going. */
export function operatorBlips(
  self: Position | null,
  now: number,
  peers: readonly Peer[],
  stateOf: (p: Peer) => string,
  destination: Destination | null
): Blip[] {
  const out: Blip[] = [];
  if (self && isValidPosition(self)) {
    /*
     * Dated by when the phone took the fix, never later than now: it read *now* at every tick, so a
     * phone that had lost its GPS an hour ago still said "0s ago" over where it had been (map audit LC3).
     */
    const at = fixTime(self, now);
    out.push({ id: 'self', kind: 'self', label: 'You', team: null, lat: self.lat, lon: self.lon, precision_m: self.precision_m, ...accuracyOf(self), at, state: null, asking: null });
  }
  for (const p of peers) {
    const fix = p.payload.position;
    if (!isValidPosition(fix)) continue;
    /*
     * Dated by when their phone took the fix, not by when the heartbeat it rode on was heard: a fix kept
     * while their phone was locked, or a GPS that stopped, went out on every beat and read as current
     * (map audit LF4, the peers' side; the board's is board.svelte.ts `fixAt`).
     */
    const at = peerFixTime(p, fix);
    out.push({
      id: p.pubkey,
      kind: 'operator',
      label: p.callsign,
      team: null,
      lat: fix.lat,
      lon: fix.lon,
      precision_m: fix.precision_m,
      ...accuracyOf(fix),
      at,
      ...(p.heard > at ? { heard: p.heard } : {}),
      state: stateOf(p) === 'overdue' ? 'overdue' : 'out',
      asking: null
    });
  }
  if (destination && Number.isFinite(destination.lat) && Number.isFinite(destination.lon)) {
    out.push({ id: destination.id, kind: 'place', label: destination.name, team: null, lat: destination.lat, lon: destination.lon, precision_m: 0, at: null, state: null, asking: null });
  }
  return out;
}
