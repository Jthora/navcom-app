/**
 * Holding the board, on a phone.
 *
 * This is the watch as a **mode of the same app**, replacing the plan where a Console was
 * served from a box. The premise of that plan was that a box exists, and for the squads
 * this project is actually for, it does not.
 *
 * ## Taking watch is a declaration, not a monitor
 *
 * Nothing here watches anybody. A phone in a pocket with the screen off is not observing a
 * board, and no amount of interface can make it so. What this screen does is let a person
 * **say, on the record, that they are watching** — and then show them what they have taken
 * on, so they can actually do it.
 *
 * That distinction is the whole design, and it is why:
 *
 * - **Nothing is inferred from the app being open.** Taking watch is an explicit act, and
 *   so is standing down. Closing the tab does not end a watch, because a watch that ended
 *   when a screen closed would end without anybody being told
 * - **Overdue is shown, never acted on.** The board marks somebody past their time and
 *   stops there. It pages nobody, contacts nobody, and starts no ladder [invariant 3]
 * - **Only a Distress makes a sound, and only on the Watch screen while it is open.** A person
 *   who took watch is expected to look; a page that promised to interrupt them while closed
 *   would be promising something it cannot deliver, so the screen says *while this is open*
 *   and keeps itself lit [`raise.svelte.ts`]. Nothing else on the board sounds or badges
 *
 * ## Where the holder is announced
 *
 * Station goes only to relays this phone hears on, renewed each beat on those that have kept
 * answering, so a relay it cannot hear on reads Dark within five minutes. **A relay that leaves the
 * watch's list while this phone is on station is told Dark at once**, a single time, signed by the
 * watch key and stamped later than any state this phone has signed — never a relay still on the
 * list, and only where this phone's own claim could still be read: a relay it sent its Station to
 * during this holding within the last 420 seconds, `STALE_AFTER_SECONDS` and the clock tolerance
 * (decided 2026-10-07; `watch-state.spec.md`). Straight after that Dark the holder is announced again
 * on the relays still heard, so an operator reading an old relay and a current one reads On station
 * at once rather than Dark until the next beat. A holder who stands down before the board has
 * followed such a change tells it with the stand-down's own Dark, which goes to the relays the board
 * was listening on as well as the list.
 *
 * ## Who can read what
 *
 * Signals are sealed to the **holders** — each member's own operator key — so a member
 * reads the board with their own key and never needs the watch's. The watch key signs
 * answers and watch state, which is a separate job [`watch-key.ts`].
 */

import { finalizeEvent, getPublicKey } from 'nostr-tools/pure';
import type { Event } from 'nostr-tools/core';
import {
  CLOCK_TOLERANCE_SECONDS,
  DEFAULT_WINDOWS,
  KIND_DISTRESS,
  KIND_RESPONSE,
  KIND_SIGNAL,
  KIND_WATCH_STATE,
  STALE_AFTER_SECONDS,
  buildResponse,
  buildRetirement,
  AREA_MAX,
  boardOrder,
  buildWatchStateEvent,
  checkedIn,
  darkState,
  declineIsValid,
  isOverdue,
  isValidPosition,
  openFromGroup,
  pressedAt,
  readTag,
  signAnswer,
  sameTeam,
  teamOf,
  TEXT_MAX,
  answersNothing,
  open,
  type BoardEntry,
  type EventClock,
  type Position,
  type Provenance,
  type ResponsePayload,
  type SignalType
} from '@navcom/core';
import { loadIdentity } from './identity';
import { loadConfig } from './config';
import { watchRelays } from './relays';
import { usable } from './relay-url';
import { routineTo, sendEach } from './refusing.svelte';
import { subscribeLive, type LiveSubscription } from './subscribe';
import { watchKey, watchPubkey } from './watch-key';
import { night, waited } from './watch-night.svelte';
import { forgetSpots, internalHeard, shownHolder, teamOnBoard } from './internal/watch-side';
import { onWipe } from './storage';
import { measuredClock } from './measured-clock';

/** How often watch state is republished. A stale state reads Dark, which is the point. */
export const WATCH_BEAT_SECONDS = 120;

/**
 * How long standing down waits to read the watch's state before it decides whether to say Dark.
 * Nothing answering in that time is not a reason to stay quiet: it says Dark, the safe direction.
 */
const HANDOVER_READ_MS = 3_000;

/**
 * How long a relay has to have kept answering the board's subscription before this phone renews
 * its holder's claim there [review: relay paths].
 *
 * Renewing wherever the board was hearing *at that instant* let a relay that answers and drops
 * straight away — a volunteer relay in a crash loop, a proxy that kills sockets, a weak cell —
 * keep a named human announced: each reopen answered for a moment, the claim went out in that
 * moment, and it never went stale, while nothing on the phone heard a `Distress` for more than a
 * fraction of a second at a time. Taking the watch is not held to this; renewing it is.
 */
export const HEARD_FOR_MS = 10_000;

/**
 * How long a Station this phone sent can still be read as one: `STALE_AFTER_SECONDS`, and the clock
 * tolerance an operator's phone allows a state stamped ahead of it. 420 seconds.
 *
 * A relay that leaves the list is told Dark only if this phone sent its Station there within this
 * long [`watch-state.spec.md`]. Past it, the claim there already reads Dark to everyone, and a Dark
 * sent now could land on whoever else holds the watch on that relay.
 */
export const CLAIM_READABLE_SECONDS = STALE_AFTER_SECONDS + CLOCK_TOLERANCE_SECONDS;

export interface Waiting {
  id: string;
  operator: string;
  callsign: string;
  type: SignalType | 'distress';
  text: string | null;
  /** The area they gave, as they gave it: their sign-on's, or none. */
  area: string | null;
  /** Where they were when they sent it, if they share it: a Distress carries their last fix. */
  position: Position | null;
  /** An Assist's "now" or "soon": how long the watch has. */
  urgency?: 'soon' | 'now';
  /** The team a Distress named, for a board that has not heard them sign on. */
  team?: string;
  at: number;
  /**
   * The relays it arrived on. They are ones the sender published to, so they are where an answer
   * can reach them, whatever this watch's own relays have become since [review: relay paths].
   */
  heardOn: string[];
  /**
   * When its sender says they sent it, for one handed over as history: a relay keeping ephemeral
   * events, as strfry does for five minutes, gives a board that has just opened what was sent
   * before it was listening. Shown as earlier rather than as new, and aged by it [live check,
   * 2026-10-28]. Undefined for one heard live.
   */
  before?: number;
  /** A `Distress` this watch has already answered — here, or before this screen opened. */
  answered?: true;
  /**
   * When the phone took `position`, as the board dates every fix: its own time, never later than the
   * message it came in [`apply`, `fixAt`]. Null where there is no fix. The card read the fix as old as
   * the signal's arrival, and every retry arrived anew, so a fix lost underground half an hour before
   * read under eighty seconds old for as long as nobody answered [safety audit D1, D2].
   */
  position_at?: number | null;
  /**
   * Every attempt of this `Distress` heard here, oldest first; `id` is the first. A phone re-signs an
   * unanswered `Distress` every 20–80 s, and each attempt is a new event: the board made each a card
   * of its own. An attempt from somebody whose `Distress` is open and unanswered here is a retry of
   * it -- the escalation registry's rule for one emergency (core `LadderRegistry.open`) -- and joins
   * this card. Undefined for anything but a `Distress`.
   */
  attempts?: string[];
  /** When this watch received the newest of `attempts`, in its own clock. */
  lastAt?: number;
  /**
   * When the newest of `attempts` was sent, as this watch dates it: when it arrived, or, for one a relay
   * kept from before this screen opened, when it says it was sent, never later than it arrived. What
   * decides whether a later attempt is this Distress still sending [`DISTRESS_JOINS_FOR_SECONDS`].
   */
  newestAt?: number;
}

/**
 * How long a `Distress` card goes on taking attempts with none heard: as long as a ladder lasts before
 * it is exhausted (core `DEFAULT_WINDOWS`, paging and then contact, ten minutes).
 *
 * A phone still sending re-signs every 20 to 80 s, so a card that has heard nothing for that long
 * belongs to a `Distress` that stopped -- stood down, the page closed, the phone wiped or out of
 * reach -- and whose ladder a box would have exhausted. An attempt after that is somebody raising it
 * again, and the escalation registry starts a fresh ladder for it [core `LadderRegistry.open`]: so it
 * starts a fresh card, aging from now, with nothing of the old one's words, place or attempts. Joined
 * to the old card, a `Distress` raised three hours later read as three hours old, under the old
 * fix's comparisons, and was answered by an attempt the operator's phone had long stopped sending.
 *
 * Narrower than the registry on purpose in one way: a `Distress` that keeps sending past ten minutes
 * stays one card. A box re-pages then; a board pages nobody, and a second card for the same
 * continuing emergency would only split how long the watch has had it.
 */
export const DISTRESS_JOINS_FOR_SECONDS = DEFAULT_WINDOWS.pagingSeconds + DEFAULT_WINDOWS.contactSeconds;

/** Whether `w` has heard an attempt within {@link DISTRESS_JOINS_FOR_SECONDS} of `at`: still sending. */
function stillSending(w: Waiting, at: number): boolean {
  return at - (w.newestAt ?? w.lastAt ?? w.before ?? w.at) <= DISTRESS_JOINS_FOR_SECONDS;
}

/** The attempt of a `Distress` an answer names: the newest heard, which a phone started again since still sent. */
export function newestAttempt(w: Pick<Waiting, 'id' | 'attempts'>): string {
  return w.attempts?.at(-1) ?? w.id;
}

/** Whether `id` is this card's: its own, or an attempt joined to it. */
function holds(w: Waiting, id: string): boolean {
  return w.id === id || (w.attempts?.includes(id) ?? false);
}

type Advertised = { state: string; holder: string | null };

/**
 * How many of each the board will hold.
 *
 * The watch's address is handed to every operator, so anybody holding it can put something
 * on this board — the same open door the escalation executor has. Unbounded, the screen a
 * watch reads during an incident is whatever the last flood left behind.
 *
 * Two limits rather than one, because the two lists are not the same kind of thing. See the
 * intake below.
 */
const ROUTINE_MAX = 200;
const DISTRESS_MAX = 500;

