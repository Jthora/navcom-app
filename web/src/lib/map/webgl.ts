/**
 * Whether this phone can draw the street map at all, asked once.
 *
 * MapLibre 6 draws with WebGL2 and nothing else. The map screen asked for WebGL 1, so a phone with
 * only that passed, failed inside the engine, was taken for one with no signal, and swung between the
 * streets and the radar every 30 seconds (audit LF7); and it was offered tens of megabytes of streets
 * to save that it could never draw (M10). The probe's own context is given back at once: a phone holds
 * only a handful, and one kept by a probe is one the map does not get. The answer does not change
 * while the page is open, so it is worked out once.
 */

/** As much of a canvas as the probe touches. */
export interface ProbeCanvas {
  getContext(kind: 'webgl2'): unknown;
}

/** Whether a WebGL2 context can be made, giving it back if it can. */
export function probeWebGL2(make: () => ProbeCanvas): boolean {
  let gl: { getExtension?(name: string): { loseContext?(): void } | null } | null;
  try {
    gl = make().getContext('webgl2') as typeof gl;
  } catch {
    return false;
  }
  if (!gl) return false;
  try {
    gl.getExtension?.('WEBGL_lose_context')?.loseContext?.();
  } catch {
    /* made, so it can draw; given back or not */
  }
  return true;
}

let known: boolean | null = null;

/** Whether the street map can be drawn on this phone: probed the first time it is asked, and kept. */
export function canDrawStreets(make: () => ProbeCanvas = () => document.createElement('canvas')): boolean {
  if (known === null) known = probeWebGL2(make);
  return known;
}
