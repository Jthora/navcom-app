/**
 * Sharing with the watch while the screen is off, in the installed Android app: the page's half.
 *
 * The app wakes once an interval, takes one fix and hands it here; this rounds it as the person chose,
 * and sends it to the watch as a `position` [`send-fix.ts`]. It is never a check-in: a phone sending a fix
 * proves the phone, not the person, and a missed check-in never raises anything by itself
 * [invariant 3]. The notification's own **Check in** is a check-in, because a person pressed it, through
 * the unlock, and it goes as the Status button's does.
 *
 * - **Started only by a tap** on Status, after the words saying what it does [`NativeSharing.svelte`].
 * - **Only while signed on.** Standing down stops it, and so does a fix arriving on a phone that is no
 *   longer signed on. A wipe and a burn reach the app's side as well [`device.ts`].
 * - **Every interval from the last check-in** (the operator's decision for *on the hour*): the start
 *   anchors it, and so does each check-in this page sees go [`checkedIn`].
 *
 * Loaded only inside the app, in a chunk of its own: on the web none of this runs, or is even fetched.
 */
import { operator } from '$lib/terminal/session.svelte';
import { precision } from '$lib/terminal/position.svelte';
import { onWipe } from '$lib/terminal/storage';
import { sharingPlugin, type SharingPlugin, type SharingStatus, type Tick } from './sharing';
import { followWipe } from './device';
import { positionFromFix } from './fix';
import { sendFixToWatch, type FixOutcome } from './send-fix';

/** How long a fix that could not go is tried again for, and how often, before the next one replaces it. */
export const RETRY_EVERY_MS = 2 * 60_000;

let status = $state<SharingStatus | null>(null);
let busy = $state(false);
let error = $state<string | null>(null);
/** The last fix this page sent or tried, with what became of it: what Status shows. */
let last = $state<{ at: number; outcome: FixOutcome } | null>(null);

/** A fix that did not go, kept in memory only, tried again until it goes or a newer one comes. */
let held: { tick: Tick; position: NonNullable<ReturnType<typeof positionFromFix>>; plugin: SharingPlugin } | null = null;
let retry: ReturnType<typeof setInterval> | null = null;
let begun = false;
const undo: (() => void)[] = [];
/**
 * Each fix this page has handled, by the app's id: the app may hand one over twice, once to the listener
 * and once more when asked for what it has not heard answered, and the watch is told it once.
 */
const handled = new Set<string>();

const now = () => Math.floor(Date.now() / 1000);

/** The gap between fixes: the person's check-in interval from sign-on, or sixty minutes. */
export function cadenceMinutes(routineInterval: number | null | undefined): number {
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

async function tryHeld(): Promise<void> {
  const h = held;
  if (!h) return stopRetry();
  const plugin = h.plugin;
  const outcome = await sendFixToWatch(h.position.position, h.position.createdAt);
  if (held !== h) return;
  if (outcome === 'failed') return;
  stopRetry();
  last = { at: now(), outcome };
  if (outcome === 'sent') await plugin.tickDone({ tickId: h.tick.tickId, sent: true }).catch(() => {});
  else if (outcome === 'not-signed-on') await plugin.stop({ why: 'stood-down' }).catch(() => {});
}

/** A fix from the app: rounded, sent, and the app told how it went. */
export async function onTick(tick: Tick, plugin: SharingPlugin | null = sharingPlugin()): Promise<FixOutcome | 'nothing'> {
  if (!plugin || handled.has(tick.tickId)) return 'nothing';
  handled.add(tick.tickId);
  if (!operator.session) {
    // Stood down, or wiped, with the app still sharing: it ends here, and nothing goes.
    await plugin.stop({ why: 'stood-down' }).catch(() => {});
    await refresh(plugin);
    return 'not-signed-on';
  }
  const made = tick.fix ? positionFromFix(tick.fix, precision(), now()) : null;
  if (!made) {
    await plugin.tickDone({ tickId: tick.tickId, sent: false }).catch(() => {});
    return 'nothing';
  }
  const outcome = await sendFixToWatch(made.position, made.createdAt);
  last = { at: now(), outcome };
  if (outcome === 'not-signed-on') {
    await plugin.stop({ why: 'stood-down' }).catch(() => {});
  } else {
    await plugin.tickDone({ tickId: tick.tickId, sent: outcome === 'sent' }).catch(() => {});
  }
  if (outcome === 'failed') {
    // No relay took it: tried again when there is signal, and every two minutes, until a newer fix
    // replaces it. Its own time goes with it, so a late send never reads as fresh.
    stopRetry();
    held = { tick, position: made, plugin };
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
 * sent exactly as the Status button sends one, and the next fix follows it.
 */
export async function onCheckIn(plugin: SharingPlugin | null = sharingPlugin()): Promise<boolean> {
  if (!plugin || !operator.session || !operator.hasWatch) return false;
  const pressed = now();
  await operator.routine();
  // Gone, or held to go by itself once there is signal: either way it was pressed now.
  const went = !operator.error || operator.heldCheckIn !== null;
  if (went) await checkedIn(pressed, plugin);
  return went;
}

/**
 * **The hook for every other check-in.** After a check-in goes from anywhere on this phone, the session
 * calls this, and the next background fix is taken the lead before the next check-in falls due. Until it
 * does, fixes keep their own interval from the start, and from each notification Check in.
 */
export async function checkedIn(at: number, plugin: SharingPlugin | null = sharingPlugin()): Promise<void> {
  if (!plugin || !status?.running) return;
  const interval = cadenceMinutes(operator.session?.routineInterval) * 60;
  await plugin.setNextDue({ nextDueAt: at + interval }).catch(() => {});
  await refresh(plugin);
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
   * a burn to the app's side, and stops sharing the app is still doing for a patrol that has ended.
   */
  async init(plugin: SharingPlugin | null = sharingPlugin()): Promise<void> {
    if (begun || !plugin) return;
    begun = true;
    undo.push(onWipe((what) => void followWipe(what)));
    const listening = [
      plugin.addListener('tick', (t) => void onTick(t, plugin)),
      plugin.addListener('checkIn', () => void onCheckIn(plugin)),
      plugin.addListener('stopped', () => {
        stopRetry();
        void refresh(plugin);
      })
    ];
    undo.push(() => listening.forEach((l) => void l.remove()));
    const s = await refresh(plugin);
    if (s?.running && !operator.session) {
      await plugin.stop({ why: 'stood-down' }).catch(() => {});
      await refresh(plugin);
      return;
    }
    // A fix that came while no page was listening.
    const pending = await plugin.takePending().catch(() => ({ tick: null }));
    if (pending.tick) await onTick(pending.tick, plugin);
    // Standing down on this page ends it at once, not at the next fix.
    undo.push(
      $effect.root(() => {
        $effect(() => {
          if (!operator.session && status?.running) void plugin.stop({ why: 'stood-down' }).then(() => refresh(plugin));
        });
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
      status = await plugin.start({ cadenceMin: cadence, precision: p, nextDueAt: now() + cadence * 60 });
      return true;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      await refresh(plugin);
      return false;
    } finally {
      busy = false;
    }
  },

  async stop(plugin: SharingPlugin | null = sharingPlugin()): Promise<void> {
    if (!plugin) return;
    busy = true;
    try {
      stopRetry();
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
    stopRetry();
    undo.splice(0).forEach((u) => u());
    handled.clear();
    begun = false;
    status = null;
    error = null;
    last = null;
    busy = false;
  }
};
