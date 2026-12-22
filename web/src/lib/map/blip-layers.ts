/**
 * The blips over the street map, the same over our extract or OpenFreeMap's: trails, spread, the line
 * to the one selected, the Distress ring, the blips and their names.
 *
 * Its own module, with no engine in it, so the paint is tested as MapLibre evaluates it without loading
 * MapLibre [map.test.ts]. Every hue here is a watch state [map.md]; a blip that has gone quiet is drawn
 * hollow, a ring in the muted grey, as the radar draws it [invariant 7].
 */
import type { LayerSpecification } from 'maplibre-gl';

/** The terminal's colours, read where the map is drawn. */
export interface BlipColours {
  station: string;
  oncall: string;
  alarm: string;
  ink: string;
  ground: string;
  muted: string;
}

/** OpenFreeMap's fonts name Noto Sans Regular, ours Medium too. */
export function blipLayers(c: BlipColours, font: string): LayerSpecification[] {
  return [
    // The last ten minutes, on the watch only: a thin line in ink, under everything else drawn here.
    { id: 'trail', type: 'line', source: 'trails', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.ink, 'line-width': 2, 'line-opacity': 0.45 } },
    { id: 'spread', type: 'fill', source: 'spread', paint: { 'fill-color': c.station, 'fill-opacity': 0.1, 'fill-outline-color': c.station } },
    { id: 'go', type: 'line', source: 'go', paint: { 'line-color': c.ink, 'line-width': 2, 'line-dasharray': [2, 1.5] } },
    {
      id: 'alarm',
      type: 'circle',
      source: 'blips',
      filter: ['==', ['get', 'asking'], 'distress'],
      paint: { 'circle-radius': 13, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': c.alarm, 'circle-stroke-width': 2.5 }
    },
    {
      id: 'blip',
      type: 'circle',
      source: 'blips',
      paint: {
        'circle-radius': ['case', ['==', ['get', 'kind'], 'self'], 6, 8],
        'circle-color': [
          'case',
          ['==', ['get', 'fresh'], 'stale'], c.ground,
          ['==', ['get', 'kind'], 'place'], c.ground,
          ['==', ['get', 'kind'], 'self'], c.ink,
          ['==', ['get', 'state'], 'distress'], c.alarm,
          ['==', ['get', 'state'], 'overdue'], c.oncall,
          c.station
        ],
        // Hollow is a ring, never ground on ground: a stale fill is the ground, so its edge carries it.
        'circle-stroke-color': ['case', ['get', 'selected'], c.ink, ['==', ['get', 'kind'], 'place'], c.ink, ['==', ['get', 'fresh'], 'stale'], c.muted, c.ground],
        'circle-stroke-width': ['case', ['get', 'selected'], 3, ['==', ['get', 'kind'], 'place'], 2.5, ['==', ['get', 'fresh'], 'stale'], 2, 1.5],
        'circle-opacity': ['case', ['==', ['get', 'fresh'], 'aging'], 0.7, 1]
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
