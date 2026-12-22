# S2–S3 · Perspective 01: rendering and GPU

**Seat.** How freshness (S2) and position quality (S3) are drawn, and what drawing them costs: the
neutral palette and *shape before tone*, per-update and per-frame cost on the streets (MapLibre 6.16),
the radar's SVG under the compass, and the floor device.

**Read.** `relay/integration` at `0e52c0bf` (worktree `maps/program`): `web/src/lib/map/blips.ts`,
`web/src/lib/grid/layers/streets.ts`, `web/src/lib/components/map/Radar.svelte`,
`web/src/routes/terminal/map/+page.svelte`, `web/src/lib/terminal/{position,presence,session,board}.svelte.ts`,
`web/src/lib/grid/layers/ages.ts`, `web/src/lib/terminal/tokens.css`, `docs/design/{map,panel}.md`, and
MapLibre's own source as installed (`node_modules/maplibre-gl/src`, 6.16.0; `@maplibre/geojson-vt` 6.3.0).

**Not re-reported.** LF2, LF3, LF5, LF11, LC3, LC4, LC6, LF1, LF7 and M7 are with the fix lane. This
document gives the model their fixes should land in: LF3's "stale" stroke, LC3's self age, LC4's
last-known and LF5's undated fix are each one row of the table in §1.1.

**Spikes run** (scratchpad, which a reboot clears; Apple M2, Node 22, machine under load average
5–15 from other agents, so every timing is a median of 200–600 runs):
- `spike.mjs` covers four things:
  - A: what one tick of today's `draw()` sends;
  - B: an hour on a watch under three update strategies;
  - C: the radar per compass event;
  - D: cell flapping, and how often the accuracy ring changes.
  It reads `@maplibre/geojson-vt` from the worktree.
- `contrast.mjs` (E) computes WCAG contrast from `tokens.css` itself.
- Paths: `/private/tmp/claude-501/s/156788833184/scratchpad/audit-01/spike.mjs` and
  `/private/tmp/claude-501/s/156788833184/scratchpad/audit-01/contrast.mjs`.
- Run with `node spike.mjs <worktree>` and `node contrast.mjs <tokens.css>`. The outputs are
  `result.json` and `contrast.json` beside the scripts.

No build, browser or device was run, as briefed. Every frame-count claim below is therefore LIKELY
until the measurements in §4 run.

---

## 1. The best approach

### 1.1 One glyph table, drawn the same on every surface

S2 decides the thresholds. This seat decides how each row *looks*, and the rule that makes the look
robust: **freshness changes shape, never opacity or brightness; state keeps its hue in every band.**

