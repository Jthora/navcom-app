/**
 * Signals — kinds 20910 and 20911.
 *
 * Structured, terse and defined: a protocol rather than a chat. Every signal has a shape, a
 * responder and a response window, which is what makes it faster to send under stress and
 * impossible to turn into a feed.
 *
 * Normative source: docs/spec/signals.spec.md
 */

import { sealToWatch, type WatchtowerAddress } from '../crypto/group.js';
import { AREA_MAX, TEXT_MAX, withinLimit } from '../limits.js';
import type { SecretKey } from '../crypto/keys.js';
import { KIND_DISTRESS, KIND_SIGNAL, tagRecipient, tagSignalType, type SignalType } from './kinds.js';
import type { JoinProof } from './join-link.js';

export interface Position {
  lat: number;
  lon: number;
  precision_m: number;
  /**
   * When the phone took this fix, in unix seconds, where it says (2026-12). Optional and additive: a
   * fix kept while a phone was locked can ride on a later check-in, and without its own time the watch
   * read it as that check-in's [invariant 7]. A reader takes the earlier of this and the signal's time.
   * Written on the clock the event's `created_at` is stamped on, as `created_at` less the fix's age
   * (S2 S-6, `onEventClock`): the difference is the age, whatever the phone's own clock reads.
   */
  at?: number;
  /**
   * The phone's own error, as its 68% radius in metres, where the writer gave it (2026-12, S3). Optional,
   * sealed and additive: an older reader ignores it and is exactly as wrong as before. Exact: the
   * platform's figure rounded up to 10, 25, 50, 100, 250 or 500. The base grid: always present, 100 or
   * 500, so its presence says nothing. A rough grid: never, since `precision_m` already bounds it. For
   * the ring only [core `r95`]: nothing decides whether somebody moved from it.
   */
  accuracy_m?: number;
}

export interface OnStationPayload {
  /**
   * How the board displays this operator. Optional on the wire, and a daemon falls back to
   * a short deterministic label from the pubkey when it is absent.
   *
   * The spec originally omitted it, and the board then had no way to show a name at all —
   * caught by the daemon implementation rather than by review.
   */
  callsign?: string;
  /**
   * The team they are out with tonight, as they typed it, where several teams share one watch.
   * Optional: a squad of one watch has no need of it. A team is an operation's own name, never a
   * person's, and it gates nothing; the watch reads it to tell its teams apart (2026-11-02).
   */
  team?: string;
  /**
   * Which build of NavCom sent it, and when that build was made (2026-11-02): a fix protects only
   * the phones that have it, so the watch marks anybody on another build, and a sign-on carrying
   * neither is from a build older than this field.
   */
  build?: string;
  built_at?: string;
  /** Coarse — a district, never an address. */
  area: string;
  expected_duration: number;
  /** Null disables routine check-ins. It never implies anything about safety. */
  routine_interval: number | null;
  share_position: boolean;
  position: Position | null;
  /**
   * The one-time token an internal mission's join link carried, with the watch's signature over it
   * [`join-link.ts`]: how any holder puts this key on the mission's roster. Sealed with the rest, never
   * in the clear. Absent on every sign-on that is not through a join link.
   */
  join?: JoinProof;
  /**
   * True only on a sign-on the phone restated by itself (2026-12): the watch changed hands, a holder's
   * board reloaded, a box restarted, or sharing stopped. Never on a sign-on a person pressed. A restate
   * says the phone is on, which is contact; it is never a check-in [invariant 3: only a person's tap
   * checks in], so a watch reads it without moving the next check-in on.
   */
  restated?: true;
  /**
   * When this person last checked in or signed on by their own tap, as their phone recorded it, in unix
   * seconds. On a restate, so a watch that has just taken over shows somebody past their time as past it
   * at once. Absent where the phone has no such record; a watch never reads it later than the message.
   */
  checked_in_at?: number;
  /**
   * The time they gave to be back, in unix seconds, on a restate (2026-12). `expected_duration` says what is
   * left, which for somebody already past it is nothing (0, on a restate only), and a board that had just
   * taken over read *due back* as the restate's own moment. A watch reads it never later than the restate's
   * time plus what is left, nor later than it already has it.
   */
  expected_until?: number;
}

