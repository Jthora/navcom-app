/**
 * A mission area over the street map: its outlines, the border, the crossings, public-record places,
 * caution strips, official hazards, and the points this member dropped [mission-area.spec.md §3].
 *
 * Drawn only on the phone, from the area kept there; nothing here is fetched or sent. Neutral, as every
 * surface here is drawn: each hue on these screens is a watch state [map.md], so the area is ink and
 * grey, hatched where it is an area and never a ring around a point. The operator's map decision 28
 * draws the mission as the two jurisdictions either side of the crossing and the border between them,
 * with no spot: the area is the admin outlines, hatched lightly, and nothing marks a person.
 */
import type { LayerSpecification } from 'maplibre-gl';
import type { AreaFeature, MissionArea } from '@navcom/core/areas';
import type { DroppedPoint } from '$lib/areas/points';

type FC = { type: 'FeatureCollection'; features: { type: 'Feature'; geometry: AreaFeature['geometry']; properties: Record<string, string | number | boolean> }[] };

/** What a crossing is called on the map: a local name first, the English one beneath where it differs. */
export function crossingLabel(names: Record<string, string> | undefined): string {
  if (!names) return '';
  const local = Object.entries(names).find(([lang]) => lang !== 'en')?.[1];
  const en = names['en'];
  if (local && en && local !== en) return `${local}\n${en}`;
  return local ?? en ?? '';
}

/** The area's features, flattened for drawing: each with its role and the one line of text it shows. */
export function areaCollection(area: MissionArea | null): FC {
  if (!area) return { type: 'FeatureCollection', features: [] };
  return {
    type: 'FeatureCollection',
    features: area.features.map((f) => {
      const p = f.properties;
      const text =
        p.role === 'crossing' ? crossingLabel(p.names) : p.role === 'place' || p.role === 'admin' ? (p.name ?? '') : p.role === 'hazard' ? (p.issuer ?? '') : '';
      return { type: 'Feature' as const, geometry: f.geometry, properties: { role: p.role, text, ...(f.id ? { fid: f.id } : {}) } };
    })
  };
}

/** This member's own points, drawn with the word they chose. */
export function pointsCollection(points: readonly DroppedPoint[]): FC {
  return {
    type: 'FeatureCollection',
    features: points.map((p) => ({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: [p.at.lon, p.at.lat] as [number, number] },
      properties: { id: p.id, text: p.tag, sent: p.sent !== null }
    }))
  };
}

export const AREA_SOURCE = 'mission-area';
export const POINTS_SOURCE = 'mission-points';
export const HATCH = 'area-hatch';

/** An 8×8 tile of one diagonal stroke in `rgba`: the hatching an area is drawn with, made with no canvas. */
export function hatch(rgba: [number, number, number, number]): { width: number; height: number; data: Uint8Array } {
  const size = 8;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if ((x + y) % size === 0 || (x + y) % size === size - 1) data.set(rgba, (y * size + x) * 4);
    }
  }
  return { width: size, height: size, data };
}

const role = (r: string) => ['==', ['get', 'role'], r] as const;

/** The layers, bottom to top, under the blips. `font` is the label font the street style serves. */
export function areaLayers(c: { ink: string; muted: string; ground: string }, font: string): LayerSpecification[] {
  const label = (size: number) => ({ 'text-field': ['get', 'text'], 'text-font': [font], 'text-size': size, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-optional': true });
  const halo = { 'text-color': c.ink, 'text-halo-color': c.ground, 'text-halo-width': 1.5 };
  return [
    { id: 'area-admin', type: 'fill', source: AREA_SOURCE, filter: role('admin'), paint: { 'fill-pattern': HATCH, 'fill-opacity': 0.22 } },
    { id: 'area-focus', type: 'fill', source: AREA_SOURCE, filter: role('focus'), paint: { 'fill-pattern': HATCH, 'fill-opacity': 0.35 } },
    { id: 'area-caution', type: 'fill', source: AREA_SOURCE, filter: role('caution'), paint: { 'fill-pattern': HATCH, 'fill-opacity': 0.5 } },
    { id: 'area-hazard', type: 'line', source: AREA_SOURCE, filter: ['all', role('hazard'), ['!=', ['geometry-type'], 'Point']], paint: { 'line-color': c.ink, 'line-width': 1.5, 'line-dasharray': [1, 1.5] } },
    { id: 'area-admin-edge', type: 'line', source: AREA_SOURCE, filter: role('admin'), paint: { 'line-color': c.muted, 'line-width': 1.5 } },
    { id: 'area-border-casing', type: 'line', source: AREA_SOURCE, filter: role('border'), layout: { 'line-join': 'round' }, paint: { 'line-color': c.ground, 'line-width': 5 } },
    { id: 'area-border', type: 'line', source: AREA_SOURCE, filter: role('border'), layout: { 'line-join': 'round' }, paint: { 'line-color': c.ink, 'line-width': 2.5, 'line-dasharray': [3, 1.5] } },
    { id: 'area-admin-name', type: 'symbol', source: AREA_SOURCE, filter: role('admin'), layout: { 'text-field': ['get', 'text'], 'text-font': [font], 'text-size': 12, 'symbol-placement': 'point' }, paint: { 'text-color': c.muted, 'text-halo-color': c.ground, 'text-halo-width': 1.5 } },
    { id: 'area-place', type: 'circle', source: AREA_SOURCE, filter: ['all', ['any', role('place'), role('hazard')], ['==', ['geometry-type'], 'Point']], paint: { 'circle-radius': 4.5, 'circle-color': c.ground, 'circle-stroke-color': c.ink, 'circle-stroke-width': 1.5 } },
    { id: 'area-place-name', type: 'symbol', source: AREA_SOURCE, filter: ['all', ['any', role('place'), role('hazard')], ['==', ['geometry-type'], 'Point']], minzoom: 11, layout: label(11), paint: halo },
    { id: 'area-crossing', type: 'circle', source: AREA_SOURCE, filter: role('crossing'), paint: { 'circle-radius': 7, 'circle-color': c.ground, 'circle-stroke-color': c.ink, 'circle-stroke-width': 2.5 } },
    { id: 'area-crossing-name', type: 'symbol', source: AREA_SOURCE, filter: role('crossing'), layout: label(12), paint: halo },
    { id: 'area-point', type: 'circle', source: POINTS_SOURCE, paint: { 'circle-radius': 6, 'circle-color': c.ink, 'circle-stroke-color': c.ground, 'circle-stroke-width': 2, 'circle-opacity': ['case', ['get', 'sent'], 1, 0.6] } },
    { id: 'area-point-name', type: 'symbol', source: POINTS_SOURCE, layout: label(12), paint: halo }
  ] as LayerSpecification[];
}
