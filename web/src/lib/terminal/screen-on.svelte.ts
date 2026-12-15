/**
 * The screen, kept on while this phone is doing something a sleeping screen would stop.
 *
 * A `Distress` is retried by timers in this page. An iPhone locks itself after 30 seconds by
 * default, a locked page is paused, and the retrying stops with it. The Distress screen said *Keep
 * this screen open* and nothing kept it open: the person was asked to hold a phone lit by hand, in
 * the cold, at the one moment they could not.
 *
 * So the screen is held on, where the browser allows it (the Screen Wake Lock API), **for as long as
 * a reason stands and no longer**:
 *
 * - **Asked for again whenever the page is shown.** A browser lets a wake lock go whenever the page
 *   is hidden, and does not give it back by itself
 * - **Let go the moment the last reason ends**: a person answered, the operator stopped it, a wipe
 * - **Said, never assumed.** `state` is what the screen shows: kept on, or not, and why not
 *
 * Reasons are named, so two parts of the app can each want the screen on without one letting go of
 * the other's. The Watch screen keeps its own (`raise.svelte.ts` `awake`).
 *
 * Nothing here decides that anything should be sent, and nothing here stops anything: it only keeps
 * the glass lit while something else is already happening [invariant 3].
 */

type Sentinel = {
  release(): Promise<void>;
  addEventListener?(type: 'release', listener: () => void): void;
};
type WakeLock = { request(type: 'screen'): Promise<Sentinel> };

/**
 * What the screen can say about itself.
 *
 * - `off`: nothing wants it kept on
 * - `asking`: wanted, and the browser has not answered yet
 * - `kept`: held on
 * - `refused`: wanted, and this browser said no or let it go (battery saver, a hidden page)
 * - `unsupported`: this browser has no way to keep a screen on
 */
export type ScreenState = 'off' | 'asking' | 'kept' | 'refused' | 'unsupported';

const reasons = new Set<string>();
let lock: Sentinel | null = null;
let asking = false;
let listening = false;
let state = $state<ScreenState>('off');

function wakeLock(): WakeLock | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return (navigator as Navigator & { wakeLock?: WakeLock }).wakeLock;
}

const visible = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'visible';

async function acquire(): Promise<void> {
  const wl = wakeLock();
  if (!wl) {
    state = reasons.size > 0 ? 'unsupported' : 'off';
    return;
  }
  if (reasons.size === 0 || lock || asking) return;
  // A hidden page is refused by every browser; it is asked again when it is shown.
  if (!visible()) return;
  asking = true;
  if (state !== 'kept') state = 'asking';
  try {
    const sentinel = await wl.request('screen');
    if (reasons.size === 0) {
      // Every reason ended while the browser was answering.
      void sentinel.release().catch(() => {});
      state = 'off';
      return;
    }
    lock = sentinel;
    state = 'kept';
    sentinel.addEventListener?.('release', () => {
      // Let go by the browser (the page was hidden) or by us. Asked again on the next showing.
      if (lock === sentinel) lock = null;
      if (reasons.size > 0) state = 'refused';
    });
  } catch {
    state = reasons.size > 0 ? 'refused' : 'off';
  } finally {
    asking = false;
  }
}

function onVisibility(): void {
  if (visible()) void acquire();
}

function listen(on: boolean): void {
  if (typeof document === 'undefined' || on === listening) return;
  listening = on;
  if (on) document.addEventListener('visibilitychange', onVisibility);
  else document.removeEventListener('visibilitychange', onVisibility);
}

function letGo(): void {
  listen(false);
  const l = lock;
  lock = null;
  state = 'off';
  if (l) void l.release().catch(() => {});
}

export const screenOn = {
  /** Whether this browser can keep a screen on at all. */
  get supported(): boolean {
    return wakeLock() !== undefined;
  },

  /** What the screen is doing about it now. */
  get state(): ScreenState {
    return state;
  },

  /**
   * Wants the screen kept on for `reason`, or no longer.
   *
   * Idempotent per reason: called from an effect on every change, it asks once and lets go once.
   */
  keep(reason: string, on: boolean): void {
    if (typeof document === 'undefined') return;
    if (on) {
      reasons.add(reason);
      listen(true);
      void acquire();
      return;
    }
    if (!reasons.delete(reason)) return;
    if (reasons.size === 0) letGo();
  }
};