let entries = $state<BoardEntry[]>([]);
let waiting = $state<Waiting[]>([]);
let routineDropped = $state(false);
let distressDropped = $state(false);
/** Nobody can see this watch yet, because taking it never reached a relay. */
let unannounced = $state(false);
/**
 * This holder's claim reached a relay within the last five minutes, so operators read them as on
 * station. Cleared once that long passes with nothing renewed, which is when operators read Dark.
 */
let announced = $state(false);
let announcedUntil: ReturnType<typeof setTimeout> | null = null;
/** Still advertised as staffed, because standing down never reached a relay. */
let stillAdvertised = $state(false);
let darkRetry: ReturnType<typeof setInterval> | null = null;
/** A renewal waiting for a relay that has just started answering to have kept at it. */
let recheck: ReturnType<typeof setTimeout> | null = null;
/**
 * Where each operator was in the last ten minutes, for the watch's map, and only for those sharing
 * exactly: a trail of rough fixes would draw a path nobody walked (the owner's map decisions,
 * 2026-11-03). In this page and nowhere else: never stored, never sent, and gone when this phone
 * stands down, is wiped, or the operator does. It bends "a peer holds where you are, never where you
 * were", for the watch only, and the owner accepted that.
 */
export const TRAIL_SECONDS = 600;
/** The most points kept for one operator: ten minutes at one every fifteen seconds, with room. */
const TRAIL_MAX = 60;
let trails = $state<Record<string, { lat: number; lon: number; at: number }[]>>({});

function noteTrail(from: string, fix: Position | null, said: number): void {
  if (!fix || fix.precision_m !== 0) return;
  const had = (trails[from] ?? []).filter((p) => p.at !== said);
  const all = [...had, { lat: fix.lat, lon: fix.lon, at: said }].sort((a, b) => a.at - b.at);
  const newest = all[all.length - 1]!.at;
  trails = { ...trails, [from]: all.filter((p) => newest - p.at < TRAIL_SECONDS).slice(-TRAIL_MAX) };
}

function dropTrail(from: string): void {
  if (!(from in trails)) return;
  const { [from]: _gone, ...rest } = trails;
  trails = rest;
}

/**
 * The other holders of this key this page has heard claim the watch, each with the newest claim heard.
 *
 * Two holders hold one night together [running-a-night.md], and each claim replaces the other's on the
 * relays, so the board's one advertised state cannot say whether the other is still there. A holder
 * whose laptop slept, or who went home, simply stops claiming; this is where that shows, as a reading
 * and never a sound [the anti-pattern on notifications]: the one still here should know they are alone.
 */
let otherHolders = $state<Record<string, number>>({});
/** Past one beat and a minute's grace, another holder who was claiming the watch has stopped. */
export const HOLDER_QUIET_SECONDS = WATCH_BEAT_SECONDS + 60;

/** A claim put back after another holder of this key said Dark while this phone holds it. */
let reclaim: ReturnType<typeof setTimeout> | null = null;
/**
 * Moved on by taking the watch, standing down, and forgetting it all.
 *
 * Each of those awaits relays, and a person can act again before they answer: retake the watch
 * while a stand-down's Dark is still out, or wipe the phone while it reads who holds the watch. So
 * whatever comes back belongs to the act that is current, and an older one stops where it is —
 * otherwise a failed Dark armed its retry over a holder back on station, and a wipe was followed
 * by a Dark it had promised would not be sent [review: relay paths].
 */
let generation = 0;
/**
 * The `created_at` of the last watch state this phone signed. Each one is later than the last, so
 * a stand-down straight after a take — or a take straight after a stand-down — is never a tie that
 * relays settle by comparing ids, which would leave the older claim standing half the time.
 */
let lastSignedAt = 0;

/**
 * Who this watch is currently advertising as its holder.
 *
 * A holder's device did not watch its **own** watch: `watch.svelte` follows the *configured*
 * Watchtower, and a squad member holds a key rather than a config, so nothing on this device
 * knew what the world was being told about it.
 *
 * That is what made the handover hole invisible from here. Read from the same relays the
 * board already uses, so it costs one filter rather than a connection.
 */
let advertised = $state<Advertised | null>(null);

/**
 * The timestamp of the last sign-on or stand-down applied for each operator.
 *
 * Kept separately because a stand-down **deletes** the entry, and the board still has to
 * remember that it happened — otherwise a stale sign-on arriving afterwards puts somebody
 * back on the board who has gone home.
 *
 * This is the one thing an operator's own clock is good for: ordering two of their own
 * events. The presence store already guards this and says why — *"out-of-order delivery is
 * normal on relays"* — and the board, which is the watch's picture of who is out, did not.
 */
let stateAt: Record<string, number> = {};
/**
 * A check-in from somebody not on this board yet, by when it was said, the newest only, kept until the
 * sign-on that puts them here counts it (the field bench, 2026-12). A restate and a tap travel
 * separately, and a reloaded board can hear the tap first: it was dropped for want of an entry, and the
 * late restate's older check-in showed somebody who had just checked in as past their time. This page
 * only; never more than 500.
 */
let unplaced: Record<string, number> = {};
let onStation = $state(false);
let since = $state(0);
let closer: LiveSubscription | null = null;
/** Which watch the listener is open for, so returning to the screen does not reopen it. */
let listeningTo: string | null = null;
/**
 * The relays the listener was opened on, or last moved to.
 *
 * Only the watch was compared, so a holder who changed relays while on station went on being heard
 * on the old ones and announced on the new — operators who followed the change read On station
 * and nothing on this phone heard their `Distress` [review: relay paths]. A different list is
 * followed now, on the next `start()` or beat — and a relay that leaves it while this phone holds
 * the watch is told Dark, once, so it stops saying a human is on station where nobody here hears.
 */
let listeningOn: string[] = [];
/** The listener these callbacks belong to; anything from one it replaced is ignored. */
let listenToken: object | null = null;
/** The relays the listener is hearing on now: answered, and not closed since. */
let hearing = $state<string[]>([]);
/** Whether every relay has answered or failed at least once since the listener opened. */
let heardBack = $state(false);
/** Hearing nothing at the last look, so the next answer is announced at once. */
let wasDeaf = false;
/** When the advertised state was published, and which event it was: only a newer one replaces it. */
let advertisedAt = $state(0);
let advertisedId = '';
/**
 * The signals this watch has answered, heard from its own responses on the relays.
 *
 * A board is not persisted, so it forgot what it answered whenever the page reloaded — and a relay
 * keeping ephemeral events handed the reloaded board those signals again, as unanswered [live
 * check, 2026-10-28]. The responses are kept just as long, so reading them back says which were
 * dealt with: here, before the reload, or by another holder of the same watch. Bounded, oldest out.
 */
let answeredHere = new Set<string>();
/** Stood down on this page: a Station still on the relays is that stand-down's Dark not yet back. */
let releasedHere = $state(false);
const ANSWERED_HELD = 500;
function answeredBy(id: string): void {
  answeredHere.add(id);
  if (answeredHere.size > ANSWERED_HELD) answeredHere = new Set([...answeredHere].slice(-ANSWERED_HELD));
  // Dealt with: off the board, except a Distress, which stays and says it was answered.
  waiting = waiting
    .filter((w) => w.type === 'distress' || w.id !== id)
    .map((w) => (holds(w, id) && !w.answered ? { ...w, answered: true as const } : w));
}
/**
 * Whether a response of this watch's deals with the signal it names: an answer, a decline, or a
 * person acknowledging. Not being asked to check in or an Assist passed on, which name a signal and
 * answer none [core `answersNothing`], and not a box's ladder report about a Distress, which is not
 * a person having it. Opened with the watch key where this phone holds it; a member without it reads
 * by what the response names, as before.
 */
function dealtWith(event: Event): boolean {
  const secret = watchKey();
  const operator = readTag(event.tags, 'p');
  if (!secret || !operator) return true;
  let r: ResponsePayload;
  try {
    r = open<ResponsePayload>(secret, operator, event.content);
  } catch {
    return true;
  }
  if (answersNothing(r.type)) return false;
  return r.type === 'answer' || r.type === 'declined' || (r.type === 'ack' && r.responder?.kind === 'human');
}
let beat: ReturnType<typeof setInterval> | null = null;
/**
 * Each operator's latest signal, and where it was heard: what an ask to check in names, and where
 * they listen. Not state anybody reads, and gone with the board.
 */
let lastHeard: Record<string, { id: string; heardOn: string[] }> = {};
/**
 * Each operator's sign-on, by its id: what a `contact` or a `passed-on` names. They named the latest
 * signal instead, and when that was somebody's Distress or their question, this board heard its own
 * note back as the answer to it (found 2026-11-02): a Distress read *Answered* and stopped sounding.
 */
let signedOnAs: Record<string, string> = {};
/** When this watch last asked each operator to check in, until they do or stand down. */
let askedAt = $state<Record<string, number>>({});
/** Who each Assist was passed on to, by its id. Gone with the board. */
let passedOnFor = $state<Record<string, string[]>>({});
/**
 * What this watch last told the people out, who it reached, when, and to which teams: `at` on this
 * phone's clock, as the screen reads it beside the words, and `stamp` the one it was sent with, which
 * everybody told it again is told it was said at. Gone with the board.
 */
let told = $state<{ text: string | null; to: string[]; at: number; stamp: number; teams: string[] } | null>(null);
/** Who has been told it again since: once each, on the first live signal heard from them after it. */
let retold = new Set<string>();

const inTeams = (e: BoardEntry, teams: readonly string[]) => teams.length === 0 || teams.some((t) => sameTeam(e.team, t));

/** The notice, or its clearing, to each of these, stamped `stamp`: who a relay took it for. */
async function reach(to: readonly BoardEntry[], text: string | null, stamp: number): Promise<string[]> {
  const sent = await Promise.all(to.map(async (e) => ((await noticeTo(e.operator, text, stamp)) ? e.callsign : null)));
  return sent.filter((c): c is string => c !== null);
}

/**
 * The notice, or its clearing, to one operator, signed now and stamped `stamp`; told again, it carries
 * `saidAt`, the stamp it was first sent with [core `noticeSaidAt`].
 */
