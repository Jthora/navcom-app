/** The shim to the app's plugins: nothing on the web, the plugin inside the app. */
import { afterEach, describe, expect, it } from 'vitest';
import { inApp, nativePlugin } from './bridge';

const g = globalThis as Record<string, unknown>;

afterEach(() => {
  delete g.window;
});

describe('the app bridge', () => {
  it('is nothing on the web: no window, or no Capacitor on it', () => {
    expect(nativePlugin('NavcomSharing')).toBeNull();
    g.window = {};
    expect(nativePlugin('NavcomSharing')).toBeNull();
    expect(inApp()).toBe(false);
  });

  it('is nothing where Capacitor says this is not the app', () => {
    g.window = { Capacitor: { isNativePlatform: () => false, isPluginAvailable: () => true, Plugins: { NavcomSharing: {} } } };
    expect(nativePlugin('NavcomSharing')).toBeNull();
  });

  it('is nothing for a plugin an older app does not carry', () => {
    g.window = { Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android', isPluginAvailable: () => false, Plugins: {} } };
    expect(nativePlugin('NavcomSharing')).toBeNull();
    expect(inApp()).toBe(true);
  });

  it('is the plugin inside the app', () => {
    const plugin = { status: () => Promise.resolve({}) };
    g.window = {
      Capacitor: {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
        isPluginAvailable: (n: string) => n === 'NavcomSharing',
        Plugins: { NavcomSharing: plugin }
      }
    };
    expect(nativePlugin('NavcomSharing')).toBe(plugin);
  });
});
