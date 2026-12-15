/**
 * The app's `NavcomSharing` plugin, as the page sees it [`apps/android/.../sharing/NavcomSharingPlugin.java`].
 *
 * Where you are, to your watch, every interval with the screen off. The plugin takes the fix; the page
 * rounds it as the person chose, seals it and sends it, as it sends every other fix. No key and no sealing
 * ever crosses into the app's Java.
 *
 * Times are unix seconds, as the protocol's are.
 */
import { nativePlugin, type Listening } from './bridge';

export type SharingPermission = 'precise' | 'approximate' | 'denied' | 'ask';

/** Why sharing ended. */
export type StoppedWhy = 'member' | 'stood-down' | 'wipe' | 'permission' | 'restart' | 'system';

/** How the last attempt went. */
export type SharingOutcome = 'sent' | 'failed' | 'no-fix' | 'location-off' | 'waiting' | 'unchanged';

export interface SharingStatus {
  available: true;
  running: boolean;
  /** Minutes between fixes while running, else null. */
  cadenceMin: number | null;
  precision: 'coarse' | 'exact';
  /** When the next check-in falls due, where the page said and it has not passed. */
  nextDueAt: number | null;
  /** When the next fix is taken. */
  nextTickAt: number | null;
  lastOutcome: SharingOutcome | null;
  lastOutcomeAt: number | null;
  lastSentAt: number | null;
  stoppedAt: number | null;
  stoppedBy: StoppedWhy | null;
  location: SharingPermission;
  notifications: 'granted' | 'denied' | 'ask';
  /** False where somebody took exact alarms away: fixes may come a few minutes late. */
  exactAlarms: boolean;
  batteryUnrestricted: boolean;
  /** `Build.MANUFACTURER`, lower-case, for the battery help shown. */
  maker: string;
  /** The shortest gap this build allows: 15, or 1 in a debug build. */
  minMinutes: number;
  /** A debug build's short test gap set over adb, else 0. */
  testMinutes: number;
}

export interface NativeFix {
  lat: number;
  lon: number;
  accuracy_m: number;
  /** When the phone took it, never when it was sent. */
  at: number;
  /** No fresh fix came in time: this is the last one the phone had, with its own time. */
  kept: boolean;
  /** The person allowed Android only an approximate location: never rounded finer than it is. */
  approximate: boolean;
}

export interface Tick {
  tickId: string;
  /** When the phone woke for it. */
  at: number;
  fix: NativeFix | null;
}

export interface SharingPlugin {
  status(): Promise<SharingStatus>;
  /** Only from a tap handler: the app refuses unless NavCom is the screen showing. */
  start(o: { cadenceMin: number; precision: 'coarse' | 'exact'; nextDueAt: number }): Promise<SharingStatus>;
  stop(o?: { why?: 'member' | 'stood-down' }): Promise<SharingStatus>;
  /** A check-in moved the due time; the next fix follows it. */
  setNextDue(o: { nextDueAt: number }): Promise<void>;
  /** The page sent, or could not send, the tick's fix. */
  tickDone(o: { tickId: string; sent: boolean }): Promise<void>;
  /** The fix still waiting for a page, if one came while none was listening. */
  takePending(): Promise<{ tick: Tick | null }>;
  /** Android's own one-question dialog: run unrestricted by battery saving. */
  askUnrestrictedBattery(): Promise<SharingStatus>;
  openAppSettings(o?: { which?: 'app' | 'links' }): Promise<void>;
  addListener(e: 'tick', cb: (t: Tick) => void): Listening;
  addListener(e: 'checkIn', cb: (c: { at: number }) => void): Listening;
  addListener(e: 'stopped', cb: (s: { at: number; why: StoppedWhy }) => void): Listening;
}

export const sharingPlugin = (): SharingPlugin | null => nativePlugin<SharingPlugin>('NavcomSharing');
