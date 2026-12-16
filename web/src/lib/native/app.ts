/**
 * The installed Android app's code for the page, as one entry: what the terminal layout and Status load,
 * by `import()` behind a check for the app, and nothing on the web ever fetches. One entry, so the build
 * budget charges it to a line of its own, `android-app`, never to Deferred [`scripts/lib/budget.mjs`].
 */
import { nativeSharing } from './native-sharing.svelte';
import { usePackStore } from './pack-store';

export { default as NativeSharing } from './NativeSharing.svelte';
export { nativeSharing };

/** Once per page, inside the app: a team's map pack kept in the app's storage, and sharing heard. */
export async function startApp(): Promise<void> {
  usePackStore();
  await nativeSharing.init();
}
