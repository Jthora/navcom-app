/**
 * The screen, kept on while a `Distress` is sending: asked for, asked for again each time the page
 * is shown, said when it cannot be, and let go when the sending stops. Browser objects are stood in
 * for; what is checked is when each is asked for and let go.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let requests = 0;
let releases = 0;
let refuse = false;
let visibility: 'visible' | 'hidden' = 'visible';
const listeners = new Map<string, () => void>();
/** The browser's side of each lock handed out: calling it is the browser letting go. */
let dropByBrowser: (() => void)[] = [];
let mod: typeof import('./screen-on.svelte');

function stubBrowser(withWakeLock: boolean) {
  vi.stubGlobal('document', {
    get visibilityState() {
      return visibility;
    },
    addEventListener: (t: string, f: () => void) => listeners.set(t, f),
    removeEventListener: (t: string) => listeners.delete(t)
  });
  vi.stubGlobal(
    'navigator',
    withWakeLock
      ? {
          wakeLock: {
            request: async () => {
              requests++;
              if (refuse) throw new Error('NotAllowedError');
              let onRelease: (() => void) | null = null;
              const sentinel = {
                release: async () => {
                  releases++;
                  onRelease?.();
                },
                addEventListener: (_t: string, f: () => void) => (onRelease = f)
              };
              dropByBrowser.push(() => onRelease?.());
              return sentinel;
            }
          }
        }
      : {}
  );
}

beforeEach(async () => {
  requests = 0;
  releases = 0;
  refuse = false;
  visibility = 'visible';
  listeners.clear();
  dropByBrowser = [];
  stubBrowser(true);
  vi.resetModules();
  mod = await import('./screen-on.svelte');
});

afterEach(() => {
  mod.screenOn.keep('distress', false);
  vi.unstubAllGlobals();
});

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('the screen, while a Distress is sending', () => {
  it('is asked to stay on, and says it is', async () => {
    expect(mod.screenOn.state).toBe('off');
    mod.screenOn.keep('distress', true);
    await settle();
    expect(requests).toBe(1);
    expect(mod.screenOn.state).toBe('kept');
  });

  it('asks once, however often the sending is said to be going', async () => {
    mod.screenOn.keep('distress', true);
    mod.screenOn.keep('distress', true);
    await settle();
    mod.screenOn.keep('distress', true);
    await settle();
    expect(requests).toBe(1);
  });

  it('is asked for again when the page is shown after the browser let it go', async () => {
    mod.screenOn.keep('distress', true);
    await settle();
    expect(listeners.has('visibilitychange')).toBe(true);

    // The phone was locked: the browser lets the lock go and the page is hidden.
    visibility = 'hidden';
    dropByBrowser.at(-1)!();
    listeners.get('visibilitychange')!();
    await settle();
    expect(requests, 'a hidden page is not asked for: every browser refuses it').toBe(1);
    expect(mod.screenOn.state).toBe('refused');

    // Unlocked: shown again, and asked again.
    visibility = 'visible';
    listeners.get('visibilitychange')!();
    await settle();
    expect(requests).toBe(2);
    expect(mod.screenOn.state).toBe('kept');
  });

  it('is let go when the sending stops, and stops listening for the page being shown', async () => {
    mod.screenOn.keep('distress', true);
    await settle();
    mod.screenOn.keep('distress', false);
    await settle();
    expect(releases).toBe(1);
    expect(mod.screenOn.state).toBe('off');
    expect(listeners.has('visibilitychange')).toBe(false);
  });

  it('is let go if the sending stopped while the browser was still answering', async () => {
    mod.screenOn.keep('distress', true);
    mod.screenOn.keep('distress', false);
    await settle();
    expect(requests).toBe(1);
    expect(releases).toBe(1);
    expect(mod.screenOn.state).toBe('off');
  });

  it('says so when the browser refuses, and asks again when the page is next shown', async () => {
    refuse = true;
    mod.screenOn.keep('distress', true);
    await settle();
    expect(mod.screenOn.state).toBe('refused');
    refuse = false;
    listeners.get('visibilitychange')!();
    await settle();
    expect(mod.screenOn.state).toBe('kept');
  });

  it('keeps it on for one reason while another lets go', async () => {
    mod.screenOn.keep('distress', true);
    mod.screenOn.keep('other', true);
    await settle();
    mod.screenOn.keep('other', false);
    await settle();
    expect(releases).toBe(0);
    expect(mod.screenOn.state).toBe('kept');
    mod.screenOn.keep('other', false);
    mod.screenOn.keep('distress', false);
    await settle();
    expect(releases).toBe(1);
  });
});

describe('a browser that cannot keep a screen on', () => {
  it('says so, rather than claiming it is kept', async () => {
    stubBrowser(false);
    vi.resetModules();
    mod = await import('./screen-on.svelte');
    expect(mod.screenOn.supported).toBe(false);
    mod.screenOn.keep('distress', true);
    await settle();
    expect(mod.screenOn.state).toBe('unsupported');
    mod.screenOn.keep('distress', false);
    expect(mod.screenOn.state).toBe('off');
  });
});
