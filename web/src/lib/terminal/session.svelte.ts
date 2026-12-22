/**
 * Being on station.
 *
 * Signing on is a deliberate act and never automatic — an operator who did not sign on is
 * not watched, and the terminal must never decide otherwise on their behalf.
 */

import { finalizeEvent } from 'nostr-tools/pure';
import {
  HOLD_UNPLACED_SECONDS,
  RESPONSE_WINDOW,
  buildSignal,
  capabilitySentence,
  checkReview,
  distressClosure,
  onEventClock,
  PublishError,
  sendDistressUntilAcknowledged,
  sendSignal,
  teamOf,
  waitForResponse,
  type DistressClosure,
  type DistressPhase,
  type OnStationPayload,
  type PublishResult,
  type SentFix,
  type SecretKey,
  type ResponsePayload,
  type RoutinePayload,
  type SignalPayload,
  type SignalType,
  type ReviewCheck,
  type WatchStatePayload,
  type SpotPayload
} from '@navcom/core';

import { loadConfig, storedWatch } from './config';
import { loadIdentity } from './identity';
import { get, set, clearField, generation, onWipe } from './storage';
import { watch, whenWatchChangesHands } from './watch.svelte';
import { seenRoots } from './roots';
import { recordPatrol } from './patrol';
import { coverOf, watchtowerAt, type Cover, type WatchtowerAddress } from '@navcom/core';
import { presence } from './presence.svelte';
import { kemKeys, publishOwnKey } from './pq.svelte';
import { beatListed, stopListed } from './public.svelte';
import { position, precision, REFIX_TIMEOUT_MS, setPrecision } from './position.svelte';
import { joinedMission } from './internal/mission';
import { metresApart } from '$lib/console/position-once';
import { overdue } from './overdue.svelte';
import { passedOn } from './passed-on.svelte';
import { notice } from './notice.svelte';
import { BUILT_AT, BUILT_COMMIT } from '$lib/built';
import { pool } from './pool';
import { distressRelays, watchTargets } from './watch-targets';
import { routineTo } from './refusing.svelte';
import { heard } from './heard.svelte';
import { heardLine } from './heard-copy';
import { sending, setDistressSending } from './sending.svelte';
import { measuredClock } from './measured-clock';

export interface SignOn {
  at: number;
  area: string;
  /** The team they are out with tonight, where they gave one. */
  team?: string;
  expectedUntil: number;
  /**
   * What the watch said it could do at the moment of signing on.
   *
   * The operator's own record, not the node's — it is not signed by the Watchtower, so it
   * proves what this terminal was *shown*, not what was true. The node-signed version is
   * the capability receipt, and it lands when the daemon issues one.
   */
  toldAtSignOn: string;
  /** Seconds between routine check-ins, or null. Kept so a re-announce can restate it. */
  routineInterval: number | null;
  /**
   * Present while the departure rule holds this sign-on [S3 decision memo §1.5]: signed on, and nothing
   * has left the phone yet, not even the sign-on. When the hold ends the record is re-dated to that
   * moment, so the press's own time is in nothing that leaves. Absent on a record told at the press,
   * and on every record kept before the rule.
   */
  held?: true;
}

let session = $state<SignOn | null>(get<SignOn>('wipeable', 'signon'));

/**
 * The team this phone last signed on with, offered again at the next sign-on. Wipeable: which team
 * somebody is out with is tonight's arrangement, so a panic wipe takes it and a backup never holds it.
 */
export function lastTeam(): string {
  return teamOf(get<string>('wipeable', 'team')) ?? '';
}
let busy = $state(false);
let lastResponse = $state<ResponsePayload | null>(null);
let error = $state<string | null>(null);
let distressPhases = $state<DistressPhase[]>([]);
/**
 * When this Distress was raised, in wall-clock milliseconds.
 *
 * In memory with the phases, and deliberately **not cleared when the sending stops** — a
 * Distress that ended without a human is still a thing that ran for eleven minutes, and the
 * operator standing there is owed that number.
 */
let distressRaisedAt = $state<number | null>(null);
let distressController: AbortController | null = null;
/**
 * A wipe was heard while this page was sending a `Distress`, and what it would have forgotten waits
 * for that `Distress` to end [`afterWipe`].
 */
let forgetWhenDistressEnds = false;


/**
 * Two different absences, and conflating them was the wall.
 *
 * No identity is genuinely unfinished setup. **No watch is not** — it is the ordinary state
 * of an operator who patrols alone, and the message an operator sees has to tell them which
 * one they are in. "This terminal is not set up yet" told a lone operator their app was
 * broken when it was working exactly as designed.
 */
function ctx() {
  const identity = loadIdentity();
  if (!identity) throw new Error('Create a callsign first — everything else needs one.');
  const config = loadConfig();
  if (!config) {
    // A watch whose every relay is refused here was added, and saying it was not sent its
    // operator looking for a setup step they had already done [audit: relay paths, review].
    throw new Error(
      storedWatch()
        ? 'This goes to your watch, and none of its relays can be reached from this page. Fix them on the setup screen.'
        : 'This goes to a watch, and you have not added one. Nothing to send it to.'
    );
  }
  return { config, identity };
}

/**
 * Where a signal to the watch goes [relay-lists §5]: `watchTargets()`, the one list the receipt
 * counts against, so what *heard on* says and where a signal goes cannot drift. None, when every
 * relay the watch names is one nothing is sent to.
 */
function targets(): string[] {
  const relays = watchTargets();
  if (relays.length === 0) {
    throw new Error('Every relay this watch names is one nothing is sent to. Setup says why for each.');
  }
  return relays;
}

/**
 * Sends a signal to the watch, and keeps each relay's answer [relay-lists §7]: a relay that refused
 * this phone's last signal is not counted as one the watch is heard on, because a `Distress` from
 * this phone would be refused there too. Kept when no relay took it as well, before it is thrown.
 *
 * **Stamped on this phone's clock as measured** [`measured-clock.ts`], every type of it: a `20910` is
 * ephemeral, and a relay running strfry's defaults refuses one stamped more than a minute behind its
 * clock, so a phone a minute slow had its sign-on, its check-ins, its questions and its stand-down
 * refused by every relay in the commons, as its `Distress` was.
 *
 * **And every time inside it on the same clock** (S2 S-6): when a check-in was pressed, when a fix was
 * taken and when they said they would be back are kept on this phone's own clock, and sealed beside a
 * stamp on the measured one they read off by the whole correction -- a check-in from a phone measured
 * ten minutes slow counted from ten minutes before it was pressed. One read of the clock per signal.
 */
async function signal(relays: string[], secret: SecretKey, address: WatchtowerAddress, type: SignalType, payload: SignalPayload) {
  const clock = measuredClock.event();
  try {
    return await sendSignal(
      pool(),
      relays,
      secret,
      address,
      type,
      onEventClock(payload, clock),
      (result: PublishResult) => heard.answered(result),
      clock.created_at
    );
  } catch (e) {
    if (e instanceof PublishError && e.result) heard.answered(e.result);
    throw e;
  }
}

/*
 * `SignalPayload`, not `object` with a cast.
 *
 * The cast was here because `object` is not assignable to `SignalPayload`, which is exactly
 * the check worth having: it is the union of every shape a watch knows how to read. A cast
 * on a call into the transport layer is what let the board subscribe to nothing for weeks,
 * so this one is spent rather than kept.
 */
async function send(type: SignalType, payload: SignalPayload, timeoutMs = 10_000) {
  const { config, identity } = ctx();
  const relays = targets();
  const address = watchAddress(config);
  const sent = await signal(relays, identity.secretKey, address, type, payload);
  // The whole address, not its pubkey: where the watch names its executor, that key answers too,
  // and a wait for the watch key alone hears the executor only through a copy, if at all.
  return waitForResponse(pool(), relays, identity.secretKey, identity.pubkey, address, sent, timeoutMs);
}