export interface QueryPayload {
  text: string;
  area?: string;
  /** Where they are, if they share it: "nearest bed" answers from here. */
  position?: Position;
}

/** A check-in. Presence is the message; the fix rides along where they share it. */
export interface RoutinePayload {
  position?: Position;
  /**
   * When the person pressed it, in unix seconds, on a check-in that went later than that (2026-12): one
   * pressed with no signal is kept and sent once something takes it, signed when it goes, because a
   * relay refuses a short-lived event stamped more than a minute back. The same word a restated sign-on
   * carries. A watch counts the check-in from this, never later than the message [`pressedAt`].
   */
  checked_in_at?: number;
}

/**
 * When a check-in was pressed, as the `checked_in_at` it carries says, and never later than `said`, the
 * message's own time as the reader takes it. Null where it carries none, or one that is not a time: a
 * reader then dates the check-in as it always did, by the message.
 */
export function pressedAt(told: unknown, said: number): number | null {
  return typeof told === 'number' && Number.isFinite(told) && told > 0 ? Math.min(told, said) : null;
}

/** Where an operator who shares their position is now. Not contact, and nothing answers it. */
export interface PositionPayload {
  position: Position;
}

export interface AssistPayload {
  /**
   * Optional on purpose. An assist with no text still means "I need someone" — requiring a
   * reason would delay a send at the moment sending matters, and the watch can ask.
   */
  text?: string;
  area?: string;
  /**
   * How long the watch has. Required, because "I need someone" and "I need someone now"
   * ask for different responses and the watch cannot tell them apart from silence.
   *
   * One tap, not a sentence — which is why this stays required where `text` does not.
   */
  urgency: 'soon' | 'now';
  /** Where they are, if they share it: somebody coming needs somewhere to go. */
  position?: Position;
}

export interface DistressPayload {
  /** Last known position if the operator shares it; otherwise `area` carries what is known. */
  position: Position | null;
  /** Coarse. Present even when position is null, so a responder has somewhere to start. */
  area: string | null;
  text?: string;
  /**
   * Who is sending it, and the team they are out with (2026-11-02). Only a sign-on carried a name,
   * so a Distress reaching a holder whose board had not yet heard them sign on, after a handover or
   * a reload, read as eight characters of a key, with no team, at the worst moment for it.
   */
  callsign?: string;
  team?: string;
}

/**
 * How long a client keeps retrying a `Distress` that has not been acknowledged.
 *
 * The spec says retry indefinitely with backoff, and that requirement is what makes an
 * ephemeral transport acceptable here at all: relays do not store these events, so a single
 * failed publish is a signal nobody ever receives.
 *
 * Implemented by `sendDistressUntilAcknowledged` in transport.ts, which stops only when a
 * human acknowledges or the operator cancels — never on its own.
 */
export const DISTRESS_RETRY_FOREVER = true;

/**
 * A request for the entries about oneself.
 *
 * Deliberately carries no subject. The node answers about the pubkey that signed the
 * request, so there is no field through which one operator could ask for another's record.
 */
export interface LogReviewPayload {
  /** Only entries at or after this unix second. Omitted means everything retained. */
  since?: number;
  /** How many at most. The node caps this regardless of what is asked for. */
  limit?: number;
}

/** Accepting a specific `Distress`. The id is the `20911` event being answered. */
/**
 * What ran out. Free text, and deliberately no quantities and no taxonomy.
 *
 * A list of supply categories would be content this project has no business generating —
 * what a squad carries is local knowledge, and a dropdown that omits the thing you actually
 * need teaches people the app is not for them.
 *
 * **Nothing about anybody being served belongs here** [invariant 1]. That cannot be enforced
 * on free text, so the screen guides rather than pretends — the same as `Query`.
 */
export interface ResupplyPayload {
  text: string;
  /** Coarse, like everywhere else. Helps whoever restocks know which stash it is. */
  area?: string;
}

