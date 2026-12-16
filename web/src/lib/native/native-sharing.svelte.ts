/**
 * Sharing with the watch while the screen is off, in the installed Android app: the page's half.
 *
 * The app wakes once an interval, takes one fix and hands it here; this sends it to the watch as a
 * `position` through the internal mission's hook for the hourly tick [`send-fix.ts`, `internal/api.ts`
 * `shareFixNow`]. It is never a check-in: a phone sending a fix proves the phone, not the person, and a
 * missed check-in never raises anything by itself [invariant 3]. The notification's own **Check in** is a
 * check-in, because a person pressed it, through the unlock, and it goes through `checkInNow`, the hook
 * kept for exactly that.
 *
 * - **Started only by a tap** on Status, after the words saying what it does [`NativeSharing.svelte`].
 * - **Only while signed on and sharing.** Standing down, *Stop sharing where I am*, the team's work
 *   ending, a wipe and a burn all end it [`device.ts`].
 * - **Every interval from the last check-in** (the operator's decision for *on the hour*): the session's
 *   own `checkInDue` is followed, so every check-in, from Status or the notification, moves the next fix
 *   to the lead before the next one falls due. The interval is the team's where the phone is on one
 *   [`internalTeam`], else the sign-on's.
 *
 * Loaded only inside the app, in a chunk of its own: on the web none of this runs, or is even fetched.
 */
import { operator } from '$lib/terminal/session.svelte';
import { precision } from '$lib/terminal/position.svelte';
import { onWipe } from '$lib/terminal/storage';
import { checkInNow, internalTeam } from '$lib/terminal/internal/api';
import { sharingPlugin, type SharingPlugin, type SharingStatus, type Tick } from './sharing';
import { followWipe } from './device';
import { sendDated, sendFixToWatch, type FixOutcome } from './send-fix';
import type { TimedPosition } from './fix';

/** How long a fix that could not go is tried again for, and how often, before the next one replaces it. */
export const RETRY_EVERY_MS = 2 * 60_000;
/** The last fix sent, if this recent, goes with the notification's Check in. */
const CHECK_IN_FIX_SECONDS = 10 * 60;

let status = $state<SharingStatus | null>(null);
let busy = $state(false);
let error = $state<string | null>(null);
/** The last fix this page sent or tried, with what became of it: what Status shows. */
let last = $state<{ at: number; outcome: FixOutcome } | null>(null);

/** A fix that did not go, rounded and kept in memory only, tried again until it goes or a newer one comes. */
let held: { tick: Tick; position: TimedPosition; plugin: SharingPlugin } | null = null;
/** The last fix that went, rounded, never finer than what went: what the notification's Check in carries. */
let lastSent: { position: TimedPosition; approximate: boolean } | null = null;
let retry: ReturnType<typeof setInterval> | null = null;
let begun = false;
const undo: (() => void)[] = [];
/**
 * Each fix this page has handled, by the app's id: the app may hand one over twice, once to the listener
 * and once more when asked for what it has not heard answered, and the watch is told it once.
 */
const handled = new Set<string>();
/** The due time the app was last told, so each check-in tells it once. */
let toldDue: number | null = null;

const now = () => Math.floor(Date.now() / 1000);

/** The gap between fixes: the team's check-in interval, else the sign-on's, else sixty minutes. */
export function cadenceMinutes(routineInterval: number | null | undefined, team = internalTeam()): number {
  if (team && team.cadenceMinutes > 0) return team.cadenceMinutes;
  return routineInterval && routineInterval > 0 ? Math.round(routineInterval / 60) : 60;
}

async function refresh(plugin: SharingPlugin): Promise<SharingStatus | null> {
  try {
    status = await plugin.status();
  } catch {
    // An app without the plugin's latest methods: nothing to show, nothing broken.
  }
  return status;
}