/**
 * Signing on, checking in and standing down: the signals a watch is told rather than asked.
 *
 * A box answers each of them on its own, so a wait that hears nothing means the box did not hear
 * it. A squad's phones answer nothing on their own — only a person answers there, and only a
 * Query, an Assist or a `Distress` — so under a watch with holders the wait could only ever time
 * out, and every patrol under a working watch began with a red "No response from Watchtower"
 * [journey, 2026-10-28]. There, a relay taking it is all there is to know, and `'posted'` says so:
 * `signal` has already thrown if none did.
 */
async function tell(type: 'on-station' | 'routine' | 'stood-down', payload: SignalPayload): Promise<ResponsePayload | 'posted'> {
  const { config, identity } = ctx();
  if (config.holders.length === 0) return send(type, payload);
  await signal(targets(), identity.secretKey, watchAddress(config), type, payload);
  return 'posted';
}

/** Attaches the declared area, which is coarse by construction — it came from a sign-on. */
/*
 * Overloaded so the two callers that always have text are typed as having it.
 *
 * `Query` and `Resupply` require `text`; an `Assist` deliberately does not, because "I need
 * someone" with no words still means that and requiring a reason would delay a send at the
 * moment sending matters. One optional parameter collapsed all three into "maybe text",
 * which is what made a cast necessary at the call into the transport -- and a cast there is
 * what let the board subscribe to nothing for weeks.
 */
function area(text: string): { text: string; area?: string };
function area(text?: undefined): { area?: string };
// And the Assist case, where the operator may or may not have typed anything.
function area(text: string | undefined): { text?: string; area?: string };
function area(text?: string) {
  return {
    ...(text === undefined ? {} : { text }),
    ...(session?.area ? { area: session.area } : {})
  };
}

/**
 * A question or an Assist to a watch held on phones, waiting on a person.
 *
 * A box answers in seconds, so a send waits for its answer and gives up after fifteen. A person
 * holding the board reads, looks a place up and types, and their answer came a minute later to a
 * phone that had stopped listening and said *No response from Watchtower* [NYC audit, 2026-11-02;
 * the journey answered inside the window, so nothing failed]. So here a send returns once a relay
 * has it, and the phone goes on listening for the answer, on every screen, for as long as a person
 * might take. An answer sent while this phone had no signal is still lost: responses are not kept,
 * and the screen says, when the wait ends, to ask again.
 */
export const ANSWER_WAIT_MS = 15 * 60_000;
let asked = $state<{ id: string; type: 'query' | 'assist'; at: number; gaveUp: boolean } | null>(null);
/** What was asked, kept in memory only so it can be asked again in one tap; gone with the question. */
let askedWith: SignalPayload | null = null;
let askWait: AbortController | null = null;

function heldOnPhones(): boolean {
  try {
    return ctx().config.holders.length > 0;
  } catch {
    return false;
  }
}

async function askPerson(type: 'query' | 'assist', payload: SignalPayload): Promise<void> {
  const { config, identity } = ctx();
  const relays = targets();
  const address = watchAddress(config);
  const sent = await signal(relays, identity.secretKey, address, type, payload);
  askWait?.abort();
  const controller = new AbortController();
  askWait = controller;
  asked = { id: sent.id, type, at: Math.floor(Date.now() / 1000), gaveUp: false };
  askedWith = payload;
  void waitForResponse(pool(), relays, identity.secretKey, identity.pubkey, address, sent, ANSWER_WAIT_MS, controller.signal)
    .then((r) => {
      if (askWait === controller) lastResponse = r;
    })
    .catch(() => {
      if (askWait === controller && asked) asked = { ...asked, gaveUp: true };
    });
}

function stopAsking(): void {
  askWait?.abort();
  askWait = null;
  asked = null;
  askedWith = null;
}

/**
 * Where they are, for something they did themselves, only where they chose to share it, as it may
 * leave; nothing otherwise. Their act ends the departure hold, and carries the held cell at the precision
 * they chose even near where they started [S3 decision memo §1.5 rule 5; A25].
 */
function here(): { position?: SentFix } {
  const fix = position.forAct();
  return fix ? { position: fix } : {};
}

/** The operator did something themselves: the departure hold ends, and the watch hears they are out. */
function endHold(): void {
  if (session?.held) void announce('act');
}

/**
 * Where they are, told to a watch held on phones while they move [`position`, core kinds].
 *
 * Peers were sent a fix on every heartbeat and the watch only at sign-on, so the one person whose
 * job is knowing where everybody is knew it least. A beat, at the peers' interval, sends a fix only
 * when it has moved or five minutes have passed, and only routine traffic's relays: a relay cooling
 * this phone off for volume is left alone, so this never costs a `Distress` its way out.
 *
 * Not to a box: no screen there shows it. Never contact: the board moves the fix and nothing else.
 */
const FIX_EVERY_SECONDS = 60;
/**
 * Sharing exactly, while moving: about every fifteen seconds (the owner's map decisions, 2026-11-03),
 * so the watch's map follows somebody walking a block rather than jumping a minute at a time.
 */
export const FIX_MOVING_SECONDS = 15;
/** Moved, for an exact fix: past what GPS wanders on its own, so a phone in a pocket on a bench is still. */
export const FIX_MOVED_METRES = 15;
/**
 * Still, once in four minutes and no more: inside the five the map gives a blip before drawing it as
 * not heard [blips.ts], and the five a fix counts for when the watch passes an Assist to the nearest.
 */
export const FIX_STILL_SECONDS = 240;

/** Whether this fix is somewhere else than the one sent: past GPS wander when exact, another square when not. */
function movedFrom(fix: { lat: number; lon: number; precision_m: number }, sent: { lat: number; lon: number; precision_m: number }): boolean {
  return fix.precision_m === 0 && sent.precision_m === 0
    ? metresApart(sent, fix) >= FIX_MOVED_METRES
    : fix.lat !== sent.lat || fix.lon !== sent.lon || fix.precision_m !== sent.precision_m;
}

/** Whether this fix is worth telling the watch: it moved, or a still one is due to say it is still there. */
export function fixDue(
  fix: { lat: number; lon: number; precision_m: number },
  sent: { lat: number; lon: number; precision_m: number; at: number } | null,
  now: number
): boolean {
  if (!sent) return true;
  return movedFrom(fix, sent) || now - sent.at >= FIX_STILL_SECONDS;
}

/**
 * Whether the still beat asks the phone for a fix before it sends: it is due for standing still, not
 * for moving, and the fix in hand was not taken within the time a fresh one may take (or says no time).
 */
export function refixFirst(
  fix: { lat: number; lon: number; precision_m: number; at?: number },
  sent: { lat: number; lon: number; precision_m: number; at: number } | null,
  now: number
): boolean {
  if (!sent || movedFrom(fix, sent)) return false;
  return !(typeof fix.at === 'number' && Number.isFinite(fix.at) && now - fix.at <= REFIX_TIMEOUT_MS / 1000);
}
let fixBeat: ReturnType<typeof setInterval> | null = null;
let fixSent: { lat: number; lon: number; precision_m: number; at: number } | null = null;
/** Moved on whenever the beat stops or starts again, so a send that waited on a fix across one goes nowhere. */
let fixRun = 0;
/** The beat whose still send is waiting on a fresh fix: the beats after it wait too, rather than ask again. */
let refixing: number | null = null;

/**
 * A check-in pressed where nothing could take it, kept to send once something can (the joint night,
 * 2026-11-04): underground, the button said it had failed and nothing tried again, and pressing it
 * every few minutes on a subway platform is what nobody does.
 *
 * It goes with the moment it was pressed and where they were then, and the watch counts it from that,
 * never from the moment it got out: later, it would tell the watch they were known well more recently
 * than they were. The press rides inside, sealed (`checked_in_at`), and the event is signed when it
 * goes (the field bench, 2026-12): stamped with the press, relays running strfry's defaults
 * (`relay.damus.io`, `nos.lol`) refused it once it was a minute old, on every retry, for good. A wipe,
 * a burn or a stand-down drops it unsent.
 */
