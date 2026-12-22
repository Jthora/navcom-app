// audit-07: are the rough grids (position.svelte.ts:42, 2/5/10 km) nested in the 500 m grid? coarsen() copied
// verbatim from position.svelte.ts:71-91. A 500 m cell split by a rough-grid edge means a phone whose
// accuracy wanders across 500 m (gridFor, :50-53) hands a recipient two lattices to intersect.
function coarsen(lat, lon, metres) {
  if (metres <= 0) return { lat, lon, precision_m: 0 };
  const latStep = metres / 111_320;
  const cellLat = Math.round(lat / latStep) * latStep;
  const lonStep = metres / (111_320 * Math.max(Math.cos((cellLat * Math.PI) / 180), 0.01));
  return { lat: cellLat, lon: Math.round(lon / lonStep) * lonStep, precision_m: metres };
}
function mulberry32(a) { return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const r = mulberry32(42);
for (const [city, lat0, lon0] of [['New York', 40.73, -73.99], ['London', 51.51, -0.12], ['Melbourne', -37.81, 144.96]]) {
  for (const G of [2000, 5000, 10000, 1500, 2500, 7500]) {
    let split = 0, cells = 0, areaLost = 0;
    for (let c = 0; c < 2000; c++) {
      const lat = lat0 + (r() - 0.5) * 0.3, lon = lon0 + (r() - 0.5) * 0.4;
      const base = coarsen(lat, lon, 500);
      // sample the 500 m cell's interior and see how many rough cells it falls in
      const seen = new Map();
      const latStep = 500 / 111_320, lonStep = 500 / (111_320 * Math.cos((base.lat * Math.PI) / 180));
      for (let k = 0; k < 400; k++) {
        const a = base.lat + (((k % 20) + 0.5) / 20 - 0.5) * latStep, b = base.lon + ((Math.floor(k / 20) + 0.5) / 20 - 0.5) * lonStep;
        const g = coarsen(a, b, G); const key = `${g.lat},${g.lon}`; seen.set(key, (seen.get(key) ?? 0) + 1);
      }
      cells++;
      if (seen.size > 1) { split++; areaLost += 1 - Math.max(...seen.values()) / 400; }
    }
    console.log(`${city.padEnd(10)} rough grid ${String(G).padStart(5)} m: ${(100 * split / cells).toFixed(0).padStart(3)}% of 500 m cells are cut by its edges; mean share of a cut cell on its smaller side(s) ${(100 * areaLost / Math.max(1, split)).toFixed(0)}%`);
  }
}
