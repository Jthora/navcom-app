/**
 * The street map's colours, read where the terminal declares them (map audit RC40, 10 F1).
 *
 * The page is stood in for by an element tree built the way the terminal's layout nests it, with each
 * custom property resolved as a browser resolves one: declared by the rules of the real `tokens.css` that
 * match an element, and otherwise inherited from its parent. So what is checked is which element the
 * colours are read from, against where the stylesheet actually puts them, in both signatures.
 */
import { readFileSync } from 'node:fs';
import { parse, type HTMLElement } from 'node-html-parser';
import { describe, expect, it } from 'vitest';
import { blipLayers, readColours, repaint, TOKENS, type BlipColours } from './blip-layers';
import { areaLayers } from './area-layers';

const CSS = readFileSync(new URL('../terminal/tokens.css', import.meta.url), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  // Only top-level rules declare tokens; a media query's own rules do not.
  .replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
/** Each rule's selectors and the tokens it declares, in source order. */
const RULES = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selectors, body]) => ({
  selectors: selectors!.split(',').map((s) => s.trim().replace(/:root/g, 'html')),
  tokens: new Map([...body!.matchAll(/(--t-[\w-]+)\s*:\s*([^;]+);/g)].map(([, k, v]) => [k!, v!.trim()]))
}));

/** The terminal's nesting, from the document down to the box MapLibre draws in [routes/terminal/+layout.svelte]. */
function page(signature: 'standard' | 'low'): { root: HTMLElement; html: Element; box: Element } {
  const root = parse(
    `<html data-signature="${signature}"><body><div class="terminal"><main><div class="streets"><div data-box></div></div></main></div></body></html>`
  );
  // Stood in for DOM elements: the reader asks its style function about them and nothing else.
  return { root, html: root.querySelector('html') as unknown as Element, box: root.querySelector('[data-box]') as unknown as Element };
}

/**
 * A computed style as a browser gives one for custom properties: the last rule in the sheet matching the
 * element that declares it (each later rule here is also the more specific), else the parent's.
 */
function styleIn(root: HTMLElement) {
  const declared = (el: HTMLElement, token: string): string | undefined => {
    let value: string | undefined;
    for (const rule of RULES)
      if (rule.tokens.has(token) && rule.selectors.some((s) => root.querySelectorAll(s).includes(el))) value = rule.tokens.get(token);
    return value;
  };
  return (el: Element) => ({
    getPropertyValue(token: string): string {
      for (let at: HTMLElement | null = el as unknown as HTMLElement; at && at.tagName; at = at.parentNode) {
        const v = declared(at, token);
        if (v !== undefined) return ` ${v}`;
      }
      return '';
    }
  });
}

const FALLBACK = Object.fromEntries(Object.entries(TOKENS).map(([k, [, fallback]]) => [k, fallback])) as unknown as BlipColours;
/** What `tokens.css` declares for a token under a selector, read from the file rather than written here again. */
const declaredBy = (selector: string, token: string) => RULES.find((r) => r.selectors.includes(selector) && r.tokens.has(token))?.tokens.get(token);

describe('the street map’s colours (map audit RC40)', () => {
  it('are the terminal’s own, read from the box the map is drawn in, in either signature', () => {
    for (const [signature, terminal, root] of [
      ['standard', '.terminal', 'html'],
      ['low', "html[data-signature='low'] .terminal", "html[data-signature='low']"]
    ] as const) {
      const { root: doc, box } = page(signature);
      const got = readColours(box, styleIn(doc));
      for (const [key, [token, fallback]] of Object.entries(TOKENS)) {
        const want = key === 'ground' ? declaredBy(root, token) : declaredBy(terminal, token);
        expect(want, `${signature} ${token} is declared`).toBeDefined();
        expect(got[key as keyof BlipColours], `${signature} ${token}`).toBe(want);
        expect(got[key as keyof BlipColours], `${signature} ${token} is not its fallback`).not.toBe(fallback);
      }
    }
  });

  it('are not read from the document, which carries only the ground', () => {
    // Why the element matters: what the streets read until this, every colour but one its fallback.
    const { root: doc, html } = page('low');
    const got = readColours(html, styleIn(doc));
    expect(got.ground).toBe(declaredBy("html[data-signature='low']", '--t-ground'));
    expect({ ...got, ground: FALLBACK.ground }).toEqual(FALLBACK);
    // And the streets read the map's own box, and again when the signature changes.
    const streets = readFileSync(new URL('../grid/layers/streets.ts', import.meta.url), 'utf8');
    expect(streets).toMatch(/readColours\(container\)/);
    expect(streets).not.toMatch(/getComputedStyle\(document\.documentElement\)/);
    expect(streets).toMatch(/observe\(document\.documentElement, \{ attributes: true, attributeFilter: \['data-signature'\] \}\)/);
  });

  it('draw nothing near white in Low signature, and the alarm in the alarm’s own red', () => {
    const { root: doc, box } = page('low');
    const low = readColours(box, styleIn(doc));
    for (const [key, hex] of Object.entries(low)) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      expect(Math.min(r!, g!, b!), `${key} ${hex}`).toBeLessThan(0x80);
    }
    expect(low.alarm).toBe(declaredBy("html[data-signature='low'] .terminal", '--t-alarm'));
  });

  it('are painted again, on the blips, their names and the area, when read again', () => {
    const read = (signature: 'standard' | 'low') => {
      const { root, box } = page(signature);
      return readColours(box, styleIn(root));
    };
    const [standard, low] = [read('standard'), read('low')];
    expect(low.alarm).not.toBe(standard.alarm);
    const layers = [...areaLayers(low, 'Noto Sans Medium'), ...blipLayers(low, 'Noto Sans Medium')];
    // OpenFreeMap's, before its style has loaded: one layer the map does not have yet is left alone.
    const has = new Set(layers.map((l) => l.id).filter((id) => id !== 'trail'));
    const set: [string, string, unknown][] = [];
    repaint({ getLayer: ((id: string) => (has.has(id) ? { id } : undefined)) as never, setPaintProperty: ((id: string, k: string, v: unknown) => void set.push([id, k, v])) as never }, layers);
    const value = (id: string, k: string) => set.find(([i, p]) => i === id && p === k)?.[2];
    expect(value('blip-label', 'text-color')).toBe(low.ink);
    expect(value('blip-label', 'text-halo-color')).toBe(low.ground);
    expect(value('alarm', 'circle-stroke-color')).toBe(low.alarm);
    expect(JSON.stringify(value('blip', 'circle-color'))).toContain(low.alarm);
    expect(JSON.stringify(value('blip', 'circle-color'))).not.toContain(standard.alarm);
    expect(set.some(([id]) => id === 'trail')).toBe(false);
    expect(set.some(([id]) => id.startsWith('area-'))).toBe(true);
  });
});
