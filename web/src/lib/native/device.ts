/**
 * The app's `NavcomDevice` plugin: the device's side of a panic wipe and a burn, and the Distress tile's
 * one-tap add [`apps/android/.../device/NavcomDevicePlugin.java`].
 *
 * The page's own wipe and burn are complete on their own and always run first. These reach what the
 * page cannot: the sharing service and files the app keeps outside the page.
 */
import { nativePlugin } from './bridge';
import type { Wiped } from '$lib/terminal/storage';

export interface DevicePlugin {
  /** Ends sharing and deletes the app's Wipeable folder. Nothing else [invariant 5]. */
  wipe(): Promise<{ removed: number }>;
  /** Everything: Android clears all of the app's data, which ends the app. */
  burn(): Promise<void>;
  addDistressTile(): Promise<{ result: 'added' | 'already' | 'declined' | 'unsupported' }>;
}

export const devicePlugin = (): DevicePlugin | null => nativePlugin<DevicePlugin>('NavcomDevice');

/**
 * Told of a wipe or a burn after the page's own storage is gone [`storage.ts` `onWipe`]: the device's
 * side follows. A burn's goes last of all, since it ends the app.
 */
export function followWipe(what: Wiped, device: DevicePlugin | null = devicePlugin()): Promise<unknown> | null {
  if (!device) return null;
  const done = what === 'burn' ? device.burn() : device.wipe();
  return done.catch(() => {
    // The page's own wipe has already happened; what the device side could not reach, the next
    // open of the app finds and stops [native-sharing.svelte.ts `init`].
  });
}