async function noticeTo(operator: string, text: string | null, stamp: number, saidAt?: number): Promise<boolean> {
  const secret = watchKey();
  const last = lastHeard[operator];
  const signOn = signedOnAs[operator];
  if (!secret || !last || !signOn) return false;
  const payload: ResponsePayload = {
    type: 'notice',
    responder: { kind: 'human', callsign: loadIdentity()?.callsign ?? 'watch' },
    text,
    provenance: null,
    ...(saidAt === undefined ? {} : { said_at: saidAt })
  };
  const event = finalizeEvent(buildResponse(secret, operator, signOn, payload, stamp), secret);
  return (await publishEach(usable([...last.heardOn, ...watchRelays()]), event)).length > 0;
}

/**
 * Telling somebody heard from again what stands, once: **a new notice, signed now** on the measured
 * clock, saying when it was first said (decided 2026-12-22). It went on its first stamp, and every
 * relay running strfry refuses an ephemeral event more than a minute behind its clock, so anybody told
 * it again a minute or more later -- everybody it is for: somebody who was in a dead zone, or signed on
 * after it -- was told nothing. Their phone dates it as first said, so it never reads newer than it is
 * and is never shown twice.
 */
function retell(operator: string): void {
  const standing = told;
  if (!standing || retold.has(operator)) return;
  const e = entries.find((x) => x.operator === operator);
  if (!e || !inTeams(e, standing.teams)) return;
  retold.add(operator);
  void noticeTo(operator, standing.text, measuredClock.now(), standing.stamp);
}
/**
 * Where this holding has sent its Station, and when it last did, in this phone's seconds: every
 * relay it was sent to, not only the ones that took it — one that timed out may still have it.
 *
 * Emptied on taking the watch, standing down and forgetting it all, so a relay claimed in an earlier
 * holding is never told Dark by this one: whoever holds the watch there now may be somebody else.
 */
let claimed = new Map<string, number>();

/** Anything sealed to us that we could not open is dropped, never guessed at. */
function readSignal(event: Event): { from: string; payload: Record<string, unknown> } | null {
  const identity = loadIdentity();
  if (!identity) return null;
  try {
    return {
      from: event.pubkey,
      payload: openFromGroup<Record<string, unknown>>(identity.secretKey, event.pubkey, event.content)
    };
  } catch {
    return null;
  }
}

