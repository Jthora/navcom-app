import { expect, test, type Page } from '@playwright/test';
import { blankDevice, open } from './device';

/**
 * The landing page places a visitor only where the location permission is already held (audit LC6).
 *
 * It called `locateOnce()` on every mount, so wherever the permission had not been given yet, opening
 * the site raised the browser's location prompt — and in the Android app the system's dialog at launch
 * — before anybody had pressed anything. A prompt is for a press [position-once.ts locateIfAllowed].
 *
 * The permission's state and the location calls are both stood in for before the page loads, so the
 * spec reads what the page asked for, not what a browser happened to answer; and the granted case runs
 * the same spy, so a page that has stopped asking for good does not pass the first case by accident.
 */
async function spyOnLocation(page: Page, state: PermissionState): Promise<void> {
  await page.addInitScript((state: PermissionState) => {
    const w = window as unknown as { __located: string[] };
    w.__located = [];
    const real = navigator.permissions?.query?.bind(navigator.permissions);
    const status = { state, name: 'geolocation', onchange: null, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false };
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: {
        query: (d: PermissionDescriptor) =>
          d?.name === 'geolocation' ? Promise.resolve(status) : real ? real(d) : Promise.reject(new TypeError('no permissions here'))
      }
    });
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (_ok: unknown, err?: (e: unknown) => void) => {
          w.__located.push('getCurrentPosition');
          err?.({ code: 1, message: 'the spec answers no' });
        },
        watchPosition: (_ok: unknown, err?: (e: unknown) => void) => {
          w.__located.push('watchPosition');
          err?.({ code: 1, message: 'the spec answers no' });
          return 0;
        },
        clearWatch: () => {}
      }
    });
  }, state);
}

const located = (page: Page) => page.evaluate(() => (window as unknown as { __located: string[] }).__located);

test.describe('the landing page asks for no location nobody pressed for', () => {
  test('with the permission not yet given, opening the site asks the phone for nothing', async ({ page }) => {
    await spyOnLocation(page, 'prompt');
    await blankDevice(page);
    await open(page, '/');
    await expect(page.locator('[data-find-open]')).toBeVisible({ timeout: 10_000 });
    // Long enough for the mount's own work, the fix included, to have been started.
    await page.waitForTimeout(1_500);
    expect(await located(page)).toEqual([]);
  });

  test('with the permission refused, the same', async ({ page }) => {
    await spyOnLocation(page, 'denied');
    await blankDevice(page);
    await open(page, '/');
    await expect(page.locator('[data-find-open]')).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(1_500);
    expect(await located(page)).toEqual([]);
  });

  test('with the permission already held, it still places the visitor', async ({ page }) => {
    await spyOnLocation(page, 'granted');
    await blankDevice(page);
    await open(page, '/');
    await expect.poll(() => located(page), { timeout: 10_000 }).toContain('getCurrentPosition');
  });
});
