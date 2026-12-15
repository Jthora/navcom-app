/**
 * Distances within a mission area, worked out on the phone: how far a place is from the border line as
 * its source draws it, and which crossings are nearest.
 *
 * **Never which side.** A drawn border is a source's drawing, and a readout here names that source and
 * a distance, never a country [map.md §3]. Flat-earth arithmetic around the point asked about: within
 * a few hundred kilometres it is off by well under a percent, far finer than any border line drawn.
 */
import { featuresOf, type MissionArea } from '@navcom/core/areas';

type P = { lat: number; lon: number };
const R = 6_371_008.8;

/** `q` in metres east and north of `p`. */
function local(p: P, q: [number, number]): [number, number] {
  const k = Math.cos((p.lat * Math.PI) / 180);
  return [(((q[0] - p.lon) * Math.PI) / 180) * R * k, (((q[1] - p.lat) * Math.PI) / 180) * R];
}

function toSegment(x: [number, number], a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((x[0] - a[0]) * dx + (x[1] - a[1]) * dy) / len));
  return Math.hypot(x[0] - (a[0] + t * dx), x[1] - (a[1] + t * dy));
}

/** Metres from `p` to the nearest border line in the area, with the source that drew it; null with none. */
export function fromBorder(area: MissionArea, p: P): { metres: number; credit: string } | null {
  let best: { metres: number; source: string } | null = null;
  for (const f of featuresOf(area, 'border')) {
    const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [];
    for (const line of lines) {
      for (let i = 1; i < line.length; i++) {
        const d = toSegment([0, 0], local(p, line[i - 1]!), local(p, line[i]!));
        if (!best || d < best.metres) best = { metres: d, source: f.properties.source };
      }
    }
  }
  if (!best) return null;
  const credit = area.area.sources.find((s) => s.id === best!.source)?.credit ?? best.source;
  return { metres: best.metres, credit };
}

/** The crossings nearest `p`, nearest first. */
export function nearestCrossings(area: MissionArea, p: P, n = 3): { id: string | undefined; names: Record<string, string>; metres: number; modes: string[]; link: string | undefined }[] {
  return featuresOf(area, 'crossing')
    .map((f) => {
      const c = f.geometry.type === 'Point' ? f.geometry.coordinates : ([p.lon, p.lat] as [number, number]);
      const [x, y] = local(p, c);
      return { id: f.id, names: f.properties.names ?? {}, metres: Math.hypot(x, y), modes: f.properties.modes ?? [], link: f.properties.link };
    })
    .sort((a, b) => a.metres - b.metres)
    .slice(0, n);
}

/** Whether `p` is inside a box, west, south, east, north. */
export const within = (p: P, b: readonly [number, number, number, number]): boolean => p.lon >= b[0] && p.lon <= b[2] && p.lat >= b[1] && p.lat <= b[3];

/** The middle of a box, where the map opens on an area with nobody on it yet. */
export const middleOf = (b: readonly [number, number, number, number]): P => ({ lat: (b[1] + b[3]) / 2, lon: (b[0] + b[2]) / 2 });
