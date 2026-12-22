/**
 * The radar, rendered as the server renders it, with its own sheet read against the markup.
 *
 * What is checked is the cascade a browser would apply: every rule in `Radar.svelte`'s style block is
 * matched against the rendered marks, so a rule added tomorrow that fades or restyles a Distress fails
 * here by its selector, without a browser. State pseudo-classes (`:focus-visible`, `:hover`) are taken
 * as holding, which is the worst case.
 */
import { readFileSync } from 'node:fs';
import { parse, type HTMLElement } from 'node-html-parser';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import Radar from './Radar.svelte';
import { BLIP_AGING_SECONDS, BLIP_STALE_SECONDS, type Blip } from '$lib/map/blips';
import { hitRadius, RADAR_UNMEASURED_PX, TARGET_PX } from '$lib/map/geometry';

const NOW = 1_800_000_000;
const centre = { lat: 40.7506, lon: -73.9935 };

const SOURCE = readFileSync(new URL('./Radar.svelte', import.meta.url), 'utf8');
/** Each rule of the component's sheet: its selectors, and what it declares. */
const RULES = (() => {
  const css = (/<style>([\s\S]*?)<\/style>/.exec(SOURCE)?.[1] ?? '').replace(/\/\*[\s\S]*?\*\//g, '');
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selectors, body]) => ({
    selectors: selectors!.split(',').map((s) => s.trim().replace(/:(focus-visible|focus|hover|active)\b/g, '')),
    declares: new Map(
      body!
        .split(';')
        .map((d) => d.split(':').map((x) => x.trim()))
        .filter(([k, v]) => k && v)
        .map(([k, ...v]) => [k!, v.join(':')])
    )
  }));
})();

function radar(blips: Blip[]): HTMLElement {
  return parse(render(Radar, { props: { blips, centre, now: NOW, onselect: () => {} } }).body);
}

/** The element and everything it is drawn inside, up to the radar. */
function chain(el: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (let at: HTMLElement | null = el; at && at.tagName; at = at.parentNode) out.push(at);
  return out;
}

const someone = (over: Partial<Blip>): Blip => ({
  id: 'owl',
  kind: 'operator',
  label: 'Owl',
  team: null,
  lat: 40.7497,
  lon: -73.9877,
  precision_m: 0,
  at: NOW,
  state: 'distress',
  asking: 'distress',
  ...over
});
const AGES = { fresh: 0, aging: BLIP_AGING_SECONDS, stale: BLIP_STALE_SECONDS + 60 } as const;

describe('a Distress on the radar (map audit RC4)', () => {
  it('is never faded or recoloured, however old its fix', () => {
    for (const [fresh, age] of Object.entries(AGES)) {
      // In Distress by its state, by an ask, or both: the alarm by any of them.
      for (const by of [{}, { state: 'out' as const }, { asking: null }]) {
        const b = someone({ at: NOW - age, ...by });
        const root = radar([b]);
        const g = root.querySelector(`[data-blip="${b.id}"]`)!;
        const what = `${fresh} ${JSON.stringify(by)}`;
        expect(g.getAttribute('data-fresh'), what).toBe(fresh);
        const mark = g.querySelector('.mark')!;
        const ring = g.querySelector('.alarm');
        expect(ring !== null, what).toBe(b.asking === 'distress');
        // The alarm's colour is on the marks themselves, which no rule in a sheet outranks.
        expect(mark.getAttribute('style'), what).toMatch(/fill:\s*var\(--t-alarm\)/);
        if (ring) expect(ring.getAttribute('style'), what).toMatch(/stroke:\s*var\(--t-alarm\)/);
        const drawn = new Set([...chain(mark), ...(ring ? chain(ring) : [])]);
        for (const rule of RULES) {
          expect([...rule.declares.values()].some((v) => v.includes('!important')), rule.selectors.join()).toBe(false);
          const fades = ['opacity', 'fill-opacity', 'stroke-opacity'].filter((k) => rule.declares.has(k));
          if (fades.length === 0) continue;
          for (const selector of rule.selectors) {
            const hit = root.querySelectorAll(selector).filter((el) => drawn.has(el));
            expect(hit.length, `${what}: ${selector} sets ${fades.join()} on the Distress`).toBe(0);
          }
        }
      }
    }
  });

  it('shows an old one by a broken ring and its time, not by fading it', () => {
    const at = Math.floor(new Date(2026, 11, 22, 23, 41).getTime() / 1000);
    const stale = parse(
      render(Radar, { props: { blips: [someone({ at })], centre, now: at + BLIP_STALE_SECONDS + 60, onselect: () => {} } }).body
    );
    expect(stale.querySelector('.alarm')!.hasAttribute('data-broken')).toBe(true);
    expect(stale.querySelector('[data-stamp]')!.text).toBe('23:41');
    expect(RULES.some((r) => r.selectors.includes('.blip .alarm[data-broken]') && r.declares.has('stroke-dasharray'))).toBe(true);
    for (const age of [AGES.fresh, AGES.aging]) {
      expect(radar([someone({ at: NOW - age })]).querySelector('.alarm')!.hasAttribute('data-broken')).toBe(false);
    }
  });

  it('still fades and hollows everybody else', () => {
    const root = radar([someone({ id: 'kite', state: 'out', asking: null, at: NOW - AGES.stale })]);
    const g = root.querySelector('[data-blip="kite"]')!;
    expect(g.hasAttribute('data-alarm')).toBe(false);
    const faded = RULES.filter((r) => r.declares.get('opacity') !== undefined).flatMap((r) => r.selectors);
    expect(faded.some((s) => root.querySelectorAll(s).includes(g))).toBe(true);
  });
});