export interface DistressAckPayload {
  distress_id: string;
}

/**
 * *"Page everyone about this one."* An on-call person asking the watch to wake the rest of the roster
 * about an operator's attempt it answered from a hold, because that person was paged about it again.
 *
 * `distress_id` is that attempt: the `20911` the page about it carried, under its own flag and never
 * as the id a page offers to acknowledge. It names no ladder, because a held attempt has none.
 *
 * **It never closes anything** [invariant 2]. Accepted only from a roster key and only about an
 * attempt answered from a current hold, it ends the hold and opens a ladder for that attempt
 * [`escalation.spec.md`, *Wake the others*]. A screen offering it says that is all it does.
 */
export interface WakeOthersPayload {
  distress_id: string;
}

/**
 * What a spot report may say: words about places and passage, and nothing about a person. A
 * placeholder list until the operator writes the mission's own; a reader refuses any other word.
 *
 * One list for every way a spot is made: ticked on Status, or dropped as a point on the team's map
 * [web `areas/points.ts`]. A word only one of them knew would be refused, whole, at the watch.
 */
export const SPOT_TAGS = [
  'road closed',
  'road open',
  'crossing open',
  'crossing closed',
  'long queue',
  'checkpoint',
  'aid point open',
  'aid point closed',
  'shelter open',
  'fuel here',
  'no phone signal',
  'flooding',
  'snow or ice',
  'other'
] as const;
export type SpotTag = (typeof SPOT_TAGS)[number];
export const SPOT_TEXT_MAX = 280;

export interface SpotPayload {
  visibility: 'internal';
  tags: SpotTag[];
  text?: string;
  /**
   * Where it is, only when the member gave it, and rounded before it left the phone: their own fix
   * to about 500 m when they tick it on Status, or a point they placed by hand on the team's map,
   * rounded to what the map showed. Never read from the phone's position without their act.
   */
  position?: Position;
  /** When they saw it, in unix seconds. */
  seen_at: number;
}

/**
 * A position's `accuracy_m` as a reader may take it: a finite radius above 0, or nothing. Anything else
 * a sender put there is dropped rather than refusing the fix, as a reader never refuses a point for its
 * shape [S3 decision memo §2.2]. Spread into a copy, so a copy that names its fields keeps this one.
 */
export function accuracyOf(p: object | null | undefined): { accuracy_m?: number } {
  const a = (p as { accuracy_m?: unknown } | null | undefined)?.accuracy_m;
  return typeof a === 'number' && Number.isFinite(a) && a > 0 ? { accuracy_m: a } : {};
}

/** A spot report as a reader takes it, or null: any other visibility, word or shape is refused whole. */
export function readSpot(value: unknown): SpotPayload | null {
  if (value === null || typeof value !== 'object') return null;
  const p = value as Record<string, unknown>;
  if (p.visibility !== 'internal' || !Array.isArray(p.tags) || p.tags.length === 0 || p.tags.length > SPOT_TAGS.length) return null;
  if (!p.tags.every((t) => (SPOT_TAGS as readonly unknown[]).includes(t))) return null;
  if (p.text !== undefined && (typeof p.text !== 'string' || p.text.length > SPOT_TEXT_MAX)) return null;
  if (typeof p.seen_at !== 'number' || !Number.isFinite(p.seen_at)) return null;
  const pos = p.position as Record<string, unknown> | undefined;
  const okPos =
    pos === undefined ||
    (typeof pos === 'object' && pos !== null && [pos.lat, pos.lon, pos.precision_m].every((n) => typeof n === 'number' && Number.isFinite(n)) &&
      Math.abs(pos.lat as number) <= 90 && Math.abs(pos.lon as number) <= 180 && (pos.precision_m as number) >= 0);
  if (!okPos) return null;
  return {
    visibility: 'internal',
    tags: [...new Set(p.tags as SpotTag[])],
    ...(typeof p.text === 'string' && p.text.trim() ? { text: p.text.trim() } : {}),
    ...(pos
      ? { position: { lat: pos.lat as number, lon: pos.lon as number, precision_m: pos.precision_m as number, ...accuracyOf(pos) } }
      : {}),
    seen_at: p.seen_at
  };
}