let heldCheckIn = $state<{ at: number; payload: SignalPayload } | null>(null);
/**
 * When their last check-in reached a relay, by when it was pressed (2026-12): so Status can say it went,
 * and when the next is due. Wipeable, with the sign-on it belongs to; a new sign-on starts it again.
 */
let lastCheckIn = $state<number | null>(get<number>('wipeable', 'last_check_in'));
function checkedIn(at: number): void {
  lastCheckIn = at;
  set('wipeable', 'last_check_in', at);
}
let checkInRetry: ReturnType<typeof setInterval> | null = null;
let checkInSending = false;
const CHECK_IN_RETRY_SECONDS = 30;

function holdCheckIn(at: number, payload: SignalPayload): void {
  heldCheckIn = { at, payload };
  // Kept with tonight's data, so closing the page does not lose it: it goes again once NavCom is open.
  set('wipeable', 'held_check_in', { at, payload });
  if (checkInRetry) return;
  checkInRetry = setInterval(() => void sendHeldCheckIn(), CHECK_IN_RETRY_SECONDS * 1000);
  if (typeof window !== 'undefined') window.addEventListener('online', onlineAgain);
}

function onlineAgain(): void {
  void sendHeldCheckIn();
}

async function sendHeldCheckIn(): Promise<void> {
  const held = heldCheckIn;
  if (!held || !session) return dropHeldCheckIn();
  if (checkInSending) return;
  checkInSending = true;
  try {
    const { config, identity } = ctx();
    await signal(targets(), identity.secretKey, watchAddress(config), 'routine', asPressed(held.payload, held.at));
    if (heldCheckIn === held) {
      dropHeldCheckIn();
      checkedIn(held.at);
      error = null;
      overdue.clear();
    }
  } catch {
    // Still nothing takes it: the next try, or the signal coming back.
  } finally {
    checkInSending = false;
  }
}

/**
 * A held check-in as it goes: when it was pressed, and its fix dated no later than that [core
 * `RoutinePayload.checked_in_at`, `Position.at`]. A fix with no time of its own was the press's, and a
 * watch dates one by the message it rides on, which is now later than the press.
 */
function asPressed(payload: SignalPayload, at: number): RoutinePayload {
  const { position: fix, ...rest } = payload as RoutinePayload;
  const taken = fix && typeof fix.at === 'number' && Number.isFinite(fix.at) ? Math.min(fix.at, at) : at;
  return { ...rest, ...(fix ? { position: { ...fix, at: taken } } : {}), checked_in_at: at };
}

function dropHeldCheckIn(): void {
  heldCheckIn = null;
  // Only if one is kept: after a wipe, writing even an empty tier back would leave a trace of it.
  if (get('wipeable', 'held_check_in') !== null) clearField('wipeable', 'held_check_in');
  if (checkInRetry) clearInterval(checkInRetry);
  checkInRetry = null;
  if (typeof window !== 'undefined') window.removeEventListener('online', onlineAgain);
}

function startFixBeat(): void {
  stopFixBeat();
  fixBeat = setInterval(() => void sendFix(), (precision() === 'exact' ? FIX_MOVING_SECONDS : FIX_EVERY_SECONDS) * 1000);
}

/**
 * Standing still, the fix goes as a fix taken now (map audit I3-10, 2026-12-22). A phone that stops
 * moving may stop being called back [`position.refresh`], and since a fix goes dated by when it was
 * taken, re-sending that one every four minutes drew a person sitting still as not heard for most of
 * the time. So the still beat asks once, and sends what comes; and when nothing comes in time, the fix
 * it had, with the time it was taken. Never that fix dated now: the watch would read a person as known
 * here this minute on a phone that cannot say so [invariant 7].
 */
async function sendFix(): Promise<void> {
  if (refixing === fixRun) return;
  let fix = position.current;
  if (!session || !fix) return;
  let config: ReturnType<typeof ctx>['config'];
  let identity: ReturnType<typeof ctx>['identity'];
  try {
    ({ config, identity } = ctx());
  } catch {
    return;
  }
  if (config.holders.length === 0) return;
  const now = Math.floor(Date.now() / 1000);
  if (!fixDue(fix, fixSent, now)) return;
  if (refixFirst(fix, fixSent, now)) {
    const run = fixRun;
    refixing = run;
    try {
      await position.refresh();
    } finally {
      if (refixing === run) refixing = null;
    }
    // Stood down, wiped or out again while it was asked for: this send belongs to nobody now.
    if (run !== fixRun || !session) return;
    // What came, or a newer one the watch had meanwhile; otherwise the one in hand, as old as it is.
    // Counted as sent at this beat, not when the fix came: the next still beat then falls on a beat.
    fix = position.current;
    if (!fix) return;
  }
  const relays = routineTo(watchTargets());
  if (relays.length === 0) return;
  fixSent = { ...fix, at: now };
  void signal(relays, identity.secretKey, watchAddress(config), 'position', { position: fix }).catch(() => {
    // Missed: the next beat tries again, since nothing was recorded as sent.
    fixSent = null;
  });
}

function stopFixBeat(): void {
  if (fixBeat) clearInterval(fixBeat);
  fixBeat = null;
  fixSent = null;
  fixRun++;
}

/**
 * Asks the watch something, and forgets what it last said.
 *
 * `lastResponse` is module state that outlives the screen that produced it, and three screens
 * read its mere presence as proof their own send landed. So an operator who signed on an hour
 * ago, walked out of signal and asked a question was shown the sign-on acknowledgement as the
 * answer — responder callsign, provenance line and all — and Resupply went further: it printed
 * "Sent. Whoever keeps the stash will see it." and **wiped what they had typed**, for a message
 * that never left the phone.
 *
 * Cleared before the send rather than after the failure, because the window between them is
 * exactly when the screen renders.
 */
async function ask<T>(fn: () => Promise<T>): Promise<T | null> {
  lastResponse = null;
  return run(fn);
}

async function run<T>(fn: () => Promise<T>): Promise<T | null> {
  busy = true;
  error = null;
  try {
    return await fn();
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
    return null;
  } finally {
    busy = false;
  }
}

/**
 * Where a signal goes, and who can read it.
 *
 * One place, so nothing can seal to the address when it meant the holders. A box has no
 * holders listed and is its own holder; a squad lists one pubkey per phone.
 */
/**
 * What to tell a watch that has just taken over, about a patrol already in progress.
 *
 * `expected_duration` is what is **left**, not what was originally asked for. The incoming
 * watch needs to know when this operator is due back, and restating the original duration
 * would push that time forward by however long they have already been out.
 */
/** Which build this phone is running, for the watch to mark anybody on another one. */
function builtAs(): { build?: string; built_at?: string } {
  return { ...(BUILT_COMMIT ? { build: BUILT_COMMIT } : {}), ...(BUILT_AT ? { built_at: BUILT_AT } : {}) };
}

/*
 * A sign-on restated by this phone, never one a person pressed: sent when the watch changes hands and
 * when sharing stops. It says so (`restated`), and carries when they last checked in or signed on by
 * their own tap (`checked_in_at`): the last check-in that went, or else the sign-on. Sent as a plain
 * sign-on, it read as one, and a new holder's board showed somebody 95 minutes past their check-in as
 * checked in 15 seconds ago with nothing pressed on their phone (tutorial capture, 2026-12-15). Only a
 * person's tap checks in [invariant 3]; a phone saying it is on is contact.
 */
