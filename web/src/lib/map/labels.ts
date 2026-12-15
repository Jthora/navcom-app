/**
 * Place names on the street map: the local name first, the English one beneath it where it differs
 * (the operator, 15 Dec 2026, map decision 29: "place names show local first, English beneath").
 *
 * The road signs are in the local language, so the name a person can match against a sign is the one
 * on top. The Protomaps style puts English first and the local name second only when the local name is
 * in another script, so a street in a Latin-script language with an English name showed no local name
 * at all. This rewrites each label that reads a language-dependent name; house numbers, shields and
 * one-way arrows are left as they are.
 *
 * The letters it needs (ș and ț in 512-767, Cyrillic in 1024-1279) are drawn from glyph ranges served
 * with the map from navcom.app, like every other label glyph here: map data the engine fetches when the
 * map opens, kept by the service worker, never a webfont, so nothing on any screen reflows while it
 * loads [CLAUDE.md P8].
 */
import type { LayerSpecification } from 'maplibre-gl';

/** The local name; beneath it, smaller, the English one where the feature has one and it differs. */
export const LOCAL_FIRST = [
  'case',
  ['all', ['has', 'name'], ['has', 'name:en'], ['!=', ['get', 'name'], ['get', 'name:en']]],
  ['format', ['get', 'name'], {}, '\n', {}, ['get', 'name:en'], { 'font-scale': 0.85 }],
  ['coalesce', ['get', 'name'], ['get', 'name:en'], '']
] as const;

const readsName = (x: unknown): boolean => JSON.stringify(x ?? null).includes('"name:en"');

/** The same layers, each language-dependent label rewritten to name the place locally first. */
export function localFirst(layers: readonly LayerSpecification[]): LayerSpecification[] {
  return layers.map((l) => {
    if (l.type !== 'symbol' || !l.layout || !readsName(l.layout['text-field'])) return l;
    const field = l.layout['text-field'] as unknown;
    // A region is its short code when far out, then its name: keep the step, change the name.
    const step = Array.isArray(field) && field[0] === 'step' && field.length === 5 && !readsName(field[2]) ? field : null;
    const text = step ? ['step', step[1], step[2], step[3], LOCAL_FIRST] : LOCAL_FIRST;
    return { ...l, layout: { ...l.layout, 'text-field': text as never } } as LayerSpecification;
  });
}
