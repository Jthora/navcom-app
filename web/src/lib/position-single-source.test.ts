/**
 * One number for a degree, and one place that rounds a position [S3 decision memo §2.1, A9; E §2.8].
 *
 * The constant `111_320` sat in six source files, and the rounding in two (the terminal's `coarsen` and
 * the root's copy of it): a change to one and not the others is a grid that disagrees with itself, or a
 * ring drawn to another metre than the cell it rings. Both now live in `packages/core` alone.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const SOURCE = /\.(ts|js|mjs|svelte)$/;
const TEST = /(\.test\.|\.spec\.|\.typecheck\.|\/test\/|\/tests\/|\/e2e\/|\/fakes)/;

function* files(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === 'build' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (SOURCE.test(name)) yield path;
  }
}

const sources = [...files(join(ROOT, 'packages')), ...files(join(ROOT, 'web/src'))]
  .map((path) => relative(ROOT, path))
  .filter((path) => !TEST.test(path));

describe('the position code, from one source', () => {
  it('has the metres in a degree written once, as core’s METRES_PER_DEGREE', () => {
    const sites = sources.flatMap((path) => {
      const text = readFileSync(join(ROOT, path), 'utf8');
      return [...text.matchAll(/\b111_?320\b/g)].map(() => path);
    });
    expect(sites).toEqual(['packages/core/src/position/lattice.ts']);
  });

  it('defines coarsen, snap, forSend, gridFor and ROUGH_GRIDS in packages/core only', () => {
    // Declared at the top of a module, exported or not: a local called `snap` that holds a snapshot is not one.
    const defined = sources.filter((path) =>
      /^(export\s+)?(function\s+(coarsen|snap|forSend|gridFor)\b|(const|let|var)\s+(coarsen|snap|forSend|gridFor|ROUGH_GRIDS)\b)/m.test(
        readFileSync(join(ROOT, path), 'utf8')
      )
    );
    expect(defined.sort()).toEqual(['packages/core/src/position/fix.ts', 'packages/core/src/position/lattice.ts']);
  });
});