describe('a blip whose time is not a number, on the radar (map audit RC42)', () => {
  it('is drawn hollow and labelled unknown, never fresh', () => {
    for (const at of [NaN, Infinity, -Infinity, '1800000000', undefined] as unknown[]) {
      const root = radar([someone({ id: 'kite', state: 'out', asking: null, at: at as never })]);
      const g = root.querySelector('[data-blip="kite"]')!;
      expect(g.getAttribute('data-fresh'), String(at)).toBe('stale');
      expect(g.querySelector('[data-stamp]')?.text, String(at)).toBe('unknown');
      const hollow = RULES.filter((r) => r.declares.get('fill') === 'var(--t-ground)').flatMap((r) => r.selectors);
      expect(hollow.some((s) => root.querySelectorAll(s).includes(g.querySelector('.mark')!)), String(at)).toBe(true);
      expect(root.toString(), String(at)).not.toMatch(/NaN|Infinity/);
    }
  });
});

/*
 * The precision disc sat inside the blip's `role="button"` group, and SVG hit-tests a fill whatever its
 * opacity, so the whole disc, up to the radar's radius, was that person's tap target and their node's
 * bounds: overlapping 500 m discs took taps from the blips under them (map audit RC41, 10 F5).
 */
describe('a blip’s tap target on the radar (map audit RC41)', () => {
  const crowd = [
    someone({ id: 'wide', state: 'out', asking: null, precision_m: 500 }),
    someone({ id: 'near', state: 'out', asking: null, lat: 40.7499, lon: -73.988, precision_m: 0 }),
    someone({ id: 'owl', precision_m: 50 })
  ];
  const root = radar(crowd);
  const spreads = root.querySelectorAll('.spread');
  const buttons = root.querySelectorAll('[role="button"]');

  it('is the blip alone, and the disc around it is decoration nobody can tap or reach', () => {
    expect(spreads.map((s) => s.getAttribute('data-spread'))).toEqual(['wide', 'owl']);
    for (const spread of spreads) {
      const around = chain(spread);
      expect(around.some((el) => el.getAttribute('role') === 'button'), 'inside a target').toBe(false);
      expect(around.some((el) => el.getAttribute('aria-hidden') === 'true'), 'hidden from a screen reader').toBe(true);
      expect(around.some((el) => el.getAttribute('pointer-events') === 'none'), 'takes no pointer').toBe(true);
      // Nothing in the sheet gives it back a pointer.
      for (const rule of RULES.filter((r) => r.declares.has('pointer-events')))
        for (const selector of rule.selectors)
          expect(root.querySelectorAll(selector).some((el) => around.includes(el)), selector).toBe(false);
    }
    // Every blip is still a target, and the widest thing in it is its target, as first drawn.
    expect(buttons.map((b) => b.getAttribute('data-blip'))).toEqual(['wide', 'near', 'owl']);
    for (const button of buttons) {
      expect(button.querySelector('.spread')).toBeNull();
      const hit = button.querySelector('.hit')!;
      const widest = Math.max(...button.querySelectorAll('circle').map((c) => Number(c.getAttribute('r'))));
      expect(widest).toBe(Number(hit.getAttribute('r')));
    }
  });

  it('is 24 CSS px across or more before the radar is measured, and painted so it takes the tap', () => {
    for (const button of buttons) {
      const hit = button.querySelector('.hit')!;
      const r = Number(hit.getAttribute('r'));
      expect(r).toBe(hitRadius(0));
      // Drawn at its narrowest, a unit is that width over the viewBox's 200.
      expect(2 * r * (RADAR_UNMEASURED_PX / 200)).toBeGreaterThanOrEqual(TARGET_PX);
      const fills = RULES.filter((rule) => rule.declares.has('fill') && rule.selectors.some((s) => root.querySelectorAll(s).includes(hit)));
      expect(fills.map((rule) => rule.declares.get('fill'))).toEqual(['transparent']);
    }
  });

  it('is 24 CSS px across at whatever width the radar is drawn', () => {
    for (const width of [180, 240, 288, 320, 360, 412, 512, 1024]) {
      expect(2 * hitRadius(width) * (width / 200), `${width}`).toBeCloseTo(TARGET_PX, 9);
    }
    for (const width of [0, -1, NaN, Infinity]) expect(hitRadius(width), `${width}`).toBe(hitRadius(RADAR_UNMEASURED_PX));
  });
});