function stopRetry(): void {
  if (retry) clearInterval(retry);
  retry = null;
  if (typeof window !== 'undefined') window.removeEventListener('online', tryHeld);
  held = null;
}

function forgetFixes(): void {
  stopRetry();
  lastSent = null;
}

async function tryHeld(): Promise<void> {
  const h = held;
  if (!h) return stopRetry();
  const plugin = h.plugin;
  // Carrying when the phone took it, in a signal signed now: a late send never reads as fresh [send-fix.ts].
  const outcome = await sendDated(h.position);
  if (held !== h) return;
  if (outcome === 'failed') return;
  stopRetry();
  last = { at: now(), outcome };
  if (outcome === 'sent') await plugin.tickDone({ tickId: h.tick.tickId, sent: true }).catch(() => {});
  else await end(plugin, outcome === 'not-signed-on' ? 'stood-down' : 'member');
}

async function end(plugin: SharingPlugin, why: 'member' | 'stood-down'): Promise<void> {
  forgetFixes();
  await plugin.stop({ why }).catch(() => {});
  await refresh(plugin);
}

/** A fix from the app: sent, and the app told how it went. */
export async function onTick(tick: Tick, plugin: SharingPlugin | null = sharingPlugin()): Promise<FixOutcome | 'nothing'> {
  if (!plugin || handled.has(tick.tickId)) return 'nothing';
  handled.add(tick.tickId);
  const team = internalTeam();
  if (!operator.session || (team && team.ends > 0 && team.ends <= now())) {
    // Stood down, wiped, or the team's work over, with the app still sharing: it ends here, and nothing goes.
    await end(plugin, 'stood-down');
    return 'not-signed-on';
  }
  if (!tick.fix) {
    await plugin.tickDone({ tickId: tick.tickId, sent: false }).catch(() => {});
    return 'nothing';
  }
  const { outcome, position } = await sendFixToWatch(tick.fix, now());
  last = { at: now(), outcome };
  if (outcome === 'not-signed-on' || outcome === 'not-shared') {
    // Stood down, or *Stop sharing where I am*: the app stops too.
    await end(plugin, outcome === 'not-signed-on' ? 'stood-down' : 'member');
    return outcome;
  }
  await plugin.tickDone({ tickId: tick.tickId, sent: outcome === 'sent' }).catch(() => {});
  if (outcome === 'sent' && position) lastSent = { position, approximate: tick.fix.approximate };
  if (outcome === 'failed' && position) {
    // No relay took it: tried again when there is signal, and every two minutes, until a newer fix
    // replaces it. Its own time goes with it, so a late send never reads as fresh.
    stopRetry();
    held = { tick, position, plugin };
    retry = setInterval(() => void tryHeld(), RETRY_EVERY_MS);
    if (typeof window !== 'undefined') window.addEventListener('online', tryHeld);
  } else {
    stopRetry();
  }
  await refresh(plugin);
  return outcome;
}

/**
 * **Check in**, tapped on the notification through the unlock. A person pressed it, so it is a check-in,
 * through `checkInNow`, the hook kept for that tap. It carries the last fix that went, rounded as it went,
 * if it is recent and Android gave it precisely; otherwise no position, rather than one claimed finer or
 * newer than it is. The next fix then follows the check-in [`init`].
 */
export async function onCheckIn(plugin: SharingPlugin | null = sharingPlugin()): Promise<boolean> {
  if (!plugin || !operator.session || !operator.hasWatch) return false;
  const f = lastSent && !lastSent.approximate && now() - lastSent.position.at <= CHECK_IN_FIX_SECONDS ? lastSent.position : null;
  const outcome = await checkInNow(f ? { lat: f.lat, lon: f.lon, at: f.at } : null);
  followCheckIns(plugin);
  // Gone, or held to go by itself once there is signal: either way, a person checked in.
  return outcome === 'sent' || outcome === 'held';
}

/**
 * The app is told when the next check-in falls due, once per change: the next fix comes the lead before
 * it. Run by an effect on every page inside the app, so a check-in from Status moves it too [`init`].
 */
