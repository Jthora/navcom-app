import { beforeEach, describe, expect, it, vi } from 'vitest';

/** A canvas that makes the contexts in `has`, each with a way to give it back that is counted. */
function canvas(has: string[], opts: { throws?: boolean; noLose?: boolean } = {}) {
  const lost = vi.fn();
  const asked: string[] = [];
  const make = vi.fn(() => ({
    getContext(kind: string) {
      asked.push(kind);
      if (opts.throws) throw new Error('blocked');
      if (!has.includes(kind)) return null;
      return { getExtension: (name: string) => (name === 'WEBGL_lose_context' && !opts.noLose ? { loseContext: lost } : null) };
    }
  }));
  return { make, lost, asked };
}

describe('whether this phone can draw the street map (LF7)', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('asks for WebGL2, which MapLibre 6 needs, and a phone with only WebGL 1 cannot draw them', async () => {
    const { probeWebGL2 } = await import('./webgl');
    const v1 = canvas(['webgl']);
    expect(probeWebGL2(v1.make)).toBe(false);
    expect(v1.asked).toEqual(['webgl2']);
    expect(probeWebGL2(canvas(['webgl', 'webgl2']).make)).toBe(true);
  });

  it('gives the probe’s context back at once, so the map is not short one', async () => {
    const { probeWebGL2 } = await import('./webgl');
    const c = canvas(['webgl2']);
    expect(probeWebGL2(c.make)).toBe(true);
    expect(c.lost).toHaveBeenCalledTimes(1);
    // Without the extension to give it back with, it can still draw.
    expect(probeWebGL2(canvas(['webgl2'], { noLose: true }).make)).toBe(true);
  });

  it('reads a canvas that throws as one that cannot draw', async () => {
    const { probeWebGL2 } = await import('./webgl');
    expect(probeWebGL2(canvas(['webgl2'], { throws: true }).make)).toBe(false);
  });

  it('probes once, and keeps the answer', async () => {
    const { canDrawStreets } = await import('./webgl');
    const c = canvas(['webgl2']);
    expect(canDrawStreets(c.make)).toBe(true);
    expect(canDrawStreets(c.make)).toBe(true);
    // A second canvas is never made, so no second context is ever taken.
    expect(canDrawStreets(canvas([]).make)).toBe(true);
    expect(c.make).toHaveBeenCalledTimes(1);
    expect(c.lost).toHaveBeenCalledTimes(1);
  });
});