function onStationPayload(): OnStationPayload {
  const now = Math.floor(Date.now() / 1000);
  const tapped = lastCheckIn ?? session?.at ?? null;
  return {
    callsign: loadIdentity()?.callsign ?? undefined,
    ...(session?.team ? { team: session.team } : {}),
    ...builtAs(),
    area: session?.area ?? 'unknown',
    expected_duration: Math.max(0, (session?.expectedUntil ?? now) - now),
    routine_interval: session?.routineInterval ?? null,
    share_position: position.current !== null,
    position: position.current,
    ...joinFor(loadConfig()?.pubkey),
    restated: true,
    ...(tapped !== null ? { checked_in_at: tapped } : {}),
    // The time they gave, so a board that has just taken over shows somebody past it as past it (2026-12).
    ...(session ? { expected_until: session.expectedUntil } : {})
  };
}

/**
 * The token from an internal mission's join link, on every sign-on to that mission's watch, so a holder
 * who was not there for the first one — a relief, a reloaded board — still puts this key on the roster.
 * Sealed with the rest of the sign-on, to the holders only. Nothing, for any other watch.
 */
function joinFor(watch: string | undefined): { join?: NonNullable<OnStationPayload['join']> } {
  const joined = joinedMission();
  return joined && watch && joined.watch === watch ? { join: joined.proof } : {};
}

/**
 * The executor's key goes with it, where the watch named one [G3]: the signals the executor acts on
 * are sealed to it as well, its answers are heard beside the watch key's, and only its answer — or
 * a holder's own signature — ends a `Distress` (`distressClosure` in core). Left out, every one of
 * those fell back to the watch key, which the daemon beside the agent holds.
 */
function watchAddress(config: { pubkey: string; holders: string[]; executor?: string }): WatchtowerAddress {
  return watchtowerAt(config.pubkey, config.holders, kemKeys(), config.executor);
}

/**
 * Who may end a `Distress` sent to this phone's watch, or null with no watch.
 *
 * `attributed` false is a box handed over before it named its escalation key: a person's answer
 * from it cannot be told apart from one the agent beside it sent, and Status says so.
 */
export function watchClosure(): DistressClosure | null {
  const config = loadConfig();
  return config ? distressClosure(watchAddress(config)) : null;
}

/** What became of asking the watch to wake the others. */
export interface WakeOutcome {
  /**
   * How many relays took it. None means no relay said so — and with no answer either, that it never
   * left this phone. With an answer, the watch heard it whatever the relays said back.
   */
  took: number;
  /** The watch's answer — accepted, with who is being paged, or refused and why — or null. */
  answer: ResponsePayload | null;
  /**
   * Whose key signed that answer. `executor`: the escalation executor's own, which only it holds.
   * `watch-key`: the watch key, which the daemon beside the agent also holds — on a watch that names
   * its executor, only ever shown as unconfirmed, because a compromised agent can send it.
   */
  from: 'executor' | 'watch-key' | null;
  /** Why it did not go, where it did not. */
  error: string | null;
}

/**
 * What cover this terminal's signals to the watch are actually getting, right now.
 *
 * Derived rather than remembered, so it can never say something that was true an hour ago.
 * `classical` is a supported outcome, not an error — it means somebody we send to has not
 * published a key, and the operator is told in one calm sentence rather than warned.
 */
export function watchCover(): Cover | null {
  const config = loadConfig();
  if (!config) return null;
  const address = watchAddress(config);
  return coverOf(address.holders, address.kem ?? {});
}

/** Whether this page has done what being out means: once, from a sign-on or a resume. */
let going = false;

/**
 * Follows where they are, if they share it, and tells peers and the watch the first fix that may leave,
 * at once. Under the departure rule that fix is the one that ends the hold, and the sign-on goes with it.
 */
function followFix(hold: boolean): void {
  position.start({ hold });
  position.whenFirstFix(() => {
    if (!session) return;
    if (session.held) {
      void announce('out');
      return;
    }
    void presence.announce(operator.presencePayload());
    if (operator.hasWatch) void sendFix();
  });
}

/** The departure rule's ten minutes from the press: with nothing placed by then, the sign-on goes alone. */
let holdTimer: ReturnType<typeof setTimeout> | null = null;

function clearHold(): void {
  if (holdTimer) clearTimeout(holdTimer);
  holdTimer = null;
}

/**
 * Signed on, and holding: nothing leaves until the phone is a hidden distance from here, the operator
 * does something themselves, or ten minutes pass with nothing placed [S3 decision memo §1.5].
 */
function holdUntilOut(): void {
  going = true;
  clearHold();
  holdTimer = setTimeout(() => void announce('unplaced'), HOLD_UNPLACED_SECONDS * 1000);
}
// A wipe or a burn, in this tab or another: a sign-on still held must not go out after it [invariant 5].
// Only the timer: a Distress another tab is sending is that tab's to end (owner ruling B3).
onWipe(() => clearHold());

/** The sign-on as the watch is told it: what the operator chose, and where they are if that may leave. */
function signOnPayload(s: SignOn): OnStationPayload {
  const fix = position.current;
  return {
    callsign: loadIdentity()?.callsign ?? undefined,
    ...(s.team ? { team: s.team } : {}),
    ...builtAs(),
    area: s.area,
    expected_duration: Math.max(0, s.expectedUntil - s.at),
    routine_interval: s.routineInterval,
    share_position: fix !== null,
    position: fix,
    ...joinFor(loadConfig()?.pubkey)
  };
}

/**
 * Tells the watch and peers that this operator is out, once a sign-on is in place, and starts what runs
 * while out. At the press, for an operator the departure rule does not hold; otherwise when the hold
 * ends: `out`, the phone is past H; `act`, they did something themselves; `unplaced`, ten minutes and
 * nothing placed; `stopped-sharing`, they stopped sharing, so there is nothing left to hold.
 *
 * **A held sign-on is re-dated to the moment it ends.** The press's time is the anchor the rule hides,
 * and the sign-on's duration, the presence's `until` and every restate's times were all counted from it;
 * a watch that knows the hours offered could subtract its way back to the press. So the night is counted
 * from here, on this phone as on the watch, and the press's time leaves in nothing.
 */
async function announce(why: 'press' | 'out' | 'act' | 'unplaced' | 'stopped-sharing'): Promise<void> {
  let current = session;
  if (!current) return;
  if (why !== 'press') {
    /*
     * Nor after a wipe this page heard while its `Distress` goes, which keeps the session until that ends
     * [`afterWipe`]: the Distress is their act and ends the hold, but a held sign-on never goes after a
     * wipe, and re-dating it here would write tonight's sign-on back into the tier the wipe destroyed
     * [invariant 5].
     */
    if (!current.held || forgetWhenDistressEnds) return;
    // Noted on both this phone's clocks, as the press was [`signOn`]: what a restate says they signed on
    // by is sealed on its event's clock as how long ago this was (S2 S-6).
    const now = measuredClock.moment();
    const { held: _held, ...rest } = current;
    current = { ...rest, at: now, expectedUntil: now + (current.expectedUntil - current.at) };
    session = current;
    set('wipeable', 'signon', current);
  }
  clearHold();
  /** The sign-on, told: settled either way, and never rejected. */
  let told: Promise<unknown> = Promise.resolve();
  if (operator.hasWatch) {
    const payload = signOnPayload(current);
    if (why === 'press' || why === 'stopped-sharing') {
      // A watch that did not answer does not stop the patrol. It is reported, and the operator decides
      // what that means -- the alternative is an app that refuses to let somebody go out because a relay
      // was slow.
      const response = await run(() => tell('on-station', payload));
      if (response && response !== 'posted') lastResponse = response;
    } else {
      // Nobody is waiting on this screen. After an act, the act's own answer is what the screen shows.
      const quiet = why === 'act';
      told = tell('on-station', payload).then(
        (r) => {
          if (!quiet && r !== 'posted') lastResponse = r;
        },
        (e) => {
          if (!quiet) error = e instanceof Error ? e.message : String(e);
        }
      );
    }
  }
  goOut();
  // The first fix that may leave, at once, as it always went: the sign-on and presence carry the same one.
  if (why !== 'press' && operator.hasWatch && position.current) void sendFix();
  /*
   * The key bundle the hold kept [`pq.svelte.ts` `publishOwnKey`]: Status opened as the sign-on landed and
   * sent nothing. It goes once the sign-on is told, so after the act that ended the hold too, and never
   * after a wipe this page heard.
   */
  if (why !== 'press') void told.then(() => {
    if (session && !forgetWhenDistressEnds) publishOwnKey();
  });
}