export const board = {
  /** The team an operator on this board gave at sign-on, or that their Distress named, or null. */
  teamFor(operator: string): string | null {
    return entries.find((e) => e.operator === operator)?.team ?? waiting.find((w) => w.operator === operator && w.team)?.team ?? null;
  },

  /** Who is out, as this device has heard it. Never persisted — the board expires [C27]. */
  get entries(): BoardEntry[] {
    return board.entriesAt(Math.floor(Date.now() / 1000));
  },

  /**
   * The board as it stands at `now`, in the order a watch reads it [core `boardOrder`].
   *
   * A screen passes a clock that moves. Read through `entries` alone, overdue was decided only when
   * something arrived, so on a quiet night somebody passed their time and the board still read
   * active until the next signal from anybody.
   *
   * While a private team is open here [`teamOnBoard`], its members are past their time by the team's
   * grace, as the team panel marks them, and a member it keeps who is out and has not been heard by this
   * board since it opened is on it from that record: a reload, or a new holder, otherwise lost a member
   * whose phone had gone silent (the field bench, 2026-12). Read here, never kept in the board.
   */
  entriesAt(now: number): BoardEntry[] {
    const team = teamOnBoard();
    const here = new Set(entries.map((e) => e.operator));
    const kept = (team?.kept ?? [])
      .filter((k) => !here.has(k.operator))
      // A Distress of theirs on the board is what their row says [invariant 2].
      .map((k) => (waiting.some((w) => w.type === 'distress' && w.operator === k.operator) ? { ...k, status: 'distress' as const } : k));
    return [...entries, ...kept]
      .map((e) => ({ ...e, status: isOverdue(e, now, team?.members.has(e.operator) ? team.lifetimes : undefined) ? ('overdue' as const) : e.status }))
      .sort(boardOrder);
  },

  /**
   * Whether this board has heard them sign on itself: what an ask to check in names, with where they
   * listen, and what their phone's build is read from. A member on the board from the private team's
   * record alone has not been, and is neither asked nor called an older build.
   */
  heardSignOn(operator: string): boolean {
    return !!lastHeard[operator] && !!signedOnAs[operator];
  },

  /**
   * Signals somebody is waiting on an answer to. Oldest first — they have waited longest.
   *
   * **Resupply is deliberately not here.** It is a request that can wait until somebody is
   * somewhere warm, and putting it in the same list as *"I need someone"* would make it
   * compete for attention with things that matter more. That is the alarm-fatigue problem
   * in a quieter dress: a list where most entries do not matter teaches somebody to skim
   * the list.
   */
  /**
   * A `Distress`, and nothing else, oldest first.
   *
   * **Its own list because the spec says so**: `20911` is a separate kind precisely so
   * clients can prioritise it independently of routine traffic [`signals.spec.md`]. This
   * board flattened it into one queue sorted by arrival, styled red and otherwise equal — so
   * a hundred queries arriving first put a `Distress` a hundred rows down the screen a watch
   * reads when somebody is in trouble. Red is not prioritisation if you have to scroll to
   * find it.
   */
  get distress(): Waiting[] {
    return [...waiting].filter((w) => w.type === 'distress').sort((a, b) => a.at - b.at);
  },

  /** An Assist marked *now* first, since the watch has least time for it; then oldest first. */
  get waiting(): Waiting[] {
    const now = (w: Waiting) => (w.urgency === 'now' ? 0 : 1);
    return [...waiting]
      .filter((w) => w.type !== 'resupply' && w.type !== 'distress')
      .sort((a, b) => now(a) - now(b) || a.at - b.at);
  },

  /**
   * Whether taking the watch actually reached anyone.
   *
   * Being on station is a claim made *to other people*. A watch holder whose screen says
   * "On station" while nothing was published is covering nobody and does not know it.
   */
  get unannounced(): boolean {
    return unannounced;
  },

  /**
   * Whether operators read this holder as on station right now: a claim of theirs reached a relay
   * within the last five minutes. False before the first one lands, and again once five minutes
   * pass with nothing renewed — after a take while this phone heard nothing, or after it stopped
   * hearing.
   */
  get announced(): boolean {
    return announced;
  },

  /**
   * Whether standing down actually reached anyone.
   *
   * The worse direction by far, and the one this module already explains: watch state is
   * replaceable, so a Dark that never lands leaves the previous state on the relay and
   * **every operator goes on believing a human is watching** [invariant 4].
   */
  get stillAdvertised(): boolean {
    return stillAdvertised;
  },

  /**
   * Off watch on this phone, and the relays still naming this holder as on station.
   *
   * Holding lives in the page: a reload, or a phone that discarded the tab, ends it with nothing
   * said, and the last claim stays on the relays until it goes stale — up to five minutes of
   * operators reading a person here who is not. The screen said "Nobody" all the while [live
   * check, 2026-10-28]. Read from this watch's own state, which the board already listens to.
   */
  get orphaned(): { until: number } | null {
    if (onStation || releasedHere || stillAdvertised || advertised?.state !== 'station') return null;
    const callsign = loadIdentity()?.callsign;
    if (!callsign || advertised.holder !== callsign) return null;
    const until = advertisedAt + STALE_AFTER_SECONDS;
    return until > Math.floor(Date.now() / 1000) ? { until } : null;
  },

  /** Whether routine traffic is arriving faster than the board will hold. */
  get routineDropped(): boolean {
    return routineDropped;
  },

  /** Whether even the Distress list has been capped, which is an extraordinary state. */
  get distressDropped(): boolean {
    return distressDropped;
  },

  /** What ran out. Its own list, quiet, and nobody is waiting in the street on it. */
  get restock(): Waiting[] {
    return [...waiting].filter((w) => w.type === 'resupply').sort((a, b) => a.at - b.at);
  },

  get onStation(): boolean {
    return onStation;
  },

  get since(): number {
    return since;
  },

  /**
   * Whether this phone is hearing the watch on no relay at all [review: relay paths].
   *
   * Known only once every relay has answered or failed, and true while none of them is answering
   * its subscription: refused, dropped, or held without a word. A holder in this state would not
   * hear a `Distress`, so nothing more is announced until a relay has kept answering for
   * {@link HEARD_FOR_MS}.
   */
  get deaf(): boolean {
    return heardBack && hearing.length === 0;
  },

  /**
   * Starts listening.
   *
   * Listening is not holding watch. A member off watch still sees the board — that is the
   * squad trade, stated in the spec — and it is also what makes handover possible without
   * anything being transferred.
   */
  start(): void {
    follow();
  },

  /**
   * Goes on station.
   *
   * Explicit and ceremonial, because signing on means something. Everyone out sees the
   * callsign of whoever took it — an operator must never be unable to name who is behind
   * them [invariant 4].
   */
  async takeWatch(): Promise<void> {
    const secret = watchKey();
    const identity = loadIdentity();
    const urls = usable(watchRelays());
    if (!secret || !identity?.callsign || urls.length === 0) return;

    const mine = ++generation;
    releasedHere = false;
    // A new holding: nothing claimed by an earlier one is this one's to retract.
    claimed = new Map();
    // Holding a watch is hearing it: the listener is opened here if no screen opened it. Before this
    // take counts as on station, so a relay that left the list while nobody here held the watch is
    // let go without a Dark this phone never owed it — it was never told this holder was there.
    follow();
    since = Math.floor(Date.now() / 1000);
    onStation = true;
    night.note('Took the watch');
    // A stand-down still retrying its Dark would land it on top of this claim.
    if (darkRetry) clearInterval(darkRetry);
    darkRetry = null;
    stillAdvertised = false;
    unannounced = false;
    setAnnounced(false);
    if (beat) clearInterval(beat);
    beat = setInterval(() => {
      if (!onStation) return;
      // A change of relays made on another screen is followed before anything is claimed — and
      // where following it told a relay Dark, it has already announced this holder again, once.
      if (follow()) return;
      // The beat is also the retry: a watch that could not announce itself heals here as
      // soon as there is signal, and the warning clears with it.
      //
      // **Only where this phone is listening** [audit: relay paths, F09; review: relay paths].
      // The beat used to outlive the board, so a holder who left the Watch screen went on being
      // announced as a human on station while nothing on the phone could hear a Distress. Then it
      // checked only that a listener existed — and one whose every relay refused it, or held it
      // without a word, still existed. A relay this phone cannot hear on — or heard on only for a
      // moment — is not told again, so the claim there goes stale and reads Dark within five
      // minutes, which is then true.
      void announce();
    }, WATCH_BEAT_SECONDS * 1000);

    // Reported, not assumed. Everyone out sees the callsign of whoever took it — so if
    // nothing was published, this operator is covering nobody and needs to know now rather
    // than at the moment somebody needs them.
    //
    // Where this phone hears [review: relay paths]: the relays it hears on now, and if it hears on
    // none yet, the ones it has not heard back from at all — never one that has already refused,
    // dropped or ignored the board. Once every relay has answered or failed and none is hearing,
    // that is nowhere, which the screen says. An unknown relay that then turns out not to answer
    // keeps this one claim until it reads Dark, within five minutes, because nothing renews it.
    const hearingNow = closer?.listening() ?? [];
    const on = hearingNow.length > 0 ? hearingNow : (closer?.pending() ?? []);
    if (on.length === 0) return;
    const ok = await publishState(secret, identity.callsign, since, on);
    // Stood down, or wiped, while that was out: what it says about this take no longer applies.
    if (generation !== mine) return;
    unannounced = !ok;
    if (ok) setAnnounced(true);
  },

  /**
   * Stands down, and says so.
   *
   * **Publishes Dark rather than going quiet.** Simply stopping would leave the last state
   * on the relay until it went stale, and every operator reading it in the meantime would
   * believe a human was watching. Dark is a supported state, honestly reported.
   */
  async standDown(): Promise<void> {
    const secret = watchKey();
    const urls = usable(watchRelays());
    const mine = ++generation;
    if (onStation) night.note('Stood down');
    onStation = false;
    releasedHere = true;
    trails = {};
    // The holding is over; its Dark below goes where it always went, and a later one claims afresh.
    claimed = new Map();
    unannounced = false;
    setAnnounced(false);
    if (beat) clearInterval(beat);
    beat = null;
    if (recheck) clearTimeout(recheck);
    recheck = null;
    if (reclaim) clearTimeout(reclaim);
    reclaim = null;
    // An earlier stand-down's retry is this one's to finish: it retries for itself if it must.
    if (darkRetry) clearInterval(darkRetry);
    darkRetry = null;
    if (!secret || urls.length === 0) return;
    // Captured now: the screen's *Give up this watch* removes the key straight after calling this.
    const author = getPublicKey(secret);
    const listenedOn = listeningOn;

    /*
     * Only whoever is currently advertised may publish Dark.
     *
     * A squad shares one watch key and watch state is **replaceable**, so any holder can
     * overwrite it. In a handover that is a hole: Wren takes the watch, Raven takes it over
     * mid-shift, Wren stands down — and Wren's Dark replaces Raven's `station`. **The watch
     * reads Dark while Raven is holding it**, and an operator signing on is told nobody is
     * watching when somebody is. Raven's heartbeat corrects it up to two minutes later.
     *
     * Standing down is always honoured locally. What is conditional is *speaking for the
     * watch*, and somebody who has already handed over does not.
     *
     * **Read where Dark would go, not only where the listener happened to be** [review: relay
     * paths]. The guard trusted what the board's listener had heard, and after a change of relays
     * the listener had not heard the new ones — so Dark went out over a holder who had taken over
     * there. The relays Dark is about to reach and the ones the board listens on are asked now,
     * briefly; nothing answering is not a reason to stay quiet.
     *
     * **And Dark goes to both** [review: hold decisions]. A relay that left the list while this
     * phone was on station, before the board followed the change — saved on another screen, with
     * the next beat up to two minutes off — still carries this holder's Station. The guard read it
     * and Dark skipped it, so it went on saying a human was on station after they had stood down,
     * and a later take, which follows the list before it counts as on station, never told it either.
     */
    const callsign = loadIdentity()?.callsign;
    const newest = await newestState(author, usable([...urls, ...listenedOn]));
    // Taken up again while that was read, and the new claim stands; or wiped, and nothing is sent.
    if (generation !== mine) return;
    // A Station old enough to read as Dark speaks for nobody, and must not silence this one.
    const fresh = Math.floor(Date.now() / 1000) - newest.at < STALE_AFTER_SECONDS;
    const holder = newest.state?.state === 'station' ? newest.state.holder : null;
    if (fresh && holder && callsign && holder !== callsign) {
      console.info('[watch] handed over to ' + holder + ' — not publishing Dark over them');
      // Whatever this phone once published has been replaced by their claim.
      stillAdvertised = false;
      return;
    }

    /*
     * Whether Dark actually landed.
     *
     * This function's whole reason for existing is two lines above it: going quiet would
     * leave the previous state on the relay and every operator reading it would believe a
     * human was watching. **A Dark that fails to publish produces exactly that** — and it is
     * worse than never standing down, because the heartbeat that would have kept refreshing
     * the state has just been cleared, so nothing retries and nothing expires it soon.
     *
     * So it retries until it lands, and says so until it does. This is the one place in the
     * app where going quiet is not a safe default.
     *
     * Unless the holder took the watch back, or wiped the phone, while it was out: then there is
     * nothing to retry — a Dark retried over a holder back on station would land on their claim.
     */
    const landed = await publishDark(secret, listenedOn);
    if (generation !== mine) return;
    stillAdvertised = !landed;
    if (landed) return;

    /*
     * The captured secret, not a fresh read.
     *
     * This re-read `watchKey()` on every tick, and the screen's *Give up this watch* removes
     * that key the moment it calls this — so from the first failed publish the retry returned
     * immediately, forever, while `stillAdvertised` stayed true and the relay went on telling
     * every operator that a named human was watching. Invariant 4, produced by the loop written
     * to prevent it.
     */
    darkRetry = setInterval(() => {
      void publishDark(secret, listenedOn).then((ok) => {
        // One that lands after the watch was taken back, or another stand-down began, speaks for
        // neither: the warning and the retry belong to whatever is current.
        if (!ok || generation !== mine) return;
        stillAdvertised = false;
        if (darkRetry) clearInterval(darkRetry);
        darkRetry = null;
      });
    }, WATCH_BEAT_SECONDS * 1000);
  },

  /**
   * Answers somebody.
   *
   * The answer is signed by the watch and sealed to the one operator who asked. Answering
   * takes the signal off the board because it has been dealt with — **except a `Distress`,
   * which only a human ending it can clear** [invariant 2]. There is no button here that
   * closes one.
   *
   * `declining` sends *"nobody is coming"* instead of an answer. It is a real reply and the
   * honest one when a watch has nobody to send: an operator who asked for help, got an
   * acknowledgement and waited is worse off than one who was told plainly. Core refuses it
   * for a `Distress`, and this checks before sending rather than trusting the caller.
   */
  async answer(given: Waiting, text: string, declining = false, provenance: Provenance | null = null): Promise<boolean> {
    // As the board holds it now: an attempt may have joined the card since the screen drew it.
    const item = waiting.find((w) => w.id === given.id) ?? given;
    /*
     * A `Distress` is answered by its newest attempt [`newestAttempt`]. The phone accepts any attempt
     * it sent, and the ladder any it joined; a phone started again since the first sent only the
     * newer ones, and an answer naming the first would read there as an answer to an earlier Distress.
     */
    const names = item.type === 'distress' ? newestAttempt(item) : item.id;
    const secret = watchKey();
    const urls = watchRelays();
    if (!secret || urls.length === 0) return false;

    // Refused in core, not here, so no second surface can forget. A watch able to decline a
    // Distress could end it with a tap [invariant 2].
    if (declining && !declineIsValid(item.type)) return false;

    const identity = loadIdentity();
    const payload: ResponsePayload = {
      type: declining ? 'declined' : item.type === 'distress' ? 'ack' : 'answer',
      // A person, saying so. An operator must never be uncertain whether they are
      // talking to one [invariant 5], and this is the field that decides it.
      responder: { kind: 'human', callsign: identity?.callsign ?? 'watch' },
      text: text.trim() || null,
      // Only what the holder attached from a directory record, verbatim [`lookup.ts`]. A
      // hand-written answer carries none: claiming provenance for it would dress it as
      // verified, and a confident wrong answer at 10pm is the worst failure available here.
      provenance: declining ? null : provenance
    };
    /*
     * Signed by this holder's own key as well as the watch's [G3; `signals.spec.md`, *The answer
     * signature*].
     *
     * Every member holds the watch key, and so does everybody who ever did, so an answer the watch
     * key alone signs says only that somebody who once held the watch sent it — and an operator's
     * phone that knows its holders no longer ends a `Distress` on that. This member's own signature,
     * bound to the operator, the watch, the one id this answer names and every word of it, is what
     * it ends on. An older operator's phone ignores it and ends on the watch key, as before.
     */
    const signed = identity
      ? signAnswer(identity.secretKey, { watch: getPublicKey(secret), operator: item.operator, ids: [names] }, payload)
      : payload;
    /*
     * On this phone's clock as measured [`measured-clock.ts`], as everything it signs to a relay that
     * may refuse it for its time: a `20912` is ephemeral, and a holder whose phone ran a minute slow
     * had every answer refused by every relay running strfry, a `Distress` answer among them.
     */
    const event = finalizeEvent(buildResponse(secret, item.operator, names, signed, measuredClock.now()), secret);
    /*
     * Taken off the board only once it has actually gone.
     *
     * The result was discarded, so an answer that reached no relay still cleared the item —
     * the watch believed they had replied and the operator got nothing. Leaving it in place
     * is what lets somebody notice and try again.
     *
     * **Gone to where they will hear it** [review: relay paths]. The answer went only to this
     * watch's relays as they are now, and counted as sent if any took it — so a holder who had
     * changed relays answered a `Distress` heard on the old one where its sender never listens,
     * was told it had gone, and the sender's phone went on to say nobody was coming. It goes to
     * the relays the signal arrived on as well, and counts as sent only if one of those took it:
     * the sender published there, and listens there.
     */
    const heard = usable(item.heardOn ?? []);
    const took = await publishEach(usable([...heard, ...urls]), event);
    const sent = heard.length > 0 ? took.some((url) => heard.includes(url)) : took.length > 0;
    if (!sent) return false;
    const wait = Math.floor(Date.now() / 1000) - (item.before ?? item.at);
    night.note(
      `${declining ? 'Told' : item.type === 'distress' ? 'Acknowledged' : 'Answered'} ${named(item.operator, item.callsign)}’s ${item.type}` +
        `${declining ? ' that nobody can come' : ''}${provenance ? ', from a directory record' : ''}, ` +
        waited(wait) +
        (item.before !== undefined ? ' (sent before this screen opened)' : ''),
      undefined,
      // Only a first answer with its true wait: one sent before this screen opened waited longer than it says.
      item.before === undefined ? { type: item.type, waited: Math.max(0, wait) } : undefined
    );

    // A Distress stays until a human has actually ended it, which is not something this
    // screen can know. Acknowledging is telling them somebody is awake, not that it is over.
    if (item.type !== 'distress') {
      waiting = waiting.filter((w) => w.id !== item.id);
      routineDropped = false;
    }
    return true;
  },

  /**
   * *"You are past the time you gave."* Asking an operator past their time to check in.
   *
   * What `watch-state.spec.md` requires on overdue — attempt contact with the operator — on a watch
   * held on phones, where the daemon that does it on a box is not running. The same `contact` the
   * daemon sends, which the operator's phone already shows and never sounds [`overdue.svelte.ts`].
   *
   * **The holder's act, never the phone's.** A person is holding this board and decides; nothing
   * is sent because a timer passed [invariant 3]. It goes to the operator and nobody else: not
   * peers, not on-call, not a ladder.
   */
  async askToCheckIn(operator: string): Promise<boolean> {
    const secret = watchKey();
    const last = lastHeard[operator];
    const signOn = signedOnAs[operator];
    if (!secret || !last || !signOn) return false;
    const identity = loadIdentity();
    const payload: ResponsePayload = {
      type: 'contact',
      responder: { kind: 'human', callsign: identity?.callsign ?? 'watch' },
      text: 'You are past the time you gave. Check in if you are still out, or stand down if you are home.',
      provenance: null
    };
    const event = finalizeEvent(buildResponse(secret, operator, signOn, payload, measuredClock.now()), secret);
    const took = await publishEach(usable([...last.heardOn, ...watchRelays()]), event);
    if (took.length === 0) return false;
    askedAt = { ...askedAt, [operator]: Math.floor(Date.now() / 1000) };
    night.note(`Asked ${named(operator, entries.find((e) => e.operator === operator)?.callsign ?? operator.slice(0, 8))} to check in`);
    return true;
  },

  /**
   * Passing an `Assist` on to the others out [core `passed-on`].
   *
   * To everybody on this board but the person who asked and anybody in Distress, or to those of them
   * the holder chose, each sealed to them alone and naming their sign-on, in the holder's words. Gives back who it reached: an offer that
   * reached nobody is said as that, not as sent.
   */
  async passOn(item: Waiting, text: string, only: readonly string[] | null = null): Promise<string[]> {
    const secret = watchKey();
    if (!secret || item.type !== 'assist' || !text.trim()) return [];
    const identity = loadIdentity();
    const reached: string[] = [];
    for (const e of entries) {
      // Somebody in Distress is not who an offer of somebody else's goes to. `only`, where the
      // holder chose whom: some teams, or the nearest few.
      if (e.operator === item.operator || e.status === 'distress') continue;
      if (only !== null && !only.includes(e.operator)) continue;
      const last = lastHeard[e.operator];
      const signOn = signedOnAs[e.operator];
      if (!last || !signOn) continue;
      const payload: ResponsePayload = {
        type: 'passed-on',
        responder: { kind: 'human', callsign: identity?.callsign ?? 'watch' },
        text: text.trim(),
        provenance: null
      };
      const event = finalizeEvent(buildResponse(secret, e.operator, signOn, payload, measuredClock.now()), secret);
      if ((await publishEach(usable([...last.heardOn, ...watchRelays()]), event)).length > 0) reached.push(e.callsign);
    }
    if (reached.length > 0) {
      passedOnFor = { ...passedOnFor, [item.id]: reached };
      night.note(`Passed ${named(item.operator, item.callsign)}’s assist on to ${reached.join(', ')}`);
    }
    return reached;
  },

  /** Who an Assist was passed on to from here, or null. */
  passedTo(id: string): string[] | null {
    return passedOnFor[id] ?? null;
  },

  /**
   * Telling everybody out, or the teams chosen, what is happening [core `notice`].
   *
   * To each operator on this board in those teams, each sealed to them alone and naming their
   * sign-on, in the holder's words. What is happening, never what to do: nothing is asked back
   * [invariant 8]. Gives back who it reached, and an offer that reached nobody is said as that.
   *
   * **It stands until it is cleared or replaced** (2026-11-02). A relay taking it is not a phone
   * hearing it, and somebody in a dead zone, or signing on later, heard nothing; so each operator
   * is told it again once, on the first signal this board hears from them afterwards: a new notice,
   * signed then, that says when it was first said, so it never reads newer than it is.
   */
  async tellOut(words: string, teams: readonly string[] = []): Promise<string[]> {
    const text = words.trim().slice(0, TEXT_MAX);
    if (!watchKey() || !text) return [];
    const at = Math.floor(Date.now() / 1000);
    // One stamp for everybody, so each one told it again is told the same time it was said.
    const stamp = measuredClock.stamp(at);
    const to = entries.filter((e) => inTeams(e, teams));
    // All at once: twenty people, one at a time, on a congested network is the last one told minutes late.
    const reached = await reach(to, text, stamp);
    /*
     * Said before anybody is out, it stands for whoever signs on: a rally point given at eight for a
     * gathering at nine (the joint night, 2026-11-04). It reached nobody because nobody is here yet, and
     * each phone is told it the first time this board hears it. With somebody to tell and no relay
     * taking it, it did not stand: that is a failure, said as one.
     */
    if (reached.length > 0 || to.length === 0) {
      told = { text, to: reached, at, stamp, teams: [...teams] };
      retold = new Set();
      // Who was told, never what: tonight's record holds actions and callsigns, not words or places.
      night.note(`Told ${teams.length > 0 ? teams.join(', ') : 'everyone out'}: ${reached.length > 0 ? reached.join(', ') : 'nobody out yet, so whoever signs on'}`);
    }
    return reached;
  },

  /** Clearing what the watch told the people out: their phones put it down, and so does anybody told it later. */
  async clearNotice(): Promise<boolean> {
    if (!told || told.text === null || !watchKey()) return false;
    const at = Math.max(Math.floor(Date.now() / 1000), told.at + 1);
    // Later than what it clears on the stamp too, which a measurement landing between them could move.
    const stamp = Math.max(measuredClock.stamp(at), told.stamp + 1);
    const reached = await reach(entries.filter((e) => inTeams(e, told!.teams)), null, stamp);
    told = { text: null, to: reached, at, stamp, teams: told.teams };
    retold = new Set();
    night.note('Cleared what the watch told everyone');
    return true;
  },

  /**
   * Retires this watch's key (2026-11-04, SC3) [core `retire.ts`]: under the old key, a Dark that says
   * who retired it and why, in this holder's name and over their own key's signature. Gives back
   * whether any relay took it. Throws a `RetirementError` for a reason it will not carry.
   *
   * **Stamped as every watch state this phone signs is** [`stateTime`]: on its clock as measured, and
   * later than its own last Station. It was stamped on the phone's own clock, and the state is one
   * replaceable event relays keep the newest of: a holder whose phone ran 90 s slow had beaten its
   * Station a minute earlier on the measured clock, 89 s ahead of the retirement, so a relay kept the
   * Station and every operator under the old key read somebody on station while the key's own holder
   * had retired it (the fix-e follow-up, 2026-12-22).
   */
  async retire(reason: string): Promise<boolean> {
    const key = watchKey();
    const me = loadIdentity();
    if (!key || !me?.callsign) return false;
    // One clock for the event [S-6]: the retirement's stamp is taken from the same measured moment.
    const event = buildRetirement(key, me.secretKey, { by: me.callsign, reason }, stateTime(measuredClock.event()));
    return (await publishEach(usable(watchRelays()), event)).length > 0;
  },

  /** What this watch last told the people out, or null; its text is null once cleared. */
  get told(): { text: string | null; to: string[]; at: number; stamp: number; teams: string[] } | null {
    return told;
  },

  /**
   * The other holders this page has heard claim the watch in the last two hours: each with when, and
   * whether they are still claiming it, or have gone quiet past a beat and a minute's grace.
   */
  othersAt(now: number): { holder: string; at: number; holding: boolean }[] {
    return Object.entries(otherHolders)
      .filter(([, at]) => now - at < 7_200)
      .map(([holder, at]) => ({ holder, at, holding: now - at < HOLDER_QUIET_SECONDS }))
      .sort((a, b) => b.at - a.at);
  },

  /** Where `operator` was in the last ten minutes, oldest first; the watch's map draws it under their blip. */
  trailOf(operator: string, now: number): { lat: number; lon: number }[] {
    return (trails[operator] ?? []).filter((p) => now - p.at < TRAIL_SECONDS).map(({ lat, lon }) => ({ lat, lon }));
  },

  /** When this watch last asked them to check in, until they did; null if it has not. */
  askedAt(operator: string): number | null {
    return askedAt[operator] ?? null;
  },

  /**
   * A screen closing. **Not the end of a watch** — while this phone holds one, the listener
   * stays open with the beat, so a holder who steps away to Status still hears a Distress [audit:
   * relay paths, F09]. The beat announces them only on relays the listener is hearing on.
   */
  stop(): void {
    if (onStation) return;
    unlisten();
  },

  /**
   * Everything this phone holds for a watch, gone, and nothing sent [audit: relay paths, F10].
   *
   * For a panic wipe and a burn. A wipe used to leave the beat running, so a phone wiped in a
   * hurry went on announcing its holder's callsign every two minutes; a burn left a Dark retry
   * that could reopen sockets afterwards. Going quiet is decided: the watch reads Dark to
   * everyone within five minutes, which is true — nobody on this phone is watching.
   */
  forget(): void {
    // Anything still on its way back — a stand-down's read, a Dark — now stops where it is.
    generation++;
    answeredHere = new Set();
    // A wipe has just taken tonight's record off the phone; this screen's copy goes with it.
    night.reload();
    lastHeard = {};
    signedOnAs = {};
    askedAt = {};
    passedOnFor = {};
    told = null;
    retold = new Set();
    trails = {};
    // Said to go with the board, and nothing took them: each names who sent it.
    forgetSpots();
    otherHolders = {};
    unlisten();
    if (beat) clearInterval(beat);
    beat = null;
    if (darkRetry) clearInterval(darkRetry);
    darkRetry = null;
    if (recheck) clearTimeout(recheck);
    recheck = null;
    if (reclaim) clearTimeout(reclaim);
    reclaim = null;
    onStation = false;
    since = 0;
    claimed = new Map();
    unannounced = false;
    setAnnounced(false);
    stillAdvertised = false;
    entries = [];
    waiting = [];
    stateAt = {};
    unplaced = {};
    advertised = null;
    advertisedAt = 0;
    advertisedId = '';
    routineDropped = false;
    distressDropped = false;
  }
};

