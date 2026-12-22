/**
 * Which way this phone is facing, so Go's arrow can point where somebody is, in a crowd where a street
 * map is no use because the streets are shut.
 *
 * Read only while the map screen asks, and kept nowhere. On iOS it needs a tap to allow it; on a
 * laptop there is none, and the radar stays north up.
 */

/**
 * Degrees clockwise from north that the phone's top edge faces, from what the browser gave, or null
 * where it cannot say. Both readings are the device's, not the screen's: turned on its side, the top
 * edge is no longer the way the screen points [screenHeading].
 */
export function headingOf(e: { alpha?: number | null; absolute?: boolean; webkitCompassHeading?: number }): number | null {
  if (typeof e.webkitCompassHeading === 'number' && Number.isFinite(e.webkitCompassHeading)) return ((e.webkitCompassHeading % 360) + 360) % 360;
  if (e.absolute && typeof e.alpha === 'number' && Number.isFinite(e.alpha)) return (360 - e.alpha + 360) % 360;
  return null;
}

/**
 * How far the screen is turned from the phone's own upright, in degrees, as the browser counts it:
 * anticlockwise: a phone given a quarter turn that way, its top edge to the left, is 90. The standard
 * `screen.orientation.angle` where there is one, else the older `window.orientation` that iOS before
 * 16.4 has instead, else upright.
 */
export function screenAngle(w: { screen?: { orientation?: { angle?: number } }; orientation?: number }): number {
  const angle = w.screen?.orientation?.angle;
  if (typeof angle === 'number' && Number.isFinite(angle)) return angle;
  return typeof w.orientation === 'number' && Number.isFinite(w.orientation) ? w.orientation : 0;
}

/**
 * The way the screen's top faces, from the way the phone's top edge faces and how far the screen is
 * turned. Turned anticlockwise by 90, what the person sees as up is the phone's right edge, a quarter
 * turn clockwise of its top: so the screen's heading is the phone's plus the angle.
 *
 * Right only with the phone held near flat. Tilted upright, the reading needs the full tilt-compensated
 * formula from beta and gamma as well [W3C DeviceOrientation, worked example]; not done here.
 */
export function screenHeading(device: number, angle: number): number {
  return (((device + angle) % 360) + 360) % 360;
}

/**
 * The last of many values, applied once a frame: a compass fires faster than a screen draws, and every
 * reading past the one drawn is work for nothing on a slow phone.
 */
export function perFrame<T>(
  apply: (value: T) => void,
  frame: (run: () => void) => number = (run) => requestAnimationFrame(run),
  cancel: (id: number) => void = (id) => cancelAnimationFrame(id)
): { push(value: T): void; stop(): void } {
  let latest: T | undefined;
  let pending: number | null = null;
  return {
    push(value) {
      latest = value;
      pending ??= frame(() => {
        pending = null;
        apply(latest as T);
      });
    },
    stop() {
      if (pending !== null) cancel(pending);
      pending = null;
    }
  };
}

let heading = $state<number | null>(null);
let listening: ((e: Event) => void) | null = null;
let frames: { stop(): void } | null = null;
let kind: 'deviceorientationabsolute' | 'deviceorientation' | null = null;

export const compass = {
  get heading(): number | null {
    return heading;
  },
  /** Whether this browser can ever say. */
  get supported(): boolean {
    return typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;
  },

  /** Starts, from a tap where iOS needs one. Says whether it was allowed. */
  async start(): Promise<boolean> {
    if (!this.supported || listening) return listening !== null;
    const ask = (globalThis as unknown as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent?.requestPermission;
    if (typeof ask === 'function') {
      try {
        if ((await ask()) !== 'granted') return false;
      } catch {
        return false;
      }
    }
    // Once a frame, and turned to the screen as it is then: turning the phone onto its side is in the next reading.
    const drawn = perFrame<number>((device) => (heading = screenHeading(device, screenAngle(window))));
    frames = drawn;
    listening = (e: Event) => {
      const h = headingOf(e as unknown as { alpha?: number | null; absolute?: boolean; webkitCompassHeading?: number });
      if (h !== null) drawn.push(h);
    };
    kind = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
    window.addEventListener(kind, listening);
    return true;
  },

  stop(): void {
    if (listening && kind) window.removeEventListener(kind, listening);
    frames?.stop();
    frames = null;
    listening = null;
    kind = null;
    heading = null;
  }
};