export function followCheckIns(plugin: SharingPlugin): void {
  const due = operator.checkInDue;
  if (due === null || due === toldDue || !status?.running) return;
  toldDue = due;
  void plugin.setNextDue({ nextDueAt: due }).catch(() => {});
}

export const nativeSharing = {
  get available(): boolean {
    return sharingPlugin() !== null;
  },
  get status(): SharingStatus | null {
    return status;
  },
  get busy(): boolean {
    return busy;
  },
  get error(): string | null {
    return error;
  },
  get last(): { at: number; outcome: FixOutcome } | null {
    return last;
  },

  /**
   * Once per page, inside the app: hears the app's fixes, its Check in and its stops, follows a wipe or
   * a burn to the app's side, follows every check-in, and stops sharing the app is still doing for a
   * patrol that has ended.
   */
  async init(plugin: SharingPlugin | null = sharingPlugin()): Promise<void> {
    if (begun || !plugin) return;
    begun = true;
    undo.push(
      onWipe((what) => {
        forgetFixes();
        void followWipe(what);
      })
    );
    const listening = [
      plugin.addListener('tick', (t) => void onTick(t, plugin)),
      plugin.addListener('checkIn', () => void onCheckIn(plugin)),
      plugin.addListener('stopped', () => {
        forgetFixes();
        void refresh(plugin);
      })
    ];
    undo.push(() => listening.forEach((l) => void l.remove()));
    const s = await refresh(plugin);
    if (s?.running && !operator.session) {
      await end(plugin, 'stood-down');
      return;
    }
    // A fix that came while no page was listening.
    const pending = await plugin.takePending().catch(() => ({ tick: null }));
    if (pending.tick) await onTick(pending.tick, plugin);
    undo.push(
      $effect.root(() => {
        // Standing down on this page ends it at once, not at the next fix.
        $effect(() => {
          if (!operator.session && status?.running) void end(plugin, 'stood-down');
        });
        // Every check-in, from anywhere on this phone, moves the next fix.
        $effect(() => followCheckIns(plugin));
      })
    );
  },

  /** From the Share button's tap, and nothing else. */
  async start(plugin: SharingPlugin | null = sharingPlugin()): Promise<boolean> {
    const p = precision();
    if (!plugin || !operator.session || (p !== 'coarse' && p !== 'exact')) return false;
    busy = true;
    error = null;
    try {
      const cadence = cadenceMinutes(operator.session.routineInterval);
      const due = operator.checkInDue;
      const next = due !== null && due > now() ? due : now() + cadence * 60;
      toldDue = due;
      status = await plugin.start({ cadenceMin: cadence, precision: p, nextDueAt: next });
      return true;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      await refresh(plugin);
      return false;
    } finally {
      busy = false;
    }
  },

  /** From a Stop tap: Status's own, or *Stop sharing where I am*. */
  async stop(plugin: SharingPlugin | null = sharingPlugin()): Promise<void> {
    if (!plugin) return;
    busy = true;
    try {
      forgetFixes();
      status = await plugin.stop({ why: 'member' });
    } finally {
      busy = false;
    }
  },

  refresh(plugin: SharingPlugin | null = sharingPlugin()) {
    return plugin ? refresh(plugin) : Promise.resolve(null);
  },

  askUnrestrictedBattery(plugin: SharingPlugin | null = sharingPlugin()) {
    return plugin?.askUnrestrictedBattery().then((s) => (status = s));
  },

  openAppSettings(plugin: SharingPlugin | null = sharingPlugin()) {
    return plugin?.openAppSettings();
  },

  /** For tests: a fresh page. */
  reset(): void {
    forgetFixes();
    undo.splice(0).forEach((u) => u());
    handled.clear();
    toldDue = null;
    begun = false;
    status = null;
    error = null;
    last = null;
    busy = false;
  }
};