/** Everything that runs while out, started once a sign-on is in place. */
function goOut(): void {
  going = true;
  // Peers hear about it too, and they hear about it from nobody else -- there is no
  // watch in this path and no server holding a list. Republished on a heartbeat because
  // relays store none of it.
  void presence.announce(operator.presencePayload());
  presence.beat(() => (session ? operator.presencePayload() : null));
  if (operator.hasWatch) {
    startFixBeat();
    // What the watch sends unasked — *past your time*, an Assist passed on — heard on every screen
    // while out, not only on Status: neither is kept by a relay, so one sent while this phone was
    // on another screen was gone.
    overdue.start();
  }

  // Being listed publicly rides on being signed on, and does nothing unless the operator
  // asked for it and has a card. That coupling is what bounds the mistake: somebody who
  // forgets this is on broadcasts a callsign and a metro while out, and nothing at all
  // the rest of the time.
  // On its own clock, never in the same second as the peers' presence [relay-lists.md §9].
  beatListed();

  // A watch that changes hands inherits nothing: the incoming holder's board is empty
  // until the operators on it say so themselves. This is that -- one signal, sent when
  // this device notices somebody else is answering now, or the same holder has taken the
  // watch again: a board that reloaded, or a box that restarted, is empty in the same way.
  //
  // It matters most for the operator who is already out. Without it they are invisible
  // to the new watch until their next routine check-in, which by default is an hour of
  // somebody believing they are being watched by a person who cannot see them.
  //
  // Nobody pressed anything, so it is marked as restated and carries their last check-in: the new
  // board shows somebody past their time as past it, never as checked in just now [invariant 3].
  whenWatchChangesHands(() => {
    if (!session) return;
    void run(() => tell('on-station', onStationPayload()));
  });
}

