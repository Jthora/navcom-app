/**
 * Where you are, once, for the second it takes to find what is near you.
 *
 * Deliberately not `$lib/terminal/position.svelte.ts` — that module is gated behind a
 * persisted `precision` preference (default `off`) tied to the operator sign-on/live-sharing
 * flow, so calling its `start()` here would silently no-op for a fresh visitor. This is a
 * one-shot fix, rounded before it is ever held in memory, discarded once the nearest region is
 * found, and **never sent anywhere** — no server, no watch, no peer. Denial or absence is a
 * normal, silent no-op, not an error state.
 */
import { snap } from '@navcom/core/position';
import type { ConsoleCentroid } from './types';

export interface Fix {
  lat: number;
  lon: number;
}

export function locateOnce(): Promise<Fix | null> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      // Rounded to the 500 m grid by core's plain `snap`, through its `./position` subpath, so the root takes
      // the lattice and nothing that sends [S3 decision memo §6.4]. Display only: never sent.
      (pos) => resolve(snap(pos.coords.latitude, pos.coords.longitude, 500)),
      () => resolve(null),
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 8_000 }
    );
  });
}

/**
 * A fix only where this site already holds the permission, and otherwise nothing, asked of nobody.
 *
 * For a page that places a visitor without their asking: the landing page did this with `locateOnce`
 * on every mount, and where the permission was not yet given that raised the browser's prompt — and
 * in the Android app the system's location dialog at launch — before anybody had pressed anything
 * (audit LC6). A prompt is for a press. Where the Permissions API is missing, or will not say, nothing
 * is asked either: a visitor never placed loses only a default, and a visitor prompted unasked loses
 * the reason to trust the next prompt.
 */
export async function locateIfAllowed(): Promise<Fix | null> {
  try {
    const permissions = typeof navigator === 'undefined' ? undefined : navigator.permissions;
    if (typeof permissions?.query !== 'function') return null;
    const status = await permissions.query({ name: 'geolocation' });
    if (status.state !== 'granted') return null;
  } catch {
    return null;
  }
  return locateOnce();
}

/** Equirectangular approximation — ample at city scale, the same reasoning as the seeder's. */
export function metresApart(a: Fix, b: Fix): number {
  const R = 6_371_000;
  const rad = Math.PI / 180;
  // Wrapped to [-180, 180): found in robustness audit. A raw longitude difference blows up
  // crossing the antimeridian -- two points 0.2 degrees apart at +/-179.9 computed as
  // ~40,000km instead of ~22km. Latent everywhere every current region is (nowhere near the
  // dateline), not live -- cheap to close regardless.
  const dLon = ((b.lon - a.lon + 540) % 360) - 180;
  const x = dLon * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * R;
}

/** The nearest region that actually has records — an empty seeded region should never win. */
export function nearest(fix: Fix, centroids: ConsoleCentroid[]): ConsoleCentroid | null {
  let best: ConsoleCentroid | null = null;
  let bestDist = Infinity;
  for (const c of centroids) {
    const d = metresApart(fix, c);
    if (d < bestDist) {
      best = c;
      bestDist = d;
    }
  }
  return best;
}