/*
 * A wipe or a burn in another tab, or while this page sat in the back-forward cache, as well as the
 * wipe screen's own: it named `forget` in its own tab only, so a second tab holding the watch went on
 * drawing everybody on its board, and where they had been, after the phone was wiped [invariant 5].
 */
onWipe(() => board.forget());

/** Closes the listener and forgets what it was hearing. */
function unlisten(): void {
  listenToken = null;
  closer?.close();
  closer = null;
  listeningTo = null;
  listeningOn = [];
  hearing = [];
  heardBack = false;
  wasDeaf = false;
}

/**
 * Opens the listener for the watch's relays as they are now, or moves it there. Returns whether
 * moving it announced this holder again — after telling a relay that left the list Dark — so the
 * beat, which follows the list before it announces, does not announce a second time.
 */
function follow(): boolean {
  const identity = loadIdentity();
  const address = watchPubkey() ?? loadConfig()?.pubkey;
  const urls = usable(watchRelays());
  if (!identity || !address || urls.length === 0) return false;
  if (closer && listeningTo === address) {
    // Already listening for this watch: reopening would leave a gap a Distress could fall into.
    // A change of relays is followed instead, in place — relays on both lists keep their
    // subscription untouched; a new one is asked once its connection is up, and a dropped one
    // is let go at once.
    if (sameRelays(urls, listeningOn)) return false;
    const dropped = listeningOn.filter((url) => !urls.includes(url));
    listeningOn = urls;
    closer.follow(urls);
    if (!onStation) return false;
    /*
     * A relay that left the list while this phone holds the watch is told Dark, once
     * (decided 2026-10-07), **where this phone's own claim could still be read there**: it sent its
     * Station there during this holding, within the last 420 seconds (`CLAIM_READABLE_SECONDS`).
     * Nothing here hears a Distress sent there any more, and that copy otherwise read On station
     * for up to five minutes. Never to a relay still on the list, which the beat renews; never to
     * one this holding never claimed, or claimed too long ago to be read — another holder may be
     * announced there, and a Dark stamped now would replace them [review: hold decisions, D4].
     * Stamped later than anything this phone has signed, so it replaces the Station.
     */
    const dark = dropped.filter(stillReadable);
    if (dark.length === 0) return false;
    for (const url of dark) claimed.delete(url);
    void tellDark(dark);
    /*
     * And announced again straight after, on the relays still heard. An operator reading the old
     * relay and a kept one otherwise read the Dark — newer than every Station — until the next
     * beat, up to two minutes of a watch that was staffed reading as nobody. Stamped after the Dark,
     * and it never reaches the dropped relay: the listener has already let it go.
     */
    void announce();
    return true;
  }

  // The previous listener, which was for another watch, is let go once this one is opened.
  const previous = closer;
  const token = {};
  listenToken = token;
  listeningTo = address;
  listeningOn = urls;
  advertised = null;
  advertisedAt = 0;
  advertisedId = '';
  hearing = [];
  heardBack = false;
  wasDeaf = false;
  /*
   * Two filters per relay, not `subscribeMany` with an array.
   *
   * `subscribeMany(relays, filter, params)` takes **one** filter. This passed two in an
   * array with an `as never` cast, and the cast is the whole story: the array was wrapped
   * again and the REQ went out as `["REQ", id, [f1, f2]]` -- a filter that is itself an
   * array, so it has no `kinds`, no `authors` and no `#`-prefixed keys, and every check a
   * relay makes is skipped. It matched everything.
   *
   * That is why the board's filter could be broken with no effect, and why the first test
   * written for it passed against a deliberately corrupted `#p` and had to be withdrawn.
   * The subscription was not narrow-and-wrong, it was absent: this device was asking a
   * volunteer relay for its entire firehose, on the phone `pool.ts` opens exactly one
   * socket to save.
   *
   * Nothing downstream was fooled -- `readSignal` only keeps what decrypts to this
   * operator -- so the cost was bandwidth, battery and a stranger's relay rather than a
   * wrong board.
   */
  // Live: a watch held for hours outlasts any one socket [audit: relay paths, F19].
  closer = subscribeLive(
    urls,
    [
      { kinds: [KIND_SIGNAL, KIND_DISTRESS], '#p': [address] },
      // This watch's own published state, so a holder can tell whether they are still the
      // one the world is being told about.
      { kinds: [KIND_WATCH_STATE], authors: [address] },
      // And its own answers: which signals were dealt with, whoever of its holders answered.
      { kinds: [KIND_RESPONSE], authors: [address] }
    ],
    {
      onevent: (event: Event, url: string, how: { stored: boolean }) => {
        if (listenToken !== token) return;
        if (event.kind === KIND_WATCH_STATE) {
          // Every claim by another holder, newest or not: which one the relays keep says nothing of
          // whether the other is still here.
          try {
            const claim = JSON.parse(event.content) as Advertised;
            const me = loadIdentity()?.callsign;
            if (claim.state === 'station' && claim.holder && claim.holder !== me && event.created_at > (otherHolders[claim.holder] ?? 0)) {
              otherHolders = { ...otherHolders, [claim.holder]: event.created_at };
            }
          } catch {
            /* unreadable: the newest-wins read below says so */
          }
          // Newest wins, whichever relay answers last [audit: relay paths, F11]: the stand-down
          // guard below trusts this, and a lagging relay's old Station made it refuse to say Dark.
          if (!newer(event, advertisedAt, advertisedId)) return;
          try {
            advertised = JSON.parse(event.content) as Advertised;
            advertisedAt = event.created_at;
            advertisedId = event.id;
          } catch {
            advertised = null;
          }
          if (onStation && advertised?.state === 'dark') reclaimAfter(event.created_at);
          return;
        }
        if (event.kind === KIND_RESPONSE) {
          const to = readTag(event.tags, 'e');
          if (to && dealtWith(event)) answeredBy(to);
          return;
        }
        const read = readSignal(event);
        if (!read) return;
        const type = (event.kind === KIND_DISTRESS
          ? 'distress'
          : readTag(event.tags, 't')) as Waiting['type'] | undefined;
        if (!type) return;
        // Sent before its relay said end-of-stored-events: kept, so sent before this listened.
        apply(type, read.from, read.payload, event, url, how.stored);
      },
      // The same signal from another relay: one more place an answer can reach them.
      onrepeat: (event: Event, url: string) => {
        if (listenToken === token) heardAlsoOn(event.id, url);
      },
      oneose: () => {
        if (listenToken !== token) return;
        heardBack = true;
        listened();
      },
      onlisten: (now: string[]) => {
        if (listenToken !== token) return;
        hearing = now;
        listened();
      }
    }
  );
  previous?.close();
  return false;
}

