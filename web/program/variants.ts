/**
 * Variants, applied by injection only.
 *
 * Calibration runs on today's watch map, and today's map has no variants of its own, so these are laid
 * over the built app from outside, by an init script and a constructed stylesheet. The app's source is
 * never changed for them. A future A/B prototype exposes its variant itself (see `B` and harness.md).
 *
 * - `A`: the build as it is.
 * - `AA`: the build as it is, under another label. Any difference a judge reports between A and AA is
 *   the judge's own bias, measured.
 * - `known-bad`: the radar, held there, with the Distress ring, every blip's label and the rings'
 *   distance labels removed. Must lose in at least 90% of runs, or the instrument is not sensitive
 *   enough to trust (map-program §2, calibration).
 * - `B`: the build's own variant B, by `?variant=B`. Today's build ignores it, and the harness says
 *   so: a B run the build never confirmed is marked unconfirmed and must not be scored as B.
 *
 * Nothing here writes a variant's name into the page. The persona must not be able to read it.
 */
import type { BrowserContext, Page } from '@playwright/test';

export type VariantId = 'A' | 'AA' | 'B' | 'known-bad';
export const VARIANTS: VariantId[] = ['A', 'AA', 'B', 'known-bad'];

interface Variant {
  id: VariantId;
  description: string;
  /** A query parameter the build itself reads, for a prototype's own variant. */
  query: string | null;
  /** CSS laid over the app, as a constructed stylesheet (not subject to a style-src policy). */
  css: string | null;
  /** Behaviour laid over the app, as a function run in the page before its own scripts. */
  script: (() => void) | null;
}

const KNOWN_BAD_CSS = `
  [data-radar] .alarm, [data-radar] .label, [data-radar] .ring-label { display: none !important; }
  [data-live-map] .views { display: none !important; }
`;

/** Holds the live map on its radar: presses Radar once it exists, and again if anything puts it back. */
function holdRadar(): void {
  const press = () => {
    const b = document.querySelector<HTMLButtonElement>('[data-view="radar"]');
    if (b && b.getAttribute('aria-pressed') !== 'true') b.click();
  };
  new MutationObserver(press).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed'] });
}

const TABLE: Record<VariantId, Variant> = {
  A: { id: 'A', description: 'the build as it is', query: null, css: null, script: null },
  AA: { id: 'AA', description: 'the build as it is, under another label (A/A calibration)', query: null, css: null, script: null },
  B: { id: 'B', description: "the build's own variant B, read from ?variant=B", query: 'variant=B', css: null, script: null },
  'known-bad': {
    id: 'known-bad',
    description: 'radar only, Distress ring, blip labels and ring distance labels removed (known-bad calibration)',
    query: null,
    css: KNOWN_BAD_CSS,
    script: holdRadar
  }
};

export function variantById(id: string): Variant {
  const v = TABLE[id as VariantId];
  if (!v) throw new Error(`no variant "${id}"; there are: ${VARIANTS.join(', ')}`);
  return v;
}

/** Registers the variant's injection on a context, before anything is opened in it. */
export async function applyVariant(context: BrowserContext, id: VariantId): Promise<void> {
  const v = variantById(id);
  if (v.css) {
    await context.addInitScript((css: string) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    }, v.css);
  }
  if (v.script) await context.addInitScript(v.script);
}

/** The route with the variant's query parameter, where it has one. */
export function routeFor(route: string, id: VariantId): string {
  const q = variantById(id).query;
  if (!q) return route;
  return route + (route.includes('?') ? '&' : '?') + q;
}

/**
 * Whether the variant actually took effect, for the judge's file and M's result.
 *
 * A variant nobody can confirm is the harness's version of a mechanism nobody can reach: the run
 * would be scored as something it never was.
 */
export async function confirmVariant(page: Page, id: VariantId): Promise<{ confirmed: boolean; detail: string }> {
  if (id === 'A' || id === 'AA') return { confirmed: true, detail: 'baseline: nothing applied' };
  if (id === 'B') {
    const said = await page.evaluate(() => (globalThis as unknown as { __navcomVariant?: string }).__navcomVariant ?? null);
    return said === 'B'
      ? { confirmed: true, detail: 'the build set __navcomVariant = "B"' }
      : { confirmed: false, detail: `the build did not confirm variant B (__navcomVariant = ${JSON.stringify(said)}); this is the baseline` };
  }
  return page.evaluate(() => {
    const radar = document.querySelector('[data-radar]');
    const views = document.querySelector('[data-live-map] .views');
    const hidden = (el: Element | null) => !el || getComputedStyle(el).display === 'none';
    const alarm = document.querySelector('[data-radar] .alarm');
    const label = document.querySelector('[data-radar] .label');
    const ring = document.querySelector('[data-radar] .ring-label');
    const ok = !!radar && hidden(views) && hidden(alarm) && hidden(label) && hidden(ring);
    return {
      confirmed: ok,
      detail: ok
        ? 'radar held; ring, labels and ring distances hidden'
        : `radar ${radar ? 'present' : 'absent'}; views ${hidden(views) ? 'hidden' : 'shown'}; alarm ${hidden(alarm) ? 'hidden' : 'shown'}; label ${hidden(label) ? 'hidden' : 'shown'}`
    };
  });
}