| Band (S2 owns the numbers; today's in brackets) | Glyph: streets, radar, list and board | Map label | List or board words |
|---|---|---|---|
| **fresh** (age < 60 s) | solid disc | callsign | `12s ago` |
| **aging** (60–300 s) | annulus: the disc with a ground-coloured hole at about 45% of its radius. Same outer size, so the tap target does not shrink | callsign | `3 min ago` |
| **stale** (≥ 300 s, still on the board or presence) | hollow ring with a 2 px stroke in the state hue | callsign · `6m` | `6 min ago · call first` [invariant 7] |
| **last-known** (presence or board lost them; held until stand-down or the watch closes) | broken ring of four arcs | callsign · `last 14m` | `last heard 14 min ago` |
| **undated** (a person's fix with no time: today's LF5 `at: null`) | hollow ring with a cross. This is the ages layer's mark for *no date* (`ages.ts:21-26`; map.md §8: "unknown is not old") | callsign · `time ?` | `time unknown` |

**The rest of the mark grammar:**
- **Self** is a bullseye: a ring with a centre dot, in ink. It is the only glyph with a centre dot,
  because map.md §8 says *a dot in a circle reads as here* (`map.md:441-445`), and only your own raw
  fix earns *here*. Your lost fix takes the band glyph of its last fix time (LC3's fix).
- **A place** (destination) is a filled ink square on the streets as well as on the radar. Squares
  are places on the grid (`map.md:438-440`). Today the streets draw it as a hollow ink circle
  (`streets.ts:244, 250-251`), which is exactly what LF3's hollow stale operator will look like.
- **Distress** keeps a static alarm ring of 2.5 px at radius 13 around whatever band glyph its
  sender has. It is never banded and never faded, on both renderers. Its one motion lives in DOM
  chrome (an edge arrow or corner readout), never in the GL canvas (§1.3, R3).
- **Overdue needs a shape of its own.** Today out and overdue differ by hue alone:
  - 1.06:1 in luminance in the default palette, and 1.40:1 in Low signature (E).
  - Proposal: a short bar above the glyph, since panel.md says overdue "rises". The accessibility
    seat and the decided-record seat own the choice. The render cost is one more SDF image.
- **Precision ring** (another person's `precision_m > 0`):
  - a 2 px line in `--t-muted` (7.75:1 default, 4.83:1 Low signature), and no fill;
  - neutral, because precision is a property of the fix, not a watch state.

**One grammar across both maps.** Solid means current, hollow means old, crossed means no date.
The grid's ages family already uses it in squares (`ages.ts:21-26`). The live map uses it in circles.
The grid draws no people, so S2's grid row is that family: one meaning in two shapes.

**One module produces it.** `blips.ts` (or `@navcom/core`) exports:
- `band(fixAt, now, ctx)`;
- `nextChange(fixAt, now)`;
- `glyphOf(kind, band)`;
- the glyph geometry as plain path data.

That path data generates three things:
- the SDF images for MapLibre, drawn on a canvas at mount the way `hatch()` already is
  (`streets.ts:311-318`);
- the radar's `<symbol>` definitions;
- a 12 px inline `<use>` beside each row in the blip list and the watch board's fix line
  (`watch/+page.svelte:965-969`).

A parity test holds all three to the same id (§4, M-d).

### 1.2 The streets: derive on the clock, draw on change

1. **Keep a clock for deriving, never for drawing.**
   - Today `blips` is derived from `nowS` (`+page.svelte:57, 65-71`), so the draw effect
     (`:212-214`) re-sends all four sources whole every 5 s (LF23).
   - Keep a tick of 1–5 s that recomputes every blip's drawn record, `{glyph, hue, label, ring}`.
     It costs 0.008–0.04 ms of JS for 6–100 blips (A, `build_ms`).
   - **Diff each feature by id against what was last pushed**, and touch MapLibre only for features
     whose drawn record changed.
   - The tick is the safety net. A transition-only scheduler (rejected below) fails silent: a
     missed boundary is a blip that never goes hollow.
2. **Give the `blips` source `promoteId: 'id'`.**
   - Push changes with `updateData` (`geojson_source.ts:319-327`). The worker applies the diff to
     its index (`geojson_worker_source.ts:268-277`) and reloads only the tiles the diff touches
     (`geojson_source.ts:585-606, 630-655`).
   - One moved feature is 170 B and 0.012–0.019 ms against the index. A full `setData` of the same
     source is 1.7–28 KB and 0.035–0.105 ms (B, `keyed_vs_full_*`).
3. **Selection and hover go through `setFeatureState`**, which is main-thread only: `tile.ts:533-560`,
   with no worker round-trip.
   - A tap highlights in the next frame.
   - Glyph and label stay feature properties, because `icon-image` and `text-field` do not accept
     feature-state (style spec `latest.json`: their `parameters` are `["zoom","feature"]`).
   - Bands change about 35–380 times an hour on a 6–25 board (B), so a one-feature `updateData` per
     change is cheap.
4. **Trails:**
   - one LineString per operator, keyed, updated only when that operator's fix arrives;
   - segments only between fixes of 25 m accuracy or better (LF14), which needs the accuracy
     bucket in the payload (§1.4).
5. **Precision rings:**
   - polygons keyed by id, re-sent only when the cell or the accuracy bucket changes;
   - drawn by a `line` layer, and **delete the 0.1-alpha `fill`** (`streets.ts:226`).
   - The fill reads 1.15:1 against the ground (E), so it is invisible. At z15 a 500 m ring is
     276 px in radius, at 1.81 m/px at 40.76°N, so the fill blends a disc wider than a 360 px phone
     for each coarse blip, and pays fill-rate on the floor GPU for nothing.
6. **Labels never set the frame rate:**
   - `blip-label` sets `text-allow-overlap` but not `text-ignore-placement` (`streets.ts:259`).
     Its boxes therefore enter the collision index (`placement.ts:799-831`), and a moving blip hides
     and shows street names.
   - Every such change starts a 300 ms symbol fade (`fadeDuration` default 300, `map.ts:556`;
     `placement.ts:1036-1037, 1325-1327`), rendered at frame rate.
   - Choose between `fadeDuration: 0` and `text-ignore-placement: true` by measurement (M-g). The
     motion test (panel.md:98) already says the fade is decoration.
7. **Print the age on the map only from stale.**
   - The audit's C5 proposal, "age under the callsign from 60 s", changes 939 labels an hour on a
     25-person still board. That is 240 repaints an hour even coalesced to 15 s slots.
   - From 300 s it is 25 changes and 6 repaints (B, `ageLabels`). The aging annulus carries 60–300 s
     without words, and the list carries the seconds.
   - Map ages are whole minutes **rounded up**, never fresher than true.
8. **No continuous animation in the GL canvas, and no tweening between fixes.**
   - Any animated GL layer forces `triggerRepaint` every frame of the whole basemap: `map.ts:4558-4559`
     re-arms while anything is dirty.
   - A slide between two fixes draws a path nobody walked (§5).
9. **Your own blip** (§1.4) moves on a screen-space dead-band, not on every 1 Hz fix.

**The first PR, and why it should not stop there.** Step 1 alone (diff on the tick) removes most of
the cost:
- 7,020 → about 1,480 `setData` calls an hour on a 6-person moving board;
- 3,780 → 136 on a still one (B).

Steps 2–3 are what make a tap immediate and a 100-person night (FIFA, St. Patrick's) cost per change
rather than per board.

### 1.3 The radar: compute on data, rotate on the compass

Today every compass event re-projects every blip and every trail point:
- `place()` runs per point (`Radar.svelte:36-45, 64-70`) with `turn` folded in;
- Chromium pumps orientation at **60 Hz** (`kDefaultPumpFrequencyHz = 60`, `device_sensor_event_pump.h`,
  chromium.googlesource.com, read 2026-12-22).

| Board | Trail points | JS per event (M2) | Attribute writes per event | Attribute text rebuilt per event | Writes per second at 60 Hz |
|---|---|---|---|---|---|
| 6 | 163 | 63–67 µs | 12 | 6.7 KB | 720 |
| 25 | 538 | 191–249 µs | 45 | 22 KB | 2,700 |
| 100 | 2,075 | 0.69–0.92 ms | 176 | 86 KB | 10,560 |

Every write lands in the same inline SVG, so each event re-rasterises the whole radar, and polyline
`points` strings are re-parsed. At 6× (the audit's design point, a proxy for the Redmi) the 25-board
JS alone is 1.1–1.5 ms per event before Svelte and raster. VERIFIED for JS and write counts; LIKELY
for the raster share.

**Do this instead:**
- North-up positions and trail strings are computed **when the data changes**, not when the heading
  does.
- One `<g transform="rotate(−h)">` carries the field, and each label is counter-rotated about its
  anchor: 7 / 26 / 101 writes per event, about 1.4 µs of JS (C, `layered`).
- Events are coalesced to one per `requestAnimationFrame`, with a 1° dead-band and a low-pass filter
  on the unwrapped angle.
- The same unwrapped angle fixes the Go arrow's spin through north: `+page.svelte:431, 485` is LF20,
  owned by S7, and named here only because it is the same number.

**Correct the radar's encoding to match §1.1** (all VERIFIED):
- Freshness by glyph, not by group opacity (`:113, 115`).
- The alarm ring outside anything banded. Today the stale group's `opacity: 0.6` also dims the
  Distress ring at `:91`, against panel.md rule 7: *one colour, one weight*.
- The precision stroke at ≥ 1.5 px and ≥ 3:1. Today it is 0.49 px at 0.3 alpha, which is 1.73:1, so
  "how precise" (map.md §9) is not visible on the radar at all.

### 1.4 Position quality (S3) as drawn

- **Your own mark is drawn from the raw fix**, kept local (LF6 is S3's fix).
  - It moves when the on-screen displacement is at least 3 px. At z15 (1.81 m/px) and a 1.4 m/s
    walk that is one update every ~3.9 s; at z17 about every second.
  - Its accuracy halo comes from `coords.accuracy`, bucketed (10/25/50/100/250/500 m). It grows at
    once and shrinks only when 20% inside the smaller bucket.
  - At 1 Hz over an urban-canyon hour that is **221 ring changes instead of 3,087** (D). Each change
    avoided is a frame avoided.
- **The ring others see is one radius:** `max(cell, accuracy bucket)`.
  - Today an "exact" fix with 60 m of accuracy is drawn as a point (`precision_m: 0`,
    `position.svelte.ts:34-37, 146`).
  - Perspective 8 owns whether the bucket travels in the payload. This seat needs one number, and
    buckets keep ring geometry stable.
- **Coarse cells need hysteresis** (LF13). Standing on a 500 m cell's edge and sampled once a minute
  (`FIX_EVERY_SECONDS`, `HEARTBEAT_SECONDS`):

  | GPS noise σ | No hysteresis | 50 m | 100 m |
  |---|---|---|---|
  | 15 m | 34 flips an hour | 0 | 0 |
  | 60 m | 34 flips an hour | 8 | 2 |

  - Every flip is a 500 m jump on the watch's map, a re-render, and a tell that somebody stands on
    a line.
  - **The honesty bound:** a 500 m-step grid puts the true point within √2 × 250 = 354 m of the cell
    centre (`position.svelte.ts:71-90`). The drawn ring has a 500 m radius (`streets.ts:120-129`).
  - So any hysteresis **≤ 146 m** keeps the ring truthful. 100 m suffices (D).
- **A coarse mark must not read as a point at street zoom.**
  - At z15 the 500 m ring is wider than a phone (276 px radius), and a solid disc at its centre says
    *here*.
  - Follow map.md's mission rule (`:441-445`): a centre symbol only while the ring is within about
    3× the glyph. Past that, the band glyph moves to the ring's edge.
  - This can be written in the style: per-feature `zc` (the zoom where the ring passes 3× the
    glyph), and a `step` on zoom whose outputs compare against `['get','zc']`. That is LIKELY
    feasible; prove it with a render test.
- **No interpolation of any blip between fixes.** Positions snap, and a cell change snaps
  (invariant 1 and map.md §9: "a path nobody walked").
- **Asking for location** (LC6's fix) has a drawn state of its own:
  - a corner control with *off*, *asking*, *searching*, *live*, *lost* and *denied*;
  - *searching* uses panel.md's `Heartbeat` (`panel.md:134`, "the one pulse for unresolved and still
    retrying"): CSS in DOM chrome, compositor-only, never in GL.

### 1.5 Rejected alternatives

**A. DOM markers (`maplibregl.Marker`) for blips.**
- *Tempting:* CSS can draw any glyph, CSS keyframes could drain the aging ring with no JS timer
  (panel.md:446), and hit-testing and ARIA come free.
- *Rejected:* every marker re-positions from JS on every `move` (`marker.ts:402-406`), so N markers
  are N style writes per pan frame.
  - Pan p95 is already 40–53 ms at 6× CPU (M6). Adding 25 per-frame transforms spends the budget
    S5 has to win back.
  - Markers also sit above every GL label, and can trail the canvas by a frame during a pinch.
- One DOM element, the Distress edge arrow, is fine.

**B. A custom WebGL layer (`CustomLayerInterface`) with its own shader.**
- *Tempting:* the cheapest updates, and a GPU-animated draining ring at zero CPU.
- *Rejected* for three reasons:
  1. An animated layer keeps MapLibre rendering every frame, whole basemap included, which runs the
     floor GPU continuously and drains a battery on a night out.
  2. It bypasses `queryRenderedFeatures`, so taps and tests stop working.
  3. Context-loss recovery becomes ours to own, while S5 is still closing LC8.
- It also breaks parity with the radar, which cannot share a shader.

**Also rejected as the primary mechanism: a next-transition scheduler with no tick.**
- It wakes only at the next band boundary: 35–325 wakes an hour (B) instead of 720.
- But every new time-driven rule must register its boundary. Overdue (`entriesAt(now)`,
  `board.svelte.ts:439-449`) is already one that no freshness scheduler would know about.
- A forgotten boundary is a blip that stays fresh, which is invariant 7 failing silently.
- Use it, if at all, as an optimisation under the tick.

---

## 2. Findings

| # | Finding | Evidence | Mark |
|---|---|---|---|
| R1 | Freshness is carried by opacity on both renderers. In Low signature, where state *is* brightness (`tokens.css:162`), an aging *out* blip sits 1.36:1 from a fresh *overdue* one, so freshness and state share one channel and corrupt each other | `streets.ts:252`; `Radar.svelte:113, 115`; E | VERIFIED |
| R2 | Out and overdue differ by hue alone: 1.06:1 in the default palette, 1.40:1 in Low signature. Colour-blind and Low-signature watches cannot separate them at a glance | `streets.ts:241-248`; `Radar.svelte:106-110`; E | VERIFIED |
| R3 | On the radar a stale Distress has its alarm ring dimmed to 60%, because the ring sits inside the group the stale rule fades; the alarm stroke is also only 1.31 px on a 360 px phone | `Radar.svelte:91, 111, 115`; E | VERIFIED |
| R4 | Precision is drawn in the station hue for every state, including a Distress; every hue here is a watch state | `streets.ts:210-214, 226`; `Radar.svelte:112` | VERIFIED |
| R5 | "How precise" is not visibly drawn: the streets fill is 1.15:1, the radar stroke 0.49 px at 1.73:1 (1.59:1 Low signature) | E | VERIFIED |
| R6 | In Low signature the radar's stale stroke is 2.31:1 and the trail 2.14:1, both under WCAG 1.4.11's 3:1 | `Radar.svelte:114-115`; `streets.ts:225`; E | VERIFIED |
| R7 | The destination is a hollow ink circle on the streets and a square on the radar; after LF3's fix, stale people and places will share a shape on the streets | `streets.ts:244, 250-251`; `Radar.svelte:86-87` | VERIFIED |
| R8 | The 5 s tick (LF23), quantified for one hour (B; each `data` event calls `_update` → `triggerRepaint`, `map.ts:902-903, 4400-4405`, so each is at least one full basemap frame). Diff on the tick keeps 1,484, 4,443 and 136 | see the table below the findings | VERIFIED (model), LIKELY (frames per call) |
| R9 | The worker's share of a full `setData` is small: 0.13–0.97 ms for 1–100 blips (geojson-vt index plus four z15 tiles), 0.68–159 KB serialised. **The cost that matters is frames and fades, not the worker** | A | VERIFIED (M2), LIKELY at 6× |
| R10 | Blip labels enter the collision index, so moving blips toggle street names and each toggle runs a 300 ms fade at frame rate | `streets.ts:259`; `placement.ts:799-831, 1036-1037, 1325-1327`; `map.ts:556` | LIKELY (code-read; frames unmeasured) |
| R11 | The radar re-projects everything at 60 Hz under the compass: 2,700 writes per second at 25 blips | §1.3; C | VERIFIED (JS), LIKELY (raster) |
| R12 | An age printed from 60 s costs up to 240 repaints an hour on a still 25-board; from 300 s, 6 | B `ageLabels` | VERIFIED (model) |
| R13 | Coarse cells flap 22–34 times an hour at an edge; 100 m of hysteresis brings that to ≤ 2 and stays inside the ring's honesty bound of 146 m | `position.svelte.ts:71-90`; D | VERIFIED (model, arithmetic) |
| R14 | A 1 Hz accuracy ring changes 3,087 times an hour; bucketed with hysteresis, 221 | D | VERIFIED (model) |
| R15 | A coarse blip's ring at z15 is wider than a phone, and its solid centre disc reads as *here* | arithmetic at 1.81 m/px; `map.md:441-445` | VERIFIED |
| R16 | Three freshness tables plus a stale doc figure. S2 is consolidating them; the renderer needs `band` and `nextChange` from one place | `blips.ts:44-56` (60/300); `internal/last-known.ts:184-187` (one check-in interval); `presence.svelte.ts:38, 72` (180 s, LC4); `Radar.svelte:8` and `map.md:1060` ("three minutes") | VERIFIED |
| R17 | The streets read the tokens once, at mount; a signature change does not repaint them (LF23, S6's) | `streets.ts:204-209` | VERIFIED |

**R8 in detail: one hour on a watch, today and with a diff on the tick.**

| Board | Redraw events | `setData` calls | Diff on the tick keeps |
|---|---|---|---|
| 6, moving | 1,755 | 7,020 | 1,484 |
| 25, moving | 4,290 | 17,160 | 4,443 |
| 6, still | 945 | 3,780 | 136 |

---

## 3. Risks

**R: robustness.**
- **R-a. Diff cache drift.** The cache must be dropped on every style load. On the OpenFreeMap path
  the blip sources are added only after `style.load` (`streets.ts:304-310`), and any `addSource`
  restarts the source. A cache that believes it already pushed would never push again. Reset on
  `style.load` and on the source's `dataabort`.
- **R-b. Generated glyphs vanish with a style change.** Regenerate them in the existing
  `styleimagemissing` handler (`streets.ts:316-318`), as the hatch is.
- **R-c. Unique ids.** `updateData` throws on a source whose ids are not unique
  (`geojson_source.ts:594-595`; `geojson_source_diff.ts:94-97`). `watchBlips` already dedupes asks against entries
  (`blips.ts:91`). A test must hold it, with the same operator in `entries` and the private team's
  kept list (`board.svelte.ts:439-449`).
- **R-d. Context loss** (S5). MapLibre re-applies feature-state to reloaded tiles
  (`tile_manager.ts:327-330, 752`). The diff cache survives, because it is JS. LIKELY fine; test
  with `WEBGL_lose_context`.

**E: error handling and reporting.**
- **E-a. A renderer that stops updating freezes glyphs in their last band**, and a fresh disc frozen
  is invariant 7 failing silently.
  - Listen for the source's `error`. On failure, fall back to one full `setData`.
  - Keep a *drawn-at* watchdog: if no update has landed past the next due transition plus 10 s, show
    the radar or a corner readout `MAP NOT UPDATING`.
  - The list beside the map, fed by the same table, stays the truth.
- **E-b. Compass permission refused or absent.** The radar stays north-up and says so; the existing
  `start()` returns false (`compass.svelte.ts:29-47`). "Use compass" only where events report values
  (LF23, S7's).

**X: edge cases.**
- **X-a. Clock steps.** Ages from receipt should use a monotonic clock (`performance.now()` offsets)
  inside a session. If the device clock is set back, `Math.max(0, now − at)` (`+page.svelte:103`)
  draws everything fresh. That belongs to perspective 8; the renderer must consume whatever S2
  exports, not `Date.now()`.
- **X-b. Background tab.** Timers are throttled and `requestAnimationFrame` is paused, so on
  `visibilitychange → visible` the table must be recomputed **before** the first frame. Otherwise
  the first frame shows the bands from when the tab was hidden. LIKELY; Chrome's intensive timer
  throttling, not re-read today.
- **X-c. A still phone the OS stops giving fixes to.** If watchPosition goes quiet while somebody
  stands still, fix-time dating (LF4's fix) turns a living, still operator hollow at 300 s. S2 needs
  a *confirmed at*, or a `getCurrentPosition` on the still beat. LIKELY; perspectives 4 and 8.
- **X-d. Two people at one point.** Glyphs overlap, and labels already overlap by design
  (`text-allow-overlap`). Distress draws on top (sort key) and is never clustered.
- **X-e. Undated and Distress together** (LF5). Crossed ring plus alarm ring: both shapes, no
  conflict.
- **X-f. Very large rings** (10 km `ROUGH_GRIDS`). A line layer draws only the stroke; no fill means
  no full-screen blend.

---

## 4. Cost

| Line | Today | With §1 | Notes |
|---|---|---|---|
| Code, streets line (`budget.mjs`, 460,708 B, paid on opening the map) | — | +≈ 2 kB min (glyph generator, per-feature diff, watchdog) | LIKELY; `npm run verify` decides |
| Code, map route (radar, shared table) | — | +≈ 1 kB min (`<symbol>` set, layered rotation, `band` and `nextChange`) | LIKELY |
| Deleted | the `spread` fill layer; the opacity rules; three freshness tables become one | | *prefer deleting a rule* |
| Data to the worker per change | 1.7–28 KB for `blips` alone, 10.7–159 KB for all four sources, every 5 s | 170 B per moved feature | B, A |
| GPU | `spread` fill blending up to a screen-sized disc per coarse blip | about 46 KB of SDF atlas (6 glyphs, 48 × 48 at 2×); line rings | LIKELY |
| Frames per hour, 6-board | ≥ 1,755 (moving), ≥ 945 (still), plus 300 ms fades | ≈ 760 (moving: the fixes themselves), ≈ 130 (still) | B; frames per call unmeasured |
| Radar under the compass, 25-board | 2,700 attribute writes per second, 22 KB of strings per event | ≤ 1,560 transform-only writes per second, rAF-coalesced and dead-banded: near 0 while the phone is still | C |
| Battery | continuous 5 s GL redraws while the map is open | GL redraws only on a drawn change | measured by M-a |
| Hosting | 0 | 0 | nothing leaves the phone |

## 5. Measurements that will prove it (built artifact, then the Redmi)

- **M-a. Idle frames.**
  - *Setup:* a still seeded board of 6 (the e2e harness the audit used); count `render` events
    through a test hook for 120 s.
  - *Target:* ≤ 2 frames a minute between band changes. Today: ≥ 12 a minute from the tick alone.
- **M-b. Frames per fix.**
  - *Setup:* one mover sends a fix.
  - *Target:* ≤ 3 frames, and no 300 ms fade train, with M-g's choice in place.
- **M-c. Radar under the compass.**
  - *Setup:* Playwright dispatches `deviceorientationabsolute` at 60 Hz on a 25-board.
  - *Target:* no long task, scripting ≤ 2 ms a second.
  - *On the Redmi* (device job, 7.1): frame p95 ≤ 17 ms with the compass on, held to the grid's M5.
- **M-d. Parity.**
  - *Check:* for every (kind × band × state), the streets feature's `glyph`, the radar's `<use href>`
    and the list's `<use>` name the same id.
  - *How:* a unit test over `glyphOf`, plus a built-artifact test that fakes the clock (`page.clock`)
    past 60 s and 300 s and reads both renderers.
- **M-e. Contrast in CI.** `contrast.mjs` becomes a unit test over `tokens.css`. Every glyph stroke
  and ring is ≥ 3:1 against the ground in both signatures, and **no freshness band changes a state
  hue's luminance** (R1 cannot return).
- **M-f. Properties.**
  - The band is monotone in age between fixes.
  - The Distress ring's paint is identical in every band, on both renderers (R3 cannot return).
  - `nextChange > now`.
- **M-g. Fade.** M6's pan p95 and M-b's frame count with `fadeDuration: 0` against 300, and with
  `text-ignore-placement` against without. Choose by numbers.
- **M-h. Hysteresis.** A seeded GPS-noise replay at a cell edge sends ≤ 2 cell changes an hour, and
  the drawn ring always contains the replayed true point. It runs against `coarsen` and the
  renderer's ring together.

## 6. Doctrine notes

- **Invariant 7.**
  - A glyph is a claim about age, so the renderer's own failure to update must show (E-a).
  - Map ages round **up**.
  - *Stale reads "call first"* belongs to the list and board words, not to the map label, which has
    no room. The map label says the age.
- **Invariant 1 and map.md §9.**
  - No tweening, no dead reckoning, no smoothing of others' positions.
  - Trails only from fixes good to 25 m.
  - The self dead-band is screen-space and local, so it changes nothing that leaves the phone.
- **Invariant 2 and panel.md rule 7.**
  - The alarm ring is never banded or faded.
  - The alarm's motion lives in DOM chrome. An animated GL layer would make the whole basemap
    re-render every frame, which is a cost argument and a sealed-channel argument at once.
- **panel.md P4 and the motion test** (`panel.md:98, 446`). Bands are discrete readouts, not
  motion, so no JS timer drives anything continuous. The audit's "ring that empties as the fix ages"
  (C5) is declined in favour of the annulus: the static version is equally true at the resolution a
  watch acts on.
- **Shape before tone** (`ages.ts:21-26`, `map.md:438-445`).
  - **Owner and decided-record question:** on the grid *the circle is a mission's alone*, while the
    live map draws people as circles. The grid shows no people today, but the grid-to-streets
    handoff (item 1.1) will put both in one view. Somebody must decide the person shape before
    that, and this table is built so the glyph family can be swapped in one module.
- **Low signature.** Freshness by shape is what keeps Low signature's *state by brightness* honest
  (R1). Tone-only differences there are under 1.5:1.
- **A/B handoff.** The annulus against a smaller solid disc for *aging* (the ages family's middle
  class) is a clean pair for instrument W, at the Redmi's size, in both signatures.
- **No rule added.** This deletes three things: a layer (the `spread` fill), an encoding (opacity),
  and two of three tables.

## 7. Confidence

| Topic | Confidence | Basis |
|---|---|---|
| The encoding findings (R1–R7, R15, R16) and the grammar | **High** | read in code and measured from the tokens |
| The update-cost model (R8, R9, R12–R14) | **High** | the call counts. Per-call worker cost is high on the M2 and medium at 6× |
| Frames and fades per update (R10; frames in R8 and §4) | **Medium** | read in MapLibre's source, not yet counted; M-a, M-b and M-g settle it |
| Radar raster cost under the compass | **Medium-low** | the JS and write counts are measured; the SVG re-raster is not |
| The coarse-mark-at-zoom expression in §1.4 | **Medium** | legal by the style spec's expression rules as read; needs a render test |
