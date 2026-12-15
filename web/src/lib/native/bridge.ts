/**
 * The installed Android app's plugins, reached without a dependency: the `window.Capacitor` object the
 * app's own native bridge puts on every page it serves (`@capacitor/android` 8.5.3, `native-bridge.js`:
 * `isNativePlatform`, `isPluginAvailable`, and each plugin under `Plugins` with its methods and
 * `addListener`).
 *
 * On the web there is no such object, and every caller treats `null` as *not here*. Nothing on the web
 * changes because this file exists: it is only ever imported behind a check, in a chunk of its own
 * [`routes/terminal/+layout.svelte`].
 */

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  isPluginAvailable?: (name: string) => boolean;
  getPlatform?: () => string;
  Plugins?: Record<string, unknown>;
}

function capacitor(): CapacitorGlobal | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  return cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform() ? cap : null;
}

/** Inside the installed app, on a page it serves. */
export function inApp(): boolean {
  return capacitor()?.getPlatform?.() === 'android';
}

/** A plugin the app carries, or null on the web and in an app too old to carry it. */
export function nativePlugin<T>(name: string): T | null {
  const cap = capacitor();
  if (!cap || !cap.isPluginAvailable?.(name)) return null;
  return (cap.Plugins?.[name] as T | undefined) ?? null;
}

/** A listener's handle, as Capacitor returns it: synchronously from the injected plugin object. */
export interface Listening {
  remove(): Promise<void> | void;
}