/** The same relays, in any order. Both lists come out of `usable`, so spelling is settled. */
function sameRelays(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((url) => b.includes(url));
}

/** Newest wins, and of two from the same second the lower id, as NIP-01 settles them. */
function newer(event: Event, at: number, id: string): boolean {
  return event.created_at > at || (event.created_at === at && (id === '' || event.id < id));
}

/**
 * After every change in what the listener hears. Hearing again after hearing nothing is announced
 * without waiting for the beat — once the relay has kept answering for {@link HEARD_FOR_MS}, not
 * the moment it answers, so a relay that answers and drops straight away announces nobody.
 */
function listened(): void {
  const deafNow = heardBack && hearing.length === 0;
  if (wasDeaf && !deafNow && onStation) void announce();
  wasDeaf = deafNow;
}

/**
 * This holder's Station, on the relays the board has heard on for at least {@link HEARD_FOR_MS}
 * without a break, and nowhere else. If it is hearing somewhere but not yet for that long, it looks
 * again once that relay would have been.
 */
async function announce(): Promise<void> {
  if (recheck) clearTimeout(recheck);
  recheck = null;
  const secret = watchKey();
  const who = loadIdentity()?.callsign;
  if (!onStation || !secret || !who || !closer) return;
  const on = closer.listening(HEARD_FOR_MS);
  if (on.length === 0) {
    if (closer.listening().length > 0) recheck = setTimeout(() => void announce(), HEARD_FOR_MS);
    return;
  }
  const mine = generation;
  const ok = await publishState(secret, who, since, on);
  // A stand-down, retake or wipe while that was in flight owns the warning now.
  if (generation !== mine) return;
  unannounced = !ok;
  if (ok) setAnnounced(true);
}

/**
 * Says this holder is here again, at once, after another holder of the same key said Dark.
 *
 * Two holders hold one watch together on a joint night [running-a-night.md], and the watch state is
 * one replaceable event under the key they share, each heartbeat replacing the other's. Whoever took
 * it last finds their own claim newest when they stand down, so the handover guard in `standDown`
 * reads nobody else as holding and says Dark — and every operator signing on was told nobody was
 * watching while somebody was, until the next beat up to two minutes later [journey-night.spec.ts].
 * A reloaded holder pressing Stand down over a relief who still holds did the same.
 *
 * The guard cannot know: a relay keeps only the newest claim, so the other holder's is not there to
 * read. The holder who is still here can, because their screen is open and hearing it. So the one
 * on station puts the claim back, rather than the one leaving guessing whether they are last. It
 * only ever repeats what is true of a live page holding the watch, so it cannot make a claim that a
 * person is here outlast the person.
 *
 * In the second after the Dark: a claim in the same second loses to it on the id, and nothing
 * newer would replace it.
 */
