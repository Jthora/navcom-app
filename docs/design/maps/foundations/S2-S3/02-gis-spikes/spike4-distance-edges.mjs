// Spike 4. Distance and bearing: how good the equirectangular sphere is (geometry.ts, position-once.ts), how
// much the coarsened self costs the readouts (LF6), and coarsen() at the antimeridian and the poles.
//
//   node spike4-distance-edges.mjs
import { coarsen, coarsenSafe, metresApart, bearing, compassPoint, distance, isValidPosition, rng, shift, quantile, offset, snapHeld } from './grid.mjs';

// Vincenty inverse on WGS84 (distance in metres, initial bearing in degrees).
function vincenty(p1, p2) {
  const a = 6378137, f = 1 / 298.257223563, b = (1 - f) * a, rad = Math.PI / 180;
  const L = ((((p2.lon - p1.lon + 540) % 360) - 180)) * rad;
  const U1 = Math.atan((1 - f) * Math.tan(p1.lat * rad)), U2 = Math.atan((1 - f) * Math.tan(p2.lat * rad));
  const sU1 = Math.sin(U1), cU1 = Math.cos(U1), sU2 = Math.sin(U2), cU2 = Math.cos(U2);
  let lam = L, iter = 0, sinS, cosS, sig, cos2a, cos2sm, sinL, cosL;
  do {
    sinL = Math.sin(lam); cosL = Math.cos(lam);
    sinS = Math.sqrt((cU2 * sinL) ** 2 + (cU1 * sU2 - sU1 * cU2 * cosL) ** 2);
    if (sinS === 0) return { d: 0, brg: 0 };
    cosS = sU1 * sU2 + cU1 * cU2 * cosL;
    sig = Math.atan2(sinS, cosS);
    const sinA = (cU1 * cU2 * sinL) / sinS;
    cos2a = 1 - sinA * sinA;
    cos2sm = cos2a !== 0 ? cosS - (2 * sU1 * sU2) / cos2a : 0;
    const C = (f / 16) * cos2a * (4 + f * (4 - 3 * cos2a));
    const prev = lam;
    lam = L + (1 - C) * f * sinA * (sig + C * sinS * (cos2sm + C * cosS * (-1 + 2 * cos2sm * cos2sm)));
    if (Math.abs(lam - prev) < 1e-12) break;
  } while (++iter < 200);
  const u2 = (cos2a * (a * a - b * b)) / (b * b);
  const A = 1 + (u2 / 16384) * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)));
  const B = (u2 / 1024) * (256 + u2 * (-128 + u2 * (74 - 47 * u2)));
  const dS = B * sinS * (cos2sm + (B / 4) * (cosS * (-1 + 2 * cos2sm * cos2sm) - (B / 6) * cos2sm * (-3 + 4 * sinS * sinS) * (-3 + 4 * cos2sm * cos2sm)));
  const brg = (Math.atan2(cU2 * sinL, cU1 * sU2 - sU1 * cU2 * cosL) / rad + 360) % 360;
  return { d: b * A * (sig - dS), brg };
}
// Destination on the sphere for test pairs (the pair's truth is then measured with Vincenty).
function dest(p, d, brgDeg) {
  const R = 6371000, rad = Math.PI / 180, dr = d / R, th = brgDeg * rad, la = p.lat * rad, lo = p.lon * rad;
  const la2 = Math.asin(Math.sin(la) * Math.cos(dr) + Math.cos(la) * Math.sin(dr) * Math.cos(th));
  const lo2 = lo + Math.atan2(Math.sin(th) * Math.sin(dr) * Math.cos(la), Math.cos(dr) - Math.sin(la) * Math.sin(la2));
  return { lat: la2 / rad, lon: ((lo2 / rad + 540) % 360) - 180 };
}

console.log('## (a) metresApart / bearing (equirectangular, R = 6,371 km) against WGS84 Vincenty');
console.log('lat | distance | worst |distance error| | worst |bearing error| deg');
for (const lat of [0, 40.75, 60, 70]) {
  for (const d of [100, 1000, 10_000, 100_000, 1_000_000]) {
    let worstD = 0, worstB = 0;
    for (let k = 0; k < 72; k++) {
      const p1 = { lat, lon: -73.98 };
      const p2 = dest(p1, d, k * 5 + 2.5);
      const v = vincenty(p1, p2);
      worstD = Math.max(worstD, Math.abs(metresApart(p1, p2) - v.d) / v.d);
      const db = Math.abs(((bearing(p1, p2) - v.brg + 540) % 360) - 180);
      worstB = Math.max(worstB, db);
    }
    console.log(`${lat} | ${d >= 1000 ? d / 1000 + ' km' : d + ' m'} | ${(worstD * 100).toFixed(2)}% | ${worstB.toFixed(2)}`);
  }
}