export const operator = {
  get session(): SignOn | null { return session; },
  /** Whether this device has an identity. The only genuinely required setup step. */
  get hasIdentity(): boolean { return loadIdentity() !== null; },
  get callsign(): string | null { return loadIdentity()?.callsign ?? null; },
  /**
   * Whether a Watchtower has been added.
   *
   * False is a **normal, complete** state — not an error and not half-finished setup. Most
   * of the app works without one, and nothing may imply otherwise.
   */
  get hasWatch(): boolean { return loadConfig() !== null; },
  /** A watch was added, and none of its relays can be reached from this page: it sends nowhere. */
  get watchStranded(): boolean { return loadConfig() === null && storedWatch() !== null; },
  get busy(): boolean { return busy; },
  /** When a check-in that has not gone yet was pressed, or null: it goes by itself once there is signal. */
  get heldCheckIn(): number | null { return heldCheckIn?.at ?? null; },
  /** When their last check-in went, by when it was pressed, or null: none since signing on. */
  get lastCheckIn(): number | null { return lastCheckIn; },
  /** When the next check-in is due, or null when they chose not to check in. From the last one, or the sign-on. */
  get checkInDue(): number | null {
    if (!session || session.routineInterval === null) return null;
    return (lastCheckIn ?? session.at) + session.routineInterval;
  },
  get error(): string | null { return error; },
  get lastResponse(): ResponsePayload | null { return lastResponse; },
  get distress(): DistressPhase[] { return distressPhases; },
  /** True while the retry loop is alive. It ends on a human, or on the operator. */
  get distressRunning(): boolean { return sending.distress; },
  get distressRaisedAt(): number | null { return distressRaisedAt; },

  /**
   * Going out.
   *
   * **A local fact first, and a message to a watch second.** An operator with no watch is
   * still going out, and an app that refused to record that until somebody was listening
   * would be telling the commonest user their night does not count.
   *
   * So the session is set either way. If there is a watch, it is told, and what it said it
   * could do is kept with the entry.
   */
  async signOn(area: string, hours: number, routineMinutes: number | null, teamName: string | null = null) {
    // Their own tap: what a restate says they last checked in by, noted on both this phone's clocks.
    const now = measuredClock.moment();
    // Taken before the first await: a wipe heard while this was being sent is not one it came after.
    const since = generation('wipeable');
    const team = teamOf(teamName);
    if (team) set('wipeable', 'team', team);
    else clearField('wipeable', 'team');
    const state: WatchStatePayload = watch.state;
    // Where the watch was heard, as the receipt showed it before they committed [relay-lists §7].
    const where = heard.now();

    // Only while signed on, so nobody broadcasts from their kitchen: and, for anybody who shares where
    // they are, nothing at all until they are a short way from it [S3 decision memo §1.5].
    const shares = precision() === 'coarse' || precision() === 'exact';
    followFix(shares);
    const holding = shares && position.holding === true;

    session = {
      at: now,
      area,
      ...(team ? { team } : {}),
      expectedUntil: now + Math.round(hours * 3600),
      toldAtSignOn:
        capabilitySentence(state, Math.floor(Date.now() / 1000)) +
        (where.asked && where.of > 0 ? ` ${heardLine(where.known ? where.on.length : null, where.of)}.` : ''),
      routineInterval: routineMinutes === null ? null : routineMinutes * 60,
      ...(holding ? { held: true as const } : {})
    };
    // Wipeable: tonight's data. Panic wipe removes it; identity survives.
    set('wipeable', 'signon', session);
    // A sign-on made wholly after a wipe that waits on a `Distress` is theirs, and not what it waits to forget.
    if (since === generation('wipeable')) forgetWhenDistressEnds = false;
    lastCheckIn = null;
    clearField('wipeable', 'last_check_in');

    if (holding) holdUntilOut();
    else await announce('press');
  },

  /**
   * Picks a patrol back up on a phone that reloaded, or that its OS put away and reopened, while it
   * was signed on (2026-11-03). The sign-on survived in storage and nothing else did: no position was
   * followed, so none reached the watch or peers; no heartbeat went out, so peers read *nothing heard*
   * within three minutes; and nothing listened for the watch changing hands. Once per page.
   *
   * A sign-on still held starts its hold again here, from where the phone is now: the start fix was in
   * memory only. One already told is followed with no hold, so that night's way back is not held.
   */
  resume() {
    if (!session || going) return;
    const kept = get<{ at: number; payload: SignalPayload }>('wipeable', 'held_check_in');
    if (kept && typeof kept.at === 'number' && !heldCheckIn) holdCheckIn(kept.at, kept.payload ?? {});
    const wasHeld = session.held === true;
    followFix(wasHeld);
    if (wasHeld && position.holding === true) holdUntilOut();
    else if (wasHeld) void announce('unplaced');
    else goOut();
  },

  /** Whether the departure rule holds this sign-on: signed on, and nothing has left yet. */
  get holding(): boolean {
    return session?.held === true;
  },

  /** What peers are told. Coarse by construction, and nothing they did not agree to receive. */
  presencePayload() {
    const fix = position.current;
    return {
      callsign: loadIdentity()?.callsign ?? 'unnamed',
      status: (session ? 'out' : 'stood-down') as 'out' | 'stood-down',
      area: session?.area ?? null,
      until: session?.expectedUntil ?? Math.floor(Date.now() / 1000),
      // Present only where the operator chose it. Each heartbeat replaces the last, so a
      // peer holds where you are and never where you were.
      ...(fix ? { position: fix } : {})
    };
  },

  /**
   * *"I have this."* The only thing that stops the escalation ladder.
   *
   * The last missing piece of the paging path [2.5]. `distress-ack` has been a defined signal
   * with a 10-second budget — *"one tap, and somebody is waiting on it as they are waiting on
   * nothing else"* — the executor has accepted it, the roster can identify who sent it, and
   * **no client sent one.** The push notification told people to "acknowledge in the console",
   * because the control this replaces did not exist.
   *
   * The id comes from the page that woke them and cannot come from anywhere else: `20911` is
   * ephemeral, so a relay forwards it to whoever is subscribed at that instant and stores
   * nothing. A phone that was asleep finds the event gone.
   *
   * Deliberately not waiting for a response. The budget is ten seconds and the person is
   * standing there; `sendSignal` throws when no relay accepted, which is the only distinction
   * that matters to them — it went, or it did not and they must reach somebody another way.
   *
   * **Never called except by a person tapping.** A delivery receipt, a read receipt or an
   * app-open MUST NOT be routed here [signals.spec]: somebody whose phone buzzed is not
   * somebody who woke up, and an agent may never acknowledge at all [invariant 5].
   */
  async acknowledge(distressId: string) {
    const { config, identity } = ctx();
    // Stamped on this phone's measured clock, as every signal is [`signal`]: an acknowledgement is
    // ephemeral, and a phone a minute slow had it refused by every relay running strfry, while the
    // escalation went on paging.
    await signal(targets(), identity.secretKey, watchAddress(config), 'distress-ack', { distress_id: distressId });
  },

  /**
   * *"Page everyone about this one."* Asks the watch to wake the rest of the roster about an
   * operator's attempt, for a person paged again about an operator they already acknowledged.
   *
   * From this phone's own key, the one on the roster, and sealed to the executor's key as well where
   * the watch names one (`readersOf` in core). **It never closes anything**: the executor answers it
   * by opening a ladder for that attempt, and nothing about it tells the operator a person has it
   * [`escalation.spec.md`, *Wake the others*].
   *
   * Waits for the watch's answer, because it is the only way the person who tapped learns whether
   * anybody else is being woken. The wait opens before the signal goes: a response is ephemeral,
   * and one that came back while a slow relay was still confirming would otherwise be missed.
   *
   * **Never called except by a person tapping**, as an acknowledgement is not.
   */
  async wakeOthers(attempt: string): Promise<WakeOutcome> {
    const none = (error: string): WakeOutcome => ({ took: 0, answer: null, from: null, error });
    if (!/^[0-9a-f]{64}$/.test(attempt)) {
      return none('The page did not say which Distress it was about, so there is nothing to send.');
    }
    let context: ReturnType<typeof ctx>;
    try {
      context = ctx();
    } catch (e) {
      return none(e instanceof Error ? e.message : String(e));
    }
    const { config, identity } = context;
    const address = watchAddress(config);
    /*
     * Core's gate, as every other signal goes through it: never to a mission relay, which keeps what
     * it is sent for good, whatever a config, a list or a backup says [review: live hole, phone].
     * `watchTargets()`, the one list for everything sent to the watch [relay-lists §5]. What each
     * relay said is not kept against this phone's last signal: a person on call sends this.
     */
    const relays = watchTargets();
    if (relays.length === 0) return none('every relay this watch names is one nothing is sent to.');
    const event = finalizeEvent(
      // On the measured clock, as every signal is: somebody on call whose phone is a minute slow wakes nobody otherwise.
      buildSignal(identity.secretKey, address, 'wake-others', { distress_id: attempt }, measuredClock.now()),
      identity.secretKey
    );
    /*
     * Two waits, opened before the signal goes, and told apart [review: live hole, phone].
     *
     * Where the watch names its executor, only the executor's own key answers for it. The watch key
     * is also held by the daemon the agent runs beside, and the signal is public — its author, the
     * watch and the `wake-others` tag — so a compromised agent could answer in milliseconds with
     * "Done, paging Raven" while nobody was paged, ahead of the executor's real refusal. So the
     * executor's answer is waited for the whole window, and the watch key's is shown only when the
     * executor's never came, and only as unconfirmed.
     */
    const executor = distressClosure(address).executor;
    const stop = new AbortController();
    const windowMs = (RESPONSE_WINDOW['wake-others'] ?? 10) * 1000;
    // Asserted rather than annotated, so the checks after the awaits are not narrowed to null.
    let own = null as ResponsePayload | null;
    let keyed = null as ResponsePayload | null;
    const hear = (key: string) =>
      waitForResponse(pool(), relays, identity.secretKey, identity.pubkey, key, event, windowMs, stop.signal).catch(
        () => null
      );
    const executorAnswer = executor ? hear(executor).then((p) => (own = p)) : Promise.resolve(null);
    const watchAnswer = hear(config.pubkey).then((p) => (keyed = p));
    const settled = () => Promise.all([executorAnswer, watchAnswer]);

    // Each relay on its own, as core's publish does: one address the pool cannot read refuses one
    // relay, not the whole list.
    const results = await Promise.allSettled(relays.map(async (url) => pool().publish([url], event)[0]));
    const took = results.filter((r) => r.status === 'fulfilled').length;
    const best = (): WakeOutcome | null =>
      own ? { took, answer: own, from: 'executor', error: null } : keyed ? { took, answer: keyed, from: 'watch-key', error: null } : null;

    if (took === 0) {
      /*
       * No relay said OK — a slow one runs out the pool's wait while it still forwards the signal —
       * but an answer already here means the watch heard it. Saying it never left would have told
       * the person nobody was being woken while the roster was being paged, and offered the button
       * again for a second tap the watch then refuses.
       */
      const heard = best();
      stop.abort();
      await settled();
      return heard ?? none('no relay took it.');
    }
    await (executor ? executorAnswer : watchAnswer);
    if (own) {
      stop.abort();
      await settled();
      return best()!;
    }
    // The executor's never came in the window; the watch key's, if any, has settled by now.
    await settled();
    return best() ?? { took, answer: null, from: null, error: null };
  },

  /**
   * A check-in. With no argument, where they are is this page's last fix, if they share it. `given` is
   * a fix read some other way — the Android shell's hourly wake [`internal/api.ts` `checkInNow`] —
   * already rounded to what they chose to share; `null` sends none.
   */
  async routine(given?: SentFix | null) {
    // Noted on both this phone's clocks, so the check-in says how long ago it was pressed when it goes.
    const pressed = measuredClock.moment();
    const payload: SignalPayload = given === undefined ? here() : given ? { position: given } : {};
    // A check-in is their own act: the departure hold ends with it, and the watch hears they are out.
    endHold();
    const r = await ask(async () => {
      try {
        return await tell('routine', payload);
      } catch (e) {
        // No relay took it: kept, and sent by itself once one does. A box that took it and did not
        // answer in time is not this: the check-in went, and sending it again would say it twice.
        if (e instanceof PublishError && session) holdCheckIn(pressed, payload);
        throw e;
      }
    });
    // Held for signal is not a failure: Status says it is waiting, and it goes by itself.
    if (!r && heldCheckIn) error = null;
    if (r) {
      dropHeldCheckIn();
      checkedIn(pressed);
      if (r !== 'posted') lastResponse = r;
      // This is one of the two things that answer the watch's *"you are past the time you
      // gave"* -- and it clears the overdue on the board too, so the screen and the board
      // stop disagreeing. Only cleared on a send that actually landed.
      overdue.clear();
    }
  },

  /**
   * *"I can go"*, to an Assist the watch passed on: the operator's own question back to it [core
   * `passed-on`]. Told once a relay has it, on any watch: on a box it waited for the box's answer and
   * said it had failed when none came in fifteen seconds, though it had gone (2026-11-02). The answer
   * is heard later, as any question's is.
   */
  /**
   * The same question or Assist again, in one tap, once no answer was heard (2026-11-02): an answer
   * sent while this phone had no signal never arrives, and typing it all again underground is what
   * nobody does. Where they are is read afresh; the words are the ones they sent.
   */
  async askAgain() {
    const again = asked;
    const words = askedWith;
    if (!again?.gaveUp || !words) return;
    const where = here();
    endHold();
    await ask(() => askPerson(again.type, { ...words, ...where }));
  },

  async canGo(text: string) {
    const payload = { ...area(text), ...here() };
    endHold();
    await ask(() => askPerson('query', payload));
  },

  async query(text: string) {
    // Area rides along so the watch can answer "nearest bed" without asking where you are.
    const payload = { ...area(text), ...here() };
    endHold();
    if (heldOnPhones()) {
      await ask(() => askPerson('query', payload));
      return;
    }
    const r = await ask(() => send('query', payload, 15_000));
    if (r) lastResponse = r;
  },

  /**
   * *"I ran out of socks."*
   *
   * Goes to the watch rather than to a named peer, which is a change from how this was
   * first sketched. Routing it peer-to-peer would have meant a new stored kind for
   * peer-directed notes — which is a general messaging surface, and a general messaging
   * surface is a chat app with one feature so far. The watch is already whoever is holding
   * things together tonight, and in a squad every holder reads the same board.
   *
   * An operator with no watch cannot send this, and does not need to: somebody patrolling
   * alone has no quartermaster either. They buy their own socks.
   */
  async resupply(text: string) {
    const r = await ask(() => send('resupply', area(text), 15_000));
    if (r) lastResponse = r;
  },

  async assist(urgency: 'soon' | 'now', text: string) {
    const payload = { urgency, ...area(text ? text : undefined), ...here() };
    endHold();
    if (heldOnPhones()) {
      await ask(() => askPerson('assist', payload));
      return;
    }
    const r = await ask(() => send('assist', payload, 15_000));
    if (r) lastResponse = r;
  },

  /** A question or an Assist sent to a watch held on phones, and whether the wait for it has ended. */
  get asked(): { id: string; type: 'query' | 'assist'; at: number; gaveUp: boolean } | null {
    return asked;
  },

  /**
   * Asks the watch what it has written about this operator, and checks the answer.
   *
   * The check is the point. A response carries entries, proofs and the root they are
   * against — all three from the watch — so verifying them against each other proves
   * nothing. `checkReview` accepts only a root this device saw published itself.
   *
   * `escalation` is a second, independent account — the executor's own log, not the
   * watch's — present only when the watch was configured to know where to find it. It is
   * checked the same way and just as honestly: this device has never seen that log's
   * commitment published anywhere, so `checkReview` will correctly say so rather than
   * quietly treating it as trusted. `null` means nothing to show, not "checked and clean."
   */
  async reviewLog(): Promise<{ own: ReviewCheck; escalation: ReviewCheck | null } | null> {
    const response = await ask(() => send('log-review', {}, 20_000));
    if (!response) return null;
    lastResponse = response;
    if (!response.review) return null;
    const identity = loadIdentity();
    if (!identity) return null;
    return {
      own: checkReview(response.review, seenRoots(), identity.pubkey),
      escalation: response.review.escalation
        ? checkReview(response.review.escalation, [], identity.pubkey)
        : null
    };
  },

  /**
   * Where they are now, told to the watch as a `position`: **never a check-in** [invariant 3]. For a
   * fix read some other way — the Android shell's hourly wake [`internal/api.ts` `shareFixNow`] —
   * already rounded. A phone in a ditch, or in somebody else's pocket, keeps sending these; only a
   * person's tap checks in, so the watch still sees that person past their time.
   */
  async shareFix(given: SentFix): Promise<boolean> {
    if (!session) return false;
    try {
      const { config, identity } = ctx();
      if (config.holders.length === 0) return false;
      const relays = routineTo(watchTargets());
      if (relays.length === 0) return false;
      await signal(relays, identity.secretKey, watchAddress(config), 'position', { position: given });
      return true;
    } catch {
      return false;
    }
  },

  /**
   * A spot report to the watch [core `readSpot`]: sealed like a query, and nothing answers it. Returns
   * whether a relay took it; the caller keeps it to send later if not [`internal/spot.ts`].
   */
  async sendSpot(payload: SpotPayload): Promise<boolean> {
    try {
      const { config, identity } = ctx();
      await signal(targets(), identity.secretKey, watchAddress(config), 'spot', payload);
      return true;
    } catch {
      return false;
    }
  },

  /**
   * Stops sharing where they are, in one tap, and stays signed on (2026-12).
   *
   * Sharing used to end only by standing down, wiping, or taking the permission away in the phone's
   * settings. Now: the choice is set to off, the phone stops reading its position, nothing more is
   * sent, and the watch is told once — a sign-on restated with sharing off, so its board shows the last
   * fix as the last one, with when sharing stopped. Peers hear the same on their next heartbeat.
   * Restated, not a check-in: their next check-in stays where it was, on this phone and on the board.
   */
  async stopSharing() {
    setPrecision('off');
    position.stop();
    stopFixBeat();
    if (!session) return;
    // Held, nothing has gone yet: with nothing left to hold, the sign-on goes now, sharing nothing.
    if (session.held) return announce('stopped-sharing');
    void presence.announce(operator.presencePayload());
    if (operator.hasWatch) await run(() => tell('on-station', onStationPayload()));
  },

  /**
   * Coming home.
   *
   * The close of the night, and it is written down whether or not anybody was watching. A
   * watch that confirms it by name is the better version -- *"Wren, 02:14, home"* -- and its
   * absence must not mean the patrol never happened.
   */
  async standDown(note?: string) {
    const current = session;
    let closedBy: string | undefined;
    // Still held, nothing went: no watch or peer heard they were out, so there is nothing to close.
    const told = current !== null && !current.held;
    clearHold();

    if (operator.hasWatch && told) {
      const r = await ask(() => tell('stood-down', {}));
      if (r && r !== 'posted') {
        lastResponse = r;
        if (r.responder?.kind === 'human') closedBy = r.responder.callsign;
      }
    }

    if (current) {
      recordPatrol({
        started: current.at,
        ended: Math.floor(Date.now() / 1000),
        area: current.area,
        ...(note?.trim() ? { note: note.trim() } : {}),
        ...(closedBy ? { closedBy } : {})
      });
    }

    // Told explicitly rather than by going quiet: silence is what a flat battery looks
    // like, and a peer should not have to guess which one it was.
    if (told) void presence.announce({
      callsign: loadIdentity()?.callsign ?? 'unnamed',
      status: 'stood-down',
      area: current?.area ?? null,
      until: Math.floor(Date.now() / 1000)
    });

    // Stops following and forgets the last fix. Standing down leaves nothing behind.
    position.stop();
    stopFixBeat();
    dropHeldCheckIn();

    // No "no longer out" message, and none is needed: the public entry ages off the board
    // by itself. A phone that dies removes you the same way, which is the honest behaviour
    // for a board whose only claim is that somebody is out right now.
    stopListed();
    presence.stopBeat();

    session = null;
    going = false;
    clearField('wipeable', 'signon');
    lastCheckIn = null;
    clearField('wipeable', 'last_check_in');
    // Home. Whatever the watch said about the window is spent, and it must not still be on
    // the screen next time this operator signs on. So is anything it passed on.
    overdue.clear();
    passedOn.clear();
    notice.reset();
    overdue.stop();
    stopAsking();
    return closedBy;
  },

  /**
   * Sends Distress and keeps sending until a human acknowledges this one.
   *
   * Never stops on its own. Every attempt is reported, including the ones that never left
   * the device — an operator who knows nothing is getting through can act on that. A person's
   * answer to an earlier Distress, which the watch repeats for a while, is reported as that
   * (`acknowledged-earlier`) and does not stop it [#0].
   */
  async raiseDistress(text: string) {
    distressPhases = [];
    error = null;
    setDistressSending(true);
    distressRaisedAt = Date.now();
    /*
     * This Distress's own controller, compared on every callback.
     *
     * A wipe sets `distressController` to null. Anything this run reports after that -- a late
     * phase, the cancellation error, its own `finally` -- belongs to a Distress the operator has
     * already wiped, and must not reappear on their screen or re-lock the send button. A
     * stand-down leaves the controller in place, so its message is still shown.
     */
    const controller = new AbortController();
    distressController = controller;
    const current = () => distressController === controller;
    /*
     * Under the departure rule, the Distress is their own act and ends the hold, but it goes first and
     * waits on nothing [invariant 2; S3 decision memo §1.5 rule 5]: the sign-on follows once the first
     * attempt has gone, or failed, and never before it.
     */
    let holdEnded = false;
    const afterFirst = () => {
      if (holdEnded) return;
      holdEnded = true;
      endHold();
    };
    /** The watch's state, read where this `Distress` goes for as long as it runs [relay-lists §7]. */
    let reading: { close(): void } | null = null;
    try {
      // ctx() moved inside the try: found in robustness audit. It used to run before this
      // block even started, so its throw (no identity yet, or the ordinary Alone case of
      // no watch configured) propagated straight out of this async function as an unhandled
      // rejection -- the caller (distress/+page.svelte) fires this with no await and no
      // catch, so nothing here ever ran: `error` stayed null, `distressRunning` stayed
      // false. An operator who felt the hold complete got no signal that nothing was sent,
      // which is invariant 2 failing in exactly the way it forbids.
      const { config, identity } = ctx();
      /*
       * Where the watch is heard, read only now and only where the `Distress` goes: the read tells
       * those relays nothing the `Distress` does not, and the screen showed the count this phone
       * already held until it started [relay-lists §7]. Opened beside the first attempt, which waits
       * on nothing.
       */
      reading = heard.read(watchTargets(), config.pubkey);
      // Measured again if it is not held, beside the first attempt, which waits on nothing: a later
      // attempt is stamped on it [`measured-clock.ts`].
      void measuredClock.read();
      /*
       * `distressRelays`, the function: `watchTargets()` and the relays it leaves out, read again
       * before every attempt, so the relays the receipt counted are the relays this goes to, a relay
       * the watch adds is added [relay-lists §6], and each one nothing goes to is said with why.
       */
      await sendDistressUntilAcknowledged(
        pool(), distressRelays, identity.secretKey, identity.pubkey, watchAddress(config),
        // A Distress carries the last known fix where one exists, and the declared area
        // where it does not. Somewhere to start beats nothing to go on.
        {
          // The held cell at the chosen precision, never a fresh snap and never raw [A25; owner ruling D6].
          position: position.forAct(),
          area: session?.area ?? null,
          ...(text ? { text } : {}),
          // Named, so a board that has not heard this phone sign on still says who it is.
          ...(identity.callsign ? { callsign: identity.callsign } : {}),
          ...(session?.team ? { team: session.team } : {})
        },
        {
          signal: controller.signal,
          // Each attempt stamped on this phone's clock as measured, so a slow phone is not refused for it;
          // read again where none holds, as after the phone slept, before a later attempt needs it.
          clockOffset: () => measuredClock.current(),
          // And the fix inside each attempt on that attempt's clock, as how long ago it was taken (S2 S-6).
          eventClock: (stamped) => measuredClock.event(stamped),
          // Which relays that took an attempt the watch was heard on in the last five minutes.
          watchStateAgeMs: (url) => heard.stateAgeMs(url),
          onPhase: (p) => {
            if (p.phase !== 'sending') afterFirst();
            if (!current()) return;
            if (p.phase === 'accounted') {
              // A relay that refused an attempt is not one the watch is heard on from this phone.
              heard.accounted(p);
              /*
               * "The watch heard on N" only where this phone had a count when the attempt was
               * accounted. Opened cold, the read starts beside the first attempt, and whether its
               * answer or the relays' OK came first decided between "heard on 0" and "heard on 1":
               * a person in distress reading "heard on 0" as nothing hearing them. Unknown is left
               * unsaid [invariant 7].
               */
              if (p.heard && !heard.known) {
                const said = { ...p };
                delete said.heard;
                distressPhases = [...distressPhases, said];
                return;
              }
            }
            distressPhases = [...distressPhases, p];
          }
        }
      );
    } catch (e) {
      if (current()) error = e instanceof Error ? e.message : String(e);
    } finally {
      afterFirst();
      // Closed whoever owns this state now: a read left open would go on asking for nothing.
      reading?.close();
      // A newer Distress, or a wipe, owns this state now.
      if (current()) {
        setDistressSending(false);
        distressController = null;
        // A wipe heard while it was sending: what that left alone goes now, and its account stays.
        if (forgetWhenDistressEnds) forgetAllButTheDistress();
      }
    }
  },

  /**
   * Stops a running Distress. **Only the operator calls this** — nothing else in the app
   * may, because a client that gives up on its own has failed silently.
   */
  standDownDistress() {
    distressController?.abort();
  },

  /**
   * Drops everything this module is holding, stops everything this phone is still sending,
   * and sends nothing new.
   *
   * A wipe clears storage; without this the screen would go on showing "On station —
   * Downtown" from a variable, which is the wipe appearing to have failed at the moment an
   * operator most needs to believe it worked.
   *
   * **It stops a Distress this phone is still sending, the public "out tonight" listing, and
   * following your position.** Decided 2026-09-13, after an audit found a wiped phone kept
   * transmitting all three while its owner believed it had gone quiet. The cost is real and
   * the wipe screen says it: somebody wiping because they are in trouble also silences their
   * own call for help.
   *
   * It still does **not** stand down. Standing down is a signal, and a signal is visible —
   * the operator wiping under duress is the last person who should be made to transmit. The
   * board entry is the watch's to forget.
   */
  forget() {
    clearHold();
    distressController?.abort();
    // Released here rather than when the aborted run notices, which can be a relay round-trip
    // later: until then the send button stayed unavailable on a phone that had just been wiped.
    distressController = null;
    setDistressSending(false);
    distressRaisedAt = null;
    error = null;
    distressPhases = [];
    forgetAllButTheDistress();
  }
};