function reclaimAfter(darkAt: number): void {
  if (reclaim) return;
  const wait = Math.max(0, (darkAt + 1) * 1000 - Date.now());
  reclaim = setTimeout(() => {
    reclaim = null;
    void announce();
  }, wait);
}

/**
 * Whether operators read this holder as here. Set when a claim lands, and cleared once a claim
 * that is not renewed would read Dark to them.
 */
function setAnnounced(on: boolean): void {
  if (announcedUntil) clearTimeout(announcedUntil);
  announcedUntil = null;
  announced = on;
  if (!on) return;
  announcedUntil = setTimeout(() => {
    announcedUntil = null;
    announced = false;
  }, STALE_AFTER_SECONDS * 1000);
}

/**
 * When the next watch state this phone signs is stamped: now, and never at or before the last.
 *
 * Now on this phone's clock as measured [`measured-clock.ts`]. The state is one replaceable event
 * under a key several holders share, and relays keep the newest by its stamp: a holder whose phone
 * ran three minutes slow put On station behind a Dark another holder had signed a minute earlier, and
 * the relay kept the Dark. A phone running fast was read as a clock problem by every operator.
 */
function stateTime(clock: EventClock): number {
  lastSignedAt = Math.max(clock.created_at, lastSignedAt + 1);
  return lastSignedAt;
}

/**
 * The newest watch state on these relays, beside what the listener already holds; newest wins.
 *
 * Asked once and briefly, for the stand-down guard. Whatever has not answered by
 * `HANDOVER_READ_MS` is left out, and what the listener heard stands for it.
 */
function newestState(author: string, urls: string[]): Promise<{ state: Advertised | null; at: number }> {
  let best = { state: advertised as Advertised | null, at: advertisedAt, id: advertisedId };
  return new Promise((resolve) => {
    let done = false;
    let read: LiveSubscription | null = null;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      read?.close();
      resolve(best);
    };
    const timer = setTimeout(finish, HANDOVER_READ_MS);
    read = subscribeLive(urls, { kinds: [KIND_WATCH_STATE], authors: [author], limit: 1 }, {
      onevent: (event) => {
        if (!newer(event, best.at, best.id)) return;
        try {
          best = { state: JSON.parse(event.content) as Advertised, at: event.created_at, id: event.id };
        } catch {
          /* unreadable: what was held stands */
        }
      },
      oneose: finish
    });
    // Told before it was returned, when there was nobody to ask.
    if (done) read.close();
  });
}

/**
 * Publishes to each relay on its own, and gives back the ones that took it.
 *
 * One at a time, so a relay the pool cannot open is one refusal among the rest rather than a
 * throw for all of them [audit: relay paths, F01], and so the caller can tell which took it.
 */
async function publishEach(urls: string[], event: Event): Promise<string[]> {
  // Each relay's answer noted, so one refusing this phone for volume is said on Status [refusing].
  return sendEach(urls, event);
}

/** The watch's Dark state, signed now and stamped later than anything this phone has signed. */
function darkEvent(secret: Uint8Array): Event {
  // Stamped as every state is; Dark carries no time of its own [`darkState`].
  const clock = measuredClock.event();
  return finalizeEvent(
    {
      ...buildWatchStateEvent(darkInput(), stateTime(clock)),
      content: JSON.stringify(darkState())
    },
    secret
  );
}

/** Publishes Dark to the watch's relays and to `also`, reporting whether any relay took it. */
async function publishDark(secret: Uint8Array, also: readonly string[] = []): Promise<boolean> {
  const urls = usable([...watchRelays(), ...also]);
  if (urls.length === 0) return false;
  return (await publishEach(urls, darkEvent(secret))).length > 0;
}

/**
 * Dark, once, to relays that have left the list of a watch this phone holds — and to no other.
 *
 * Not retried. A relay that refuses it still lets this holder's last Station there age to Dark
 * within five minutes, and nothing on this phone listens there any more to keep it fresh.
 */
async function tellDark(urls: string[]): Promise<void> {
  const secret = watchKey();
  if (!secret) return;
  await publishEach(urls, darkEvent(secret));
}

function darkInput() {
  return {
    state: 'dark' as const,
    holder: null,
    holder_kind: null,
    oncall: [],
    since: Math.floor(Date.now() / 1000),
    agent_health: 'down' as const,
    last_drill: null,
    log_root: null,
    now: Math.floor(Date.now() / 1000)
  };
}

/** Whether this holding's Station on that relay could still be read as one (`CLAIM_READABLE_SECONDS`). */
function stillReadable(url: string): boolean {
  const at = claimed.get(url);
  return at !== undefined && Math.floor(Date.now() / 1000) - at <= CLAIM_READABLE_SECONDS;
}

/**
 * Publishes Station to these relays, reporting whether any took it, and records every relay it was
 * sent to — taken, refused or unanswered — as claimed by this holding now.
 *
 * Station is routine: a relay that refused this phone for volume is left alone until it cools down
 * [refusing], and its copy ages to Dark there while every other relay is renewed. Dark itself is not
 * routine, and goes everywhere.
 */
async function publishState(secret: Uint8Array, callsign: string, at: number, all: string[]): Promise<boolean> {
  const urls = routineTo(all);
  // One read of the clock: the stamp, and when this holder came on station on the same clock (S2 S-6).
  const clock = measuredClock.event();
  const event = finalizeEvent(
    buildWatchStateEvent(
      {
        state: 'station',
        // A person holds it, said without their name while an internal mission is open here.
        holder: shownHolder(callsign),
        holder_kind: 'human',
        // Nobody is on-call for a phone-held watch unless somebody said so. The node must
        // never assert reachability on anyone's behalf, and a squad has no node to.
        oncall: [],
        since: clock.past(at),
        agent_health: 'down',
        last_drill: null,
        log_root: null,
        now: Math.floor(Date.now() / 1000)
      },
      stateTime(clock)
    ),
    secret
  );
  const sentAt = Math.floor(Date.now() / 1000);
  for (const url of urls) claimed.set(url, sentAt);
  return (await publishEach(urls, event)).length > 0;
}

/** One more relay a signal on the board was heard on. */
function heardAlsoOn(id: string, url: string): void {
  const at = waiting.findIndex((w) => holds(w, id));
  if (at === -1 || waiting[at]!.heardOn.includes(url)) return;
  waiting = waiting.map((w, i) => (i === at ? { ...w, heardOn: [...w.heardOn, url] } : w));
}

/** A name as tonight's record gives it: with their team, where they gave one, so two teams' Ravens differ. */
function named(operator: string, callsign: string): string {
  const team = entries.find((e) => e.operator === operator)?.team;
  return team ? `${callsign} (${team})` : callsign;
}

/**
 * When somebody is next due to check in, as a sign-on their phone restated tells it (2026-12).
 *
 * A restate is the phone saying it is on, never a check-in [invariant 3], so by itself it moves nothing
 * on. What moves it is their last check-in or sign-on by their own tap, as the phone recorded it
 * (`checked_in_at`), read never later than the message: plus the interval, so somebody already past
 * their time shows past it at once. What this board heard itself counts too, the later of the two, as a
 * check-in arriving late never pulls the time earlier [core `checkedIn`]. With neither, their last
 * check-in is unknown, and one is due now: *check-in due*, never *checked in just now*.
 */
function restatedDue(told: unknown, interval: number, said: number, was: BoardEntry | undefined): number {
  const at = typeof told === 'number' && Number.isFinite(told) && told > 0 ? Math.min(told, said) : null;
  const heard = was && was.routine_interval !== null ? was.routine_due : null;
  if (at === null) return heard ?? said;
  return heard === null ? at + interval : Math.max(heard, at + interval);
}