// (b) LF6: your distance and compass point to a place, from the cell centre you share vs your own fix.
console.log('\n## (b) Distance and compass point to an exact place, from the 500 m cell centre (today) vs from your own fix (acc 15 m)');
console.log('true distance | compass point wrong: cell / own fix | readout error p95: cell / own fix | readout says "0 m" (cell)');
const HERE = { lat: 40.7497, lon: -73.9877 };
for (const D of [150, 300, 500, 800, 1300, 2000, 5000]) {
  const r = rng(D);
  let wrongC = 0, wrongF = 0, zero = 0;
  const eC = [], eF = [];
  const N = 20000;
  for (let i = 0; i < N; i++) {
    const me = shift(HERE, (r() - 0.5) * 2000, (r() - 0.5) * 2000);
    const place = dest(me, D, r() * 360);
    const cell = coarsen(me.lat, me.lon, 500);
    const fix = shift(me, 15 / 1.515 * gaussish(r), 15 / 1.515 * gaussish(r));
    const truthPt = compassPoint(bearing(me, place));
    if (compassPoint(bearing(cell, place)) !== truthPt) wrongC++;
    if (compassPoint(bearing(fix, place)) !== truthPt) wrongF++;
    const sayC = metresApart(cell, place), sayF = metresApart(fix, place);
    eC.push(Math.abs(sayC - D)); eF.push(Math.abs(sayF - D));
    if (distance(sayC) === '0 m') zero++;
  }
  console.log(`${D} m | ${(100 * wrongC / N).toFixed(0)}% / ${(100 * wrongF / N).toFixed(0)}% | ${quantile(eC, 0.95).toFixed(0)} m / ${quantile(eF, 0.95).toFixed(0)} m | ${(100 * zero / N).toFixed(1)}%`);
}
function gaussish(r) { let u = 0; while (u === 0) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); }

// Distance at which an 8-point compass is right 95% of the time with combined uncertainty u: asin(u/d) <= 22.5 deg
console.log('\n## (c) The gate: an 8-point compass needs asin(u/d) <= 22.5 deg, i.e. d >= 2.61 u');
for (const u of [25, 50, 100, 354, 500, 1000]) console.log(`u = ${u} m -> compass point only past ${(u / Math.sin(Math.PI / 8)).toFixed(0)} m`);

// (d) coarsen at the antimeridian and the poles: outputs the wire then refuses (isValidPosition).
console.log('\n## (d) coarsen() outputs that isValidPosition() refuses, scanning 1 m steps');
for (const g of [500, 2000, 5000, 10000]) {
  let badLon = 0, firstLon = null, badLat = 0, firstLat = null;
  for (let i = 0; i <= 20000; i++) {
    const lon = 180 - i / 111_320; // 20 km west of the antimeridian, at the equator
    const c = coarsen(-16.8, lon, g); // Fiji's latitude (Taveuni straddles 180)
    if (!isValidPosition(c)) { badLon++; firstLon ??= lon; }
    const lat = 90 - i / 111_320;
    const c2 = coarsen(lat, 0, g);
    if (!isValidPosition(c2)) { badLat++; firstLat ??= lat; }
  }
  const lonStep = g / (111_320 * Math.cos((coarsen(-16.8, 179.9, g).lat * Math.PI) / 180));
  console.log(`${g} m grid: ${badLon} of 20,001 points in the last 20 km before 180°E come out past 180 (lon step ${lonStep.toFixed(5)}°, ${(180 / lonStep % 1).toFixed(3)} of a cell left over); ${badLat} points within 20 km of the North Pole come out past 90°`);
  // and the same with the wrap
  let still = 0;
  for (let i = 0; i <= 20000; i++) if (!isValidPosition(coarsenSafe(-16.8, 180 - i / 111_320, g)) || !isValidPosition(coarsenSafe(90 - i / 111_320, 0, g))) still++;
  console.log(`   with coarsenSafe (wrap + clamp): ${still} refused`);
}
// Two neighbours across 180 at Taveuni, 200 m apart: same cell?
{
  const a = coarsen(-16.8, 179.9991, 500), b = coarsen(-16.8, -179.9991, 500);
  console.log(`Taveuni, two points 200 m apart across 180°: ${JSON.stringify(a)} vs ${JSON.stringify(b)}; distance between reported centres ${metresApart(a, b).toFixed(0)} m`);
}

// (e) Real cell dimensions (Vincenty) of the "500 m" grid by latitude.
console.log('\n## (e) The "500 m" cell measured on WGS84, by latitude (N-S height x E-W width)');
for (const lat of [0, 30, 45, 60, 70, 80, 85, 89.5]) {
  const c = coarsen(lat, 10, 500);
  const latStep = 500 / 111_320;
  const lonStep = 500 / (111_320 * Math.max(Math.cos((c.lat * Math.PI) / 180), 0.01));
  const h = vincenty({ lat: c.lat - latStep / 2, lon: c.lon }, { lat: c.lat + latStep / 2, lon: c.lon }).d;
  const w = vincenty({ lat: c.lat, lon: c.lon - lonStep / 2 }, { lat: c.lat, lon: c.lon + lonStep / 2 }).d;
  console.log(`${lat}° | ${h.toFixed(0)} x ${w.toFixed(0)} m | area ${(h * w / 250000 * 100).toFixed(0)}% of 500x500`);
}

// (f) The precision ring today vs the region the cell covers.
console.log('\n## (f) What the 500 m ring (streets.ts:120-129 radius = precision_m; Radar.svelte:85) covers');
console.log(`cell 500x500 = 0.250 km²; farthest corner from centre = ${(250 * Math.SQRT2).toFixed(0)} m; ring area = ${(Math.PI * 0.5 * 0.5).toFixed(3)} km² (${(Math.PI * 0.25 / 0.25).toFixed(2)}x the cell)`);
console.log(`with 100 m hysteresis: farthest raw fix from the shown centre = ${(Math.SQRT2 * 350).toFixed(0)} m (inside the 500 m ring)`);
console.log(`share of a 500 m cell within w of an edge (where a standing phone flaps today): w=10: ${((1 - (480 / 500) ** 2) * 100).toFixed(0)}%, w=20: ${((1 - (460 / 500) ** 2) * 100).toFixed(0)}%, w=40: ${((1 - (420 / 500) ** 2) * 100).toFixed(0)}%, w=60: ${((1 - (380 / 500) ** 2) * 100).toFixed(0)}%`);