/**
 * Everything `forget` drops but a `Distress` and its account: what it said, when it was raised, and
 * how it ended, which the Distress screen goes on showing.
 */
function forgetAllButTheDistress(): void {
  forgetWhenDistressEnds = false;
  stopListed();
  presence.stopBeat();
  position.stop();
  stopFixBeat();
  dropHeldCheckIn();
  stopAsking();
  overdue.stop();
  notice.reset();
  session = null;
  going = false;
  lastCheckIn = null;
  lastResponse = null;
  // What this phone saw of where its watch is heard: tonight's, and gone with the rest of it.
  heard.forget();
}

/**
 * A wipe or a burn heard by this page: on the wipe screen here, in another tab, or while this page sat
 * in the back-forward cache [`wiped-elsewhere.ts`]. **Decided by the owner, 2026-12-22 (B3).**
 *
 * The wipe screen forgets the session in its own tab, and stops a `Distress` that tab is sending
 * (2026-09-13: the screen says so). Another tab kept its operator's whole session after a wipe -- signed
 * on, its check-in due, what the watch told it -- because forgetting there would have stopped a
 * `Distress` that tab was sending, and the person sending it did not press wipe there.
 *
 * So: with no `Distress` going here, the session is forgotten at once. With one going, **it is left
 * alone until that `Distress` ends**, then forgotten -- once a person has it, or the operator stops it,
 * which are the only ways one ends: the ladder saying nobody is left to try is said on the screen and
 * the `Distress` goes on, so nothing is forgotten then. Nothing here cancels a `Distress`, alters what
 * it sends or where, or takes away what its screen says; the wipe screen in its own tab still stops it,
 * by calling `forget` after this.
 */
function afterWipe(): void {
  if (distressController) {
    forgetWhenDistressEnds = true;
    return;
  }
  operator.forget();
}
onWipe(afterWipe);

/*
 * A phone that reloaded, or was put away by its OS and reopened, while signed on: picked up where it
 * was, on whichever screen first loads this module [`operator.resume`]. Not on the server, and not
 * under the unit tests, which sign on themselves and count what is sent.
 */
if (typeof window !== 'undefined' && import.meta.env.MODE !== 'test') queueMicrotask(() => operator.resume());
