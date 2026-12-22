/**
 * The blips over the street map, the same over our extract or OpenFreeMap's: trails, spread, the line
 * to the one selected, the Distress ring, the blips and their names.
 *
 * Its own module, with no engine in it, so the paint is tested as MapLibre evaluates it without loading
 * MapLibre [map.test.ts]. Every hue here is a watch state [map.md]; a blip that has gone quiet is drawn
 * hollow, a ring in the muted grey, as the radar draws it [invariant 7]. **Except a Distress**, which
 * is tested before how old it is: never faded, never hollow, and an old one's ring broken into dots
 * with its time beside its name [blips.ts inDistress].
 */
import type { ExpressionSpecification, LayerSpecification, Map as MapLibre } from 'maplibre-gl';

/** The terminal's colours, read where the map is drawn. */
export interface BlipColours {
  station: string;
  oncall: string;
  alarm: string;
  ink: string;
  ground: string;
  muted: string;
}

/** Each colour's token, and what it is drawn in where the page has none: distinct, as the real ones are. */
export const TOKENS: Readonly<Record<keyof BlipColours, readonly [token: string, fallback: string]>> = {
  station: ['--t-station', '#7fbf7f'],
  oncall: ['--t-oncall', '#e0a030'],
  alarm: ['--t-alarm', '#e04030'],
  ink: ['--t-ink', '#e8e8e8'],
  ground: ['--t-ground', '#0b0e12'],
  muted: ['--t-muted', '#8a8f98']
};

/**
 * The terminal's colours, read from the element the map is drawn in.
 *
 * Not from the document: only `--t-ground` is declared on `:root`, every other token on `.terminal`, and
 * a custom property inherits downward only, so the document's own style has none of them. Read there,
 * every colour fell back to its literal: in Low signature a near-white self and names on black, and an
 * alarm that was not `--t-alarm` (map audit RC40, 10 F1). The map's own box is inside `.terminal`, so it
 * inherits every token in whichever signature is set, as the grid reads its canvas [GridMap.svelte].
 */
export function readColours(
  el: Element,
  styleOf: (el: Element) => Pick<CSSStyleDeclaration, 'getPropertyValue'> = getComputedStyle
): BlipColours {
  const style = styleOf(el);
  const read = ([token, fallback]: readonly [string, string]) => style.getPropertyValue(token).trim() || fallback;
  return {
    station: read(TOKENS.station),
    oncall: read(TOKENS.oncall),
    alarm: read(TOKENS.alarm),
    ink: read(TOKENS.ink),
    ground: read(TOKENS.ground),
    muted: read(TOKENS.muted)
  };
}

/**
 * Every paint property of `layers` set again on a map that has them: the overlays repainted in colours
 * read again, as when the signature changes, without building the map again. A layer the map does not
 * have yet (OpenFreeMap's, before its style has loaded) is left for when it is added.
 */
export function repaint(map: Pick<MapLibre, 'getLayer' | 'setPaintProperty'>, layers: readonly LayerSpecification[]): void {
  for (const layer of layers) {
    if (!('paint' in layer) || !layer.paint || !map.getLayer(layer.id)) continue;
    for (const [property, value] of Object.entries(layer.paint)) map.setPaintProperty(layer.id, property as Parameters<typeof map.setPaintProperty>[1], value);
  }
}

/** In Distress, by state or by an ask not dealt with [blips.ts inDistress]. */
const DISTRESS: ExpressionSpecification = ['any', ['==', ['get', 'state'], 'distress'], ['==', ['get', 'asking'], 'distress']];
const ASKING: ExpressionSpecification = ['==', ['get', 'asking'], 'distress'];
const STALE: ExpressionSpecification = ['==', ['get', 'fresh'], 'stale'];

/** The Distress ring's radius, in pixels from the blip's centre. */
export const ALARM_RING_PX = 13;
/**
 * An old Distress's ring, as dots on the same circle: a circle layer has no dashes, so each dot is a layer
 * of its own moved out by `circle-translate`, which is in screen pixels and so stays round as the map
 * turns. The same alarm colour as the whole ring, and each dot wider than its stroke.
 */
export const BROKEN_RING_DOTS = 8;
const DOT_PX = 2.25;

/** OpenFreeMap's fonts name Noto Sans Regular, ours Medium too. */
export function blipLayers(c: BlipColours, font: string): LayerSpecification[] {
  const broken: LayerSpecification[] = Array.from({ length: BROKEN_RING_DOTS }, (_, i) => {
    const a = (i / BROKEN_RING_DOTS) * 2 * Math.PI;
    return {
      id: `alarm-old-${i}`,
      type: 'circle',
      source: 'blips',
      filter: ['all', ASKING, STALE],
      paint: {
        'circle-radius': DOT_PX,
        'circle-color': c.alarm,
        'circle-translate': [ALARM_RING_PX * Math.sin(a), -ALARM_RING_PX * Math.cos(a)],
        'circle-translate-anchor': 'viewport'
      }
    };
  });
  return [
    // The last ten minutes, on the watch only: a thin line in ink, under everything else drawn here.
    { id: 'trail', type: 'line', source: 'trails', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.ink, 'line-width': 2, 'line-opacity': 0.45 } },
    { id: 'spread', type: 'fill', source: 'spread', paint: { 'fill-color': c.station, 'fill-opacity': 0.1, 'fill-outline-color': c.station } },
    { id: 'go', type: 'line', source: 'go', paint: { 'line-color': c.ink, 'line-width': 2, 'line-dasharray': [2, 1.5] } },
    {
      id: 'alarm',
      type: 'circle',
      source: 'blips',
      // Whole while the fix is current; broken, never fainter, once it is old.
      filter: ['all', ASKING, ['!', STALE]],
      paint: { 'circle-radius': ALARM_RING_PX, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': c.alarm, 'circle-stroke-width': 2.5 }
    },
    ...broken,
    {
      id: 'blip',
      type: 'circle',
      source: 'blips',
      paint: {
        'circle-radius': ['case', ['==', ['get', 'kind'], 'self'], 6, 8],
        // A Distress first, before how old it is: the alarm whatever its age [blips.ts inDistress].
        'circle-color': [
          'case',
          DISTRESS, c.alarm,
          STALE, c.ground,
          ['==', ['get', 'kind'], 'place'], c.ground,
          ['==', ['get', 'kind'], 'self'], c.ink,
          ['==', ['get', 'state'], 'overdue'], c.oncall,
          c.station
        ],
        // Hollow is a ring, never ground on ground: a stale fill is the ground, so its edge carries it.
        'circle-stroke-color': ['case', ['get', 'selected'], c.ink, ['==', ['get', 'kind'], 'place'], c.ink, DISTRESS, c.ground, STALE, c.muted, c.ground],
        'circle-stroke-width': ['case', ['get', 'selected'], 3, ['==', ['get', 'kind'], 'place'], 2.5, DISTRESS, 1.5, STALE, 2, 1.5],
        'circle-opacity': ['case', DISTRESS, 1, ['==', ['get', 'fresh'], 'aging'], 0.7, 1]
      }
    },
    {
      id: 'blip-label',
      type: 'symbol',
      source: 'blips',
      layout: { 'text-field': ['get', 'text'], 'text-font': [font], 'text-size': 13, 'text-offset': [0, 1.3], 'text-anchor': 'top', 'text-allow-overlap': true },
      paint: { 'text-color': c.ink, 'text-halo-color': c.ground, 'text-halo-width': 1.5 }
    }
  ];
}
