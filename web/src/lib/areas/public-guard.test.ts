/**
 * No mission area reaches the public site, checked against what would be served [mission-area.spec.md §1].
 *
 * An internal area exists on members' phones and as ciphertext elsewhere, and never in this repository,
 * which is public. This holds that structurally for the two places a file is served from: `static/`,
 * which is committed, and `build/`, which the deploy serves. It runs in the deploy's own test step, after
 * the build, so a deploy carrying an area fails there [verify:deploy].
 *
 * It looks for an area object by its shape (a `"format": "ein-area/…"` member, in any text file), and
 * for a street archive no `STREET_AREAS` entry names, so an area's map pack cannot be dropped into
 * `static/tiles/` and served beside the public boroughs. A sealed pack is opaque and cannot be told by
 * its bytes; the budget's rule that every file over 1 MB is named, with a reason, is what catches one.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { STREET_AREAS } from '$lib/map/tiles';

const WEB = fileURLToPath(new URL('../../../', import.meta.url));
const SERVED = ['static', 'build'].map((d) => join(WEB, d)).filter((d) => existsSync(d));
const AREA_OBJECT = /"format"\s*:\s*"ein-area\//;
const TEXT = /\.(json|geojson|html|txt|xml|csv|js|mjs|webmanifest|md)$/;

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

const served = () => SERVED.flatMap(walk);

describe('the public site holds no mission area', () => {
  it('serves no file holding an area object', () => {
    const found = served()
      .filter((f) => TEXT.test(f) && statSync(f).size < 64 * 1024 * 1024)
      .filter((f) => AREA_OBJECT.test(readFileSync(f, 'utf8')))
      .map((f) => relative(WEB, f));
    expect(found).toEqual([]);
  });

  it('serves no street archive but the public extracts it names', () => {
    const named = new Set(STREET_AREAS.map((a) => a.url));
    const archives = served()
      .filter((f) => f.endsWith('.pmtiles'))
      .map((f) => '/' + relative(join(WEB, f.startsWith(join(WEB, 'build')) ? 'build' : 'static'), f));
    expect(archives.filter((a) => !named.has(a))).toEqual([]);
  });

  it('would catch one: the shape it looks for is the shape an area has', () => {
    const area = readFileSync(fileURLToPath(new URL('../../../../packages/core/test/fixtures/areas/vectors.json', import.meta.url)), 'utf8');
    expect(AREA_OBJECT.test(area)).toBe(true);
  });
});