export type SignalPayload =
  | SpotPayload
  | OnStationPayload
  | RoutinePayload
  | PositionPayload
  | QueryPayload
  | AssistPayload
  | LogReviewPayload
  | ResupplyPayload
  | DistressAckPayload
  | WakeOthersPayload
  | Record<string, never>;

/** Response windows, in seconds. Surfaced to the operator rather than hidden. */
export const RESPONSE_WINDOW: Record<SignalType | 'distress', number | null> = {
  'on-station': 60,
  routine: 60,
  query: 120,
  assist: 300,
  'stood-down': 60,
  // Not urgent. It is a records request, and nobody is in the street waiting on it.
  'log-review': 120,
  // Acknowledging is the fastest thing in the system: it is one tap, and somebody is
  // waiting on it in a way they are not waiting on anything else.
  'distress-ack': 10,
  // As fast as an acknowledgement, and for the same reason: one tap, by somebody woken for it.
  'wake-others': 10,
  /**
   * The longest window in the table, on purpose.
   *
   * Nobody is waiting in the street on a resupply. It is still acknowledged, because every
   * signal here is acknowledged and silence is never a response — but the window says
   * plainly that this is the least urgent thing an operator can send, and it must never
   * compete for attention with something that is not.
   */
  resupply: 600,
  /** Nothing answers a spot report: it is information for the watch, never a request. */
  spot: null,
  /**
   * Null, like Distress, for the opposite reason: a Distress has no window because nothing but a
   * person closes it; a position has none because it asks nothing and nothing answers it.
   */
  position: null,
  distress: null
};

export class SignalError extends Error {}

/**
 * Refuses text longer than a person writes.
 *
 * At the boundary rather than on the input, because a `maxlength` stops only the operator
 * who typed it — not a relay, a fork, or a restored backup.
 */
export function checkedText(payload: SignalPayload | DistressPayload): void {
  const text = (payload as { text?: unknown }).text;
  if (text !== undefined && text !== null && !withinLimit(text, TEXT_MAX)) {
    throw new SignalError(`Keep it to ${TEXT_MAX} characters.`);
  }
  // The field beside it, missed the first time. A Distress carries both.
  const area = (payload as { area?: unknown }).area;
  if (area !== undefined && area !== null && !withinLimit(area, AREA_MAX)) {
    throw new SignalError(`An area is ${AREA_MAX} characters or fewer — a district, never an address.`);
  }
}

export function buildSignal(
  secret: SecretKey,
  to: WatchtowerAddress,
  type: SignalType,
  payload: SignalPayload,
  createdAt: number
) {
  checkedText(payload);
  return {
    kind: KIND_SIGNAL,
    created_at: createdAt,
    // The type is an unencrypted tag so a client can filter without decrypting; the payload
    // is sealed to whoever holds the watch, which is one key for a box and one per phone
    // for a squad. Always the group envelope, even for one holder -- two shapes would let
    // anyone watching a relay sort Watchtowers into "box" and "squad" without decrypting. The
    // signals the escalation executor acts on are sealed to its own key as well (`readersOf`).
    tags: [tagRecipient(to.pubkey), tagSignalType(type)],
    content: sealToWatch(secret, to, payload, type)
  };
}

/**
 * Distress gets its own kind so it is never queued behind routine traffic.
 *
 * It is **always deliberate** — never inferred from silence, a missed window or inactivity
 * [invariant 3]. Nothing in this module can construct one from a timer, and nothing should
 * be added that can.
 */
export function buildDistress(
  secret: SecretKey,
  to: WatchtowerAddress,
  payload: DistressPayload,
  createdAt: number
) {
  checkedText(payload);
  return {
    kind: KIND_DISTRESS,
    created_at: createdAt,
    // No `t` tag: distress is identified by its kind, not by a filterable label, so it
    // cannot be missed by a subscriber filtering on signal types.
    tags: [tagRecipient(to.pubkey)],
    content: sealToWatch(secret, to, payload, 'distress')
  };
}