/** Folds one signal into the board. */
function apply(
  type: Waiting['type'],
  from: string,
  payload: Record<string, unknown>,
  event: Event,
  url: string,
  history = false
): void {
  /*
   * Only a sign-on carries a callsign, so a Query, an Assist or a Distress from somebody on the board
   * showed eight characters of their key where their name was: the board knew them as Raven and their
   * Distress read 50e431d4 (found 2026-11-02, in a screenshot of several teams' board). The signal is
   * signed by that key, so the name it signed on with is theirs.
   */
  const callsign =
    typeof payload.callsign === 'string' ? payload.callsign : (entries.find((e) => e.operator === from)?.callsign ?? from.slice(0, 8));
  const now = event.created_at;
  /** When it was said, never later than it reached us: a sender's clock ahead of ours moves nothing on. */
  const said = Math.min(event.created_at, Math.floor(Date.now() / 1000));
  /**
   * When a check-in was pressed: one held with no signal goes signed when it leaves and says when it was
   * pressed, never later than it was said [core `pressedAt`] (the field bench, 2026-12). It counts from
   * then; its arrival is contact. Anything else, and a check-in that says nothing, is dated as it was said.
   */
  const pressed = type === 'routine' ? (pressedAt(payload.checked_in_at, said) ?? said) : said;
  /** Where they were, read as untrusted: anybody holding the address can put something here. */
  const fix: Position | null = isValidPosition(payload.position) ? payload.position : null;
  /**
   * When the phone took that fix: its own time where it gives one, never later than it was said, nor
   * than the check-in it rode on was pressed [core `Position.at`]. A fix kept from an hour ago and sent
   * now is an hour old on the board, not current; the sealed last check-in reads it the same way
   * [internal/last-known.ts].
   */
  const fixAt = fix && typeof fix.at === 'number' && Number.isFinite(fix.at) ? Math.min(fix.at, pressed) : pressed;
  const area = typeof payload.area === 'string' && payload.area.trim() ? payload.area.trim().slice(0, AREA_MAX) : null;


  if (type === 'on-station' || type === 'stood-down') {
    // Their clock, ordering their own two events. Anything older than what we have already
    // applied for this operator is a replay, and acting on it would make the board wrong in
    // whichever direction the stale event points.
    const applied = stateAt[from];
    if (applied !== undefined && applied >= now) return;
    stateAt[from] = now;
  }

  // An internal mission held here notes it too, once a replay is ruled out: who signed on with a join
  // link, and each team member's latest check-in and fix. It changes nothing below, and nothing it does
  // can stop this [invariant 2].
  internalHeard(type, from, callsign, payload, said, fix);
  // A spot report is for the mission's own list, kept above in memory with the board; it waits on nobody.
  if (type === 'spot') return;

  if (type !== 'position') lastHeard[from] = { id: event.id, heardOn: [url] };
  // Heard now, not handed over from earlier: what the watch told everybody reaches them too. After
  // this signal is applied, so a sign-on's entry exists to be told.
  if (!history) queueMicrotask(() => retell(from));
  /** A sign-on their phone restated by itself: contact, never a check-in [invariant 3; `restatedDue`]. */
  const restated = type === 'on-station' && payload.restated === true;
  // Answered: a check-in, a sign-on or a stand-down is what an ask to check in asks for. A restate is
  // none of them: nobody pressed anything.
  if ((type === 'routine' || type === 'on-station' || type === 'stood-down') && !restated && askedAt[from] !== undefined) {
    const rest = { ...askedAt };
    delete rest[from];
    askedAt = rest;
  }

  if (type === 'on-station') {
    const duration = typeof payload.expected_duration === 'number' ? payload.expected_duration : 7200;
    const team = teamOf(payload.team);
    const built = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 64) : null);
    const build = built(payload.build);
    const builtAt = built(payload.built_at);
    const interval = typeof payload.routine_interval === 'number' ? payload.routine_interval : null;
    const was = restated ? entries.find((e) => e.operator === from) : undefined;
    /**
     * When they are due back: what is left, from the sign-on's own time. A restate carries the time they gave
     * (2026-12), read never later than that, so an empty board shows somebody already past it, whose phone
     * says nothing is left, as past it, not as due this moment.
     */
    const left = now + duration;
    const told = payload.expected_until;
    const until = restated && typeof told === 'number' && Number.isFinite(told) && told > 0 ? Math.min(told, left) : left;
    const entry: BoardEntry = {
      operator: from,
      callsign,
      ...(team ? { team } : {}),
      ...(build ? { build } : {}),
      ...(builtAt ? { built_at: builtAt } : {}),
      area: area ?? 'unknown',
      signed_on: was?.signed_on ?? now,
      // A restate never moves the time they gave later than this board already has it.
      expected_until: was ? Math.min(was.expected_until, until) : until,
      routine_interval: interval,
      routine_due:
        interval === null
          ? null
          : Math.max(
              restated ? restatedDue(payload.checked_in_at, interval, said, was) : now + interval,
              // A check-in heard before this sign-on counts: it was a person's tap [invariant 3].
              unplaced[from] !== undefined ? unplaced[from]! + interval : -Infinity
            ),
      last_contact: was ? Math.max(was.last_contact, now) : now,
      position: fix,
      position_at: fix ? fixAt : null,
      // A phone saying it is on ends nothing a person raised [invariant 2].
      status: was?.status === 'distress' ? 'distress' : 'active'
    };
    entries = [...entries.filter((e) => e.operator !== from), entry];
    if (from in unplaced) {
      const { [from]: _counted, ...rest } = unplaced;
      unplaced = rest;
    }
    noteTrail(from, fix, fixAt);
    signedOnAs[from] = event.id;
    // What they asked before this board heard them sign on takes the name they signed on with.
    waiting = waiting.map((w) => (w.operator === from ? { ...w, callsign } : w));
    return;
  }

  if (type === 'stood-down') {
    if (from in unplaced) {
      const { [from]: _gone, ...rest } = unplaced;
      unplaced = rest;
    }
    entries = entries.filter((e) => e.operator !== from);
    waiting = waiting.filter((w) => w.operator !== from);
    dropTrail(from);
    return;
  }

  // Where they are now, and nothing else: not contact, not a check-in, and nobody waits on it.
  if (type === 'position') {
    if (!fix) return;
    entries = entries.map((e) =>
      e.operator === from && (e.position_at === null || fixAt >= e.position_at) ? { ...e, position: fix, position_at: fixAt } : e
    );
    if (entries.some((e) => e.operator === from)) noteTrail(from, fix, fixAt);
    return;
  }

  // Kept for the sign-on that puts them here, which may be on its way behind it [unplaced].
  if (type === 'routine' && !entries.some((e) => e.operator === from) && (from in unplaced || Object.keys(unplaced).length < 500)) {
    unplaced = { ...unplaced, [from]: Math.max(unplaced[from] ?? 0, pressed) };
  }
  entries = entries.map((e) => {
    if (e.operator !== from) return e;
    // A check-in counts from its press, and is heard from when it was said.
    const heard =
      type === 'routine' ? { ...checkedIn(e, pressed), last_contact: Math.max(e.last_contact, said) } : { ...e, last_contact: now };
    // The newest fix they sent replaces the last; an older one arriving late does not.
    const moved = fix && (heard.position_at === null || fixAt >= heard.position_at) ? { position: fix, position_at: fixAt } : {};
    return { ...heard, ...moved, status: type === 'distress' ? ('distress' as const) : e.status };
  });
  if (fix && entries.some((e) => e.operator === from)) noteTrail(from, fix, fixAt);

  if (type === 'routine') return;

  // Already waiting, heard again: where it came from is added, and how long we have had it stands.
  if (waiting.some((w) => holds(w, event.id))) return heardAlsoOn(event.id, url);

  // Already answered from this watch: not waiting on anybody, unless it is a Distress.
  const answered = answeredHere.has(event.id);
  if (answered && type !== 'distress') return;

  /*
   * Another attempt of a `Distress` already open here and unanswered: the same emergency, re-signed
   * [`Waiting.attempts`]. It joins that card rather than making a new one, so how long the watch has
   * had it stands, and the fix is dated by when it was taken, not by the retry it rode in on. The
   * newest of its words, its area and its fix, by when each fix was taken. A card answered here is
   * not joined: an attempt after the answer is the phone not having heard it yet, and is shown as
   * the board showed it before. Nor is a card that has heard nothing for longer than a Distress still
   * sending would be silent [`DISTRESS_JOINS_FOR_SECONDS`]: that is a Distress raised again, and it
   * starts a card of its own.
   */
  /** When this attempt was sent, as the board dates it [`Waiting.newestAt`]. */
  const attemptAt = history ? said : Math.floor(Date.now() / 1000);
  if (type === 'distress' && !answered) {
    // The newest of theirs: an old card left standing beside a fresh one is not where a retry goes.
    const open = [...waiting].reverse().find((w) => w.type === 'distress' && w.operator === from && !w.answered && stillSending(w, attemptAt));
    if (open) {
      const text = typeof payload.text === 'string' ? payload.text : null;
      const team = teamOf(payload.team);
      const newer = fix !== null && (open.position_at == null || fixAt >= open.position_at);
      waiting = waiting.map((w) =>
        w === open
          ? {
              ...w,
              callsign,
              attempts: [...(w.attempts ?? [w.id]), event.id],
              lastAt: Math.floor(Date.now() / 1000),
              newestAt: Math.max(w.newestAt ?? w.lastAt ?? attemptAt, attemptAt),
              heardOn: w.heardOn.includes(url) ? w.heardOn : [...w.heardOn, url],
              ...(text !== null ? { text } : {}),
              ...(area !== null ? { area } : {}),
              ...(team ? { team } : {}),
              ...(newer ? { position: fix, position_at: fixAt } : {})
            }
          : w
      );
      return;
    }
  }

  // Query, Assist and Distress are all things a person is waiting on.
  const without = waiting.filter((w) => w.id !== event.id);

  /*
   * Bounded, and the two lists are bounded differently on purpose.
   *
   * Routine traffic is dropped once the board is full: two hundred unanswered queries is
   * already more than any watch will work through, and letting them accumulate costs the
   * screen that matters.
   *
   * A `Distress` is **never** dropped to make room for routine traffic, and its own cap is
   * high and separate. Invariant 2 is the reason — the ladder may fail but it may never fail
   * silently — so if even that cap is reached the board says so rather than quietly holding
   * less than arrived. A watch seeing that knows something extraordinary is happening, which
   * is a true and useful thing to know.
   */
  if (type === 'distress') {
    const held = without.filter((w) => w.type === 'distress').length;
    if (held >= DISTRESS_MAX) {
      distressDropped = true;
      return;
    }
    // Arriving is written down too: a Distress nobody answered has to leave a trace of its own. Raised
    // again after the last stopped, it is written down again.
    if (!without.some((w) => w.operator === from && w.type === 'distress' && stillSending(w, attemptAt))) night.note(`Distress from ${named(from, callsign)}${history ? ' (sent before this screen opened)' : ''}`);
  } else {
    const held = without.filter((w) => w.type !== 'distress').length;
    if (held >= ROUTINE_MAX) {
      routineDropped = true;
      return;
    }
  }

  waiting = [
    ...without,
    {
      id: event.id,
      operator: from,
      callsign,
      type,
      text: typeof payload.text === 'string' ? payload.text : null,
      area,
      ...(teamOf(payload.team) ? { team: teamOf(payload.team)! } : {}),
      position: fix,
      ...(type === 'assist' && (payload.urgency === 'now' || payload.urgency === 'soon') ? { urgency: payload.urgency } : {}),
      /*
       * How long **we** have had it, not when they say they sent it.
       *
       * The list is sorted oldest first because those people have waited longest, and it was
       * ordered by the sender's own `created_at` — so anything backdated went straight to the
       * top of the watch's queue. Receipt time is both the honest answer to "how long have I
       * had this" and the one nobody else can set.
       */
      at: Math.floor(Date.now() / 1000),
      heardOn: [url],
      // Never later than it arrived: a sender's clock ahead of ours does not make it newer.
      ...(history ? { before: Math.min(event.created_at, Math.floor(Date.now() / 1000)) } : {}),
      ...(answered ? { answered: true as const } : {}),
      position_at: fix ? fixAt : null,
      ...(type === 'distress' ? { attempts: [event.id], lastAt: Math.floor(Date.now() / 1000), newestAt: attemptAt } : {})
    }
  ];
}
