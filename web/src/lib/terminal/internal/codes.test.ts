/**
 * The codes a holder shows from the private team panel: a member's one-time link, and Raise's hand-off
 * for the liaison. The library draws black squares on nothing, so on the night screen they sat on
 * near-black and no phone could read them (tutorial capture, 2026-12-15). Read from the compiled
 * component, which is what the browser gets: each code sits on a white ground of its own, with a quiet
 * zone of four modules drawn into it.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compile } from 'svelte/compiler';
import { describe, expect, it } from 'vitest';

const source = readFileSync(fileURLToPath(new URL('../../components/watch/InternalMission.svelte', import.meta.url)), 'utf8');
const css = compile(source, { generate: 'client', filename: 'InternalMission.svelte' }).css?.code ?? '';

describe('the codes on the private team panel', () => {
  it('sit on a white ground of their own', () => {
    const ground = css.match(/(?:^|\n)\s*\.qr\.svelte-[a-z0-9]+\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(ground).toMatch(/background:\s*#fff\b/);
    expect(source).toMatch(/<div class="qr"[^>]*data-im-link-qr>\{@html made\.qr\}<\/div>/);
    expect(source).toMatch(/<div class="qr long"[^>]*>\{@html raised\.qr\}<\/div>/);
  });

  it('are drawn with a quiet zone of four modules', () => {
    const borders = [...source.matchAll(/encodeQR\([^)]*border:\s*(\d+)/g)].map((m) => Number(m[1]));
    expect(borders).toHaveLength(2);
    for (const b of borders) expect(b).toBeGreaterThanOrEqual(4);
  });

  it('draws the long hand-off as large as the backup code, so its squares can be read', () => {
    expect(css).toMatch(/\.qr\.long\.svelte-[a-z0-9]+ svg\s*\{[^}]*width:\s*min\(86vw, 26rem\)/);
  });
});
