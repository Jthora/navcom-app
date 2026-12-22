import { afterEach, describe, expect, it, vi } from 'vitest';
import { locateIfAllowed, nearest } from './position-once';
import type { ConsoleCentroid } from './types';

const c = (region: string, lat: number, lon: number): ConsoleCentroid => ({
  region, name: region, lat, lon
});

describe('nearest region — never sent anywhere, computed once on this device', () => {
  it('picks the closer of two candidates', () => {
    const centroids = [c('far', 40, -100), c('near', 38.6, -90.2)];
    // St. Louis-ish fix
    expect(nearest({ lat: 38.63, lon: -90.2 }, centroids)?.region).toBe('near');
  });

  it('returns null when there are no candidates at all', () => {
    expect(nearest({ lat: 0, lon: 0 }, [])).toBeNull();
  });

  it('returns the only candidate when there is exactly one', () => {
    const centroids = [c('only', 10, 10)];
    expect(nearest({ lat: 50, lon: 50 }, centroids)?.region).toBe('only');
  });

  it('picks a genuinely close region across the antimeridian over a merely far one (found in robustness audit)', () => {
    // A raw longitude difference used to make a region a few km away, on the other side of
    // +/-180, compute as roughly the earth's circumference away -- so a candidate that was
    // actually thousands of km off could win by comparison. Latent today (no current region
    // is near the dateline), cheap to close.
    const centroids = [c('across-the-line', 0, 179.95), c('actually-far', 0, 0)];
    expect(nearest({ lat: 0, lon: -179.95 }, centroids)?.region).toBe('across-the-line');
  });
});

describe('placing a visitor without their asking (LC6)', () => {
  /** A phone whose location permission reads `state`, and which counts every time it is asked for a fix. */
  function phone(permissions: unknown) {
    const getCurrentPosition = vi.fn((ok: (p: { coords: { latitude: number; longitude: number } }) => void) =>
      ok({ coords: { latitude: 40.7506, longitude: -73.9935 } })
    );
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition, watchPosition: vi.fn() }, permissions });
    return getCurrentPosition;
  }
  const reads = (state: string) => ({ query: vi.fn(async () => ({ state })) });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('takes a fix where the permission is already held, rounded as ever', async () => {
    const asked = phone(reads('granted'));
    const fix = await locateIfAllowed();
    expect(asked).toHaveBeenCalledTimes(1);
    expect(fix).not.toBeNull();
    expect(Math.abs(fix!.lat - 40.7506)).toBeLessThan(0.005);
  });

  it('asks nothing where the browser would have to prompt, or was told no', async () => {
    for (const state of ['prompt', 'denied']) {
      const asked = phone(reads(state));
      expect(await locateIfAllowed(), state).toBeNull();
      expect(asked, state).not.toHaveBeenCalled();
    }
  });

  it('asks nothing where the Permissions API is missing, throws, or will not answer', async () => {
    const throwing = { query: vi.fn(() => { throw new TypeError("'geolocation' is not a valid permission name"); }) };
    const refusing = { query: vi.fn(async () => Promise.reject(new Error('no'))) };
    for (const [why, permissions] of [['missing', undefined], ['no query', {}], ['throws', throwing], ['rejects', refusing]] as const) {
      const asked = phone(permissions);
      expect(await locateIfAllowed(), why).toBeNull();
      expect(asked, why).not.toHaveBeenCalled();
    }
  });
});
