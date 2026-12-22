# S2 and S3, perspective 02: GIS, cartography and geodata

The geometry of coarsening and accuracy:
- the 500 m grid and the 2–10 km rough grids, at every latitude, at 180° and at the poles;
- edge flapping and how hysteresis should work (LF13);
- what a precision ring means (claim 11: coarsening against GPS accuracy);
- distance and bearing, and how precise their readouts can honestly be (LF6, `lookup.ts`, `geometry.ts`);
- the "moved" threshold against GPS wander (LF14);
- for S2, how age turns into distance.

Written 2026-12-22 against `relay/integration` at `0e52c0bf`, read-only. Four node spikes were run.
They use verbatim copies of the code under audit, checked line by line against the source, and their
scripts and outputs are in [`02-gis-spikes/`](02-gis-spikes/). There was no build, no browser and
no device run.

**How the spikes model GPS error.**
- Error is first-order Gauss-Markov, AR(1), on each axis. Four profiles are anchored to published
  urban smartphone measurements:
  - **open:** σ 3.5 m per axis, about 5 m RMSE, correlation time τ 30 s;
  - **urban:** σ 8.5 m, about 12 m RMSE, τ 60 s;
  - **canyon:** σ 17.7 m, about 25 m RMSE, τ 120 s;
  - **indoor:** σ 32 m, about 45 m RMSE, τ 300 s.
- **Sources.**
  - Merry & Bettinger, *Smartphone GPS accuracy study in an urban environment*, PLOS ONE 14(7),
    2019. It reports RMSE of 2.4–6.3 m at open monuments and 7.4–22.8 m near buildings and trees.
    https://pmc.ncbi.nlm.nih.gov/articles/PMC6638960/, read 2026-12-22.
  - Palathinkal et al., *Evaluating Smartphone GNSS Accuracy for Geofenced 6 GHz Operations*,
    arXiv 2603.26706, 2026. It reports a median accuracy of 10.3 m in dense urban areas and 29–48 m
    indoors. https://arxiv.org/html/2603.26706v1, read 2026-12-22.
- **What is assumed.** The magnitudes of these profiles are an assumption, so they are marked LIKELY.
  The conclusions are checked across the whole range, from σ 3.5 to 32 m and τ 30 to 300 s.

**Not re-reported here.** LF2, LF3, LF5, LF11, LC3, LC4, LC6, LF1, LF7 and M7 are with the fix agents.
§2.10 says where their fixes sit in the model.

---

## 0. Three recommendations

1. **Keep the fixed public grid, and hold the reported cell with spatial hysteresis.**
   - **The rule.** The phone keeps reporting its current cell until the raw fix is more than
     **0.2 of a cell** outside it: 100 m for the 500 m grid.
   - **Today, measured** (spike 1):
     - a phone standing still within 10 m of a cell edge in a city sends 10–22 cell changes an hour;
     - one hour of those samples places the person to **±2–9 m of the cell line**;
     - a walker on a street that runs along a cell line sends 11 changes in 2 km, where 4 would be
       right.
   - **With a 100 m margin:**
     - **zero** flips in the open, urban and canyon profiles;
     - 0.1 an hour indoors;
     - 3.8–4.0 changes in 2 km.
   - **The ring stays true.** The farthest the raw fix can be from the shown centre becomes
     √2 × 350 = **495 m**, inside the 500 m ring, so `precision_m` stays an honest bound.
   - **Rejected:**
     - a grid offset drawn afresh at each sign-on, the audit's owner option in C10. Measured, it
       narrows a stationary person to **77 × 77 m within 10 nights**.
     - fresh noise per report. Averaging one hour of heartbeats recovers the point to **68 m**.
   - **Order.** Raw-local display (LF6) must ship first, or with it. Hysteresis widens the error
     in your own coarsened position from 354 m to 495 m.
2. **One number for "how far it may be from where it is drawn", and every readout honours it.**
   - **The formula.** r95 = (cell bound) + 1.62 × (the phone's own 68% accuracy). The accuracy
     is carried on the wire as a new optional field, `accuracy_m`, added inside the sealed payload
     (perspective 12's wire contract).
   - **The word "exact" goes.** Today a fix with 499 m accuracy is sent as `precision_m: 0`. That
     makes it "exact", drawn with no ring, eligible for the watch's trail and pinned at street zoom
     (spike 2d).
   - **Readouts are gated on the combined uncertainty u:**
     - **Distance** is rounded to that uncertainty.
     - **A compass point** shows only past 2.61 u. Today, from your own coarsened cell, the point
       to a place 800 m away is wrong **20% of the time**, and **32% at 500 m** (spike 4b).
     - **"From the state border where you are"** must not print "about 150 m" off a fix that can
       be 354 m wrong (`AreaPanel.svelte:109` via map `+page.svelte:406`).
3. **"Moved" means displacement the fix's own accuracy cannot explain.**
   - **The rule:**
     - moved if d ≥ max(15 m, 2 × accuracy);
     - or d ≥ 15 m with `coords.speed` ≥ 1 m/s, where the platform gives a speed;
     - a still re-send repeats the point already sent, with a new time;
     - the trail takes only fixes with accuracy of 25 m or better;
     - the rough grid is chosen from the **worst accuracy of the last 300 s**.
   - **Measured, for a phone standing still** (spike 3):
     - **moved sends:** 35 → 8 an hour urban, 77 → 5 canyon, 98 → 3 indoor;
     - **the watch's phantom trail:** 107 → 40 m every 10 min urban, 347 → 39 m indoors;
     - **following a walker:** unchanged, with a lag p95 of 34 m against today's 32 m urban.
   - **The audit's own suggestion, max(15, accuracy), does nothing in the commonest case.** Urban
     accuracy is 12.9 m, which is under 15.
   - **Rough grids** stop switching 15–17 times an hour near 500 m accuracy. They switch 1.3–3.4
     times (spike 2c).

---

## 1. Findings

Each finding gives its evidence and is marked VERIFIED (code read, or a measurement on the copied
code) or LIKELY (it depends on modelled parameters or on code that was not read).

### F1. The 500 m grid flaps at cell edges (LF13). VERIFIED as mechanism; magnitudes LIKELY

- **Mechanism.** `coarsen()` rounds to the nearest grid node (`position.svelte.ts:71-91`).
  `fixDue()` then treats any change of cell as moved (`session.svelte.ts:303-306`). A coarse sharer
  is sampled on a 60 s beat (`:282`, `:392-417`) and on the peers' 60 s heartbeat
  (`presence.svelte.ts:29`, `session.svelte.ts:726-737`). Every flip that lands on a beat leaves
  the phone.
- **Measured** (spike 1 A, one hour standing still, 60 s samples, 300 runs each):

| Profile | d from edge | Raw flips/h | Cell-change sends/h | Observer sees two cells in the hour |
|---|---|---|---|---|
| urban | 0 m | 207 | 22.5 | 100% |
| urban | 10 m | 105 | 10.6 | 100% |
| urban | 20 m | 11.5 | 0.9 | 38% |
| canyon | 20 m | 79 | 8.5 | 99% |
| canyon | 40 m | 9.5 | 1.0 | 40% |
| indoor | 40 m | 44 | 5.3 | 90% |
| indoor | 80 m | 3.9 | 0.4 | 16% |

- **How much of the city that is.** The band within *w* of an edge is 1 − ((500 − 2w)/500)² of a
  cell: 15% at w = 20 m (urban), 29% at 40 m (canyon) and 42% at 60 m (indoor) (spike 4f). **One
  standing operator in six to two in five flaps.**
- **Corners.** A phone standing 20 m from a corner in a canyon shows the observer three or more
  cells in 97% of hours (spike 1 B).
- **Grid-plan streets.** The grid's lines are lines of constant latitude and longitude, so in a
  north-south and east-west street plan a street can run along a cell line for its whole length.
  This is the case in Chicago, Philadelphia and most of the US West; Manhattan's 29° rotation
  spares it.
  - Walking 2 km on such a street, today sends 11.2 cell changes in urban conditions (p95 15) and
    8.6 in a canyon, where 4 is right (spike 1 C).
  - With a 100 m margin it sends 3.8–4.0 (p95 4).

### F2. The flapping is itself a precision leak. VERIFIED by simulation

- **What the observer knows.** An observer who sees both cells knows the person is near the line.
  The share of samples in each cell then says how near: P(far cell) = 1 − Φ(d/σ).
- **The test.** An observer assumes σ = 10 m and inverts one hour of samples (spike 1 D):

| Profile | True d | Hours with a flip | Median error of the estimate | p90 |
|---|---|---|---|---|
| urban | 5 m | 100% | 1.7 m | 4.7 m |
| urban | 10 m | 100% | 2.2 m | 6.4 m |
| canyon | 10 m | 100% | 4.3 m | 8.3 m |
| canyon | 20 m | 100% | 8.9 m | 13.3 m |

- **What it means.** "About 500 m, a neighbourhood rather than a doorway" (`position.svelte.ts:31-32`)
  becomes, for a stationary person near an edge, **a strip a few metres wide**. Near a corner it
  becomes a box of that size.
- **Who is affected.** Exactly the people who chose coarse because where they stand matters,
  including at home. This is the "precision leak" half of LF13, and it is the stronger reason to
  fix it.

### F3. What the ring means today is wrong in both directions (claim 11). VERIFIED

**Too big for a cell:**
- The street map draws a circle of radius `precision_m` (`streets.ts:120-129`, `:355`). The radar
  does the same (`Radar.svelte:85`).
- A 500 m cell's farthest corner is 354 m from its centre. The ring covers **3.14 times the cell's
  area** (spike 4f).

**Absent for "exact", however wide the fix:**
- `gridFor('exact', accuracy)` returns 0 for any accuracy up to 500 m (`position.svelte.ts:51`).
  So the wire says `precision_m: 0` for a fix whose 68% radius is 499 m, which is a 95% radius of
  809 m (spike 2d).
- **Every reader then treats it as exact:**
  - no ring (`streets.ts:355`, `Radar.svelte:85`);
  - "exact" in text (`fix.ts:26-28`, `internal/raise.ts:29`, `InternalMission.svelte:344`, `:466`);
  - six decimal places (`fix.ts:20-22`);
  - an OSM pin at zoom 17 (`fix.ts:41-45`);
  - a point on the watch's trail (`board.svelte.ts:198`).
- **When it happens.** Browsers fall back to Wi-Fi or cell positions of 30–500 m indoors and
  whenever GNSS is cold. Precision chosen as exact plus a phone in a building is the ordinary case.

**The rough grids label against the 68% radius:**
- `gridFor` compares the 68% accuracy with the cell size (`position.svelte.ts:51-52`), so a 2 km
  label goes on a fix whose 95% radius is 3.2 km.
- Both platforms define accuracy at 68%:
  - W3C Geolocation §6.6: "the 68% confidence level";
    https://www.w3.org/TR/geolocation/, CRD 2026-12-22, read 2026-12-22.
  - Android `Location.getAccuracy()`: "68th percentile";
    https://developer.android.com/reference/android/location/Location#getAccuracy(), read 2026-12-22.

### F4. Four coarsening paths, three rules. VERIFIED

| Path | Rule | Accuracy used? |
|---|---|---|
| `position.svelte.ts:146`: the live watch | `gridFor(choice, accuracy)` | yes |
| `internal/api.ts:42-47`: the Android hourly wake, `shareFixNow` | 500 or 0, by choice | **no**: the caller cannot pass it, so a network fix 1.5 km wide goes as "exact" or "about 500 m" |
| `internal/spot.ts:29`: spot reports | `max(500, precision_m)` re-snapped | inherits |
| `console/position-once.ts:18-25`: the landing page's one-shot | its own copy of the 500 m snap | no (not sent; display only) |

**The rule.** One function, in `packages/core`, used by all four. It also gains the 180° and pole
handling from F8.

**Budget note.** The root console is at 58.5 of 60 kB (CLAUDE.md). The shared snap is about 0.2 kB,
so `position-once.ts` must import only that, not the terminal module. That is probably why the copy
exists.

### F5. Your own readouts come from your coarsened self (LF6, measured). VERIFIED code; impact measured

**The chain in the code:**
- `position.current` is the coarsened fix (`position.svelte.ts:146`).
- The self blip is that fix (`blips.ts:134`).
- From it come:
  - **Distance**: map `+page.svelte:429`, `:461`;
  - **Way**: `:98`, `:432`;
  - the radar's centre (`:92`);
  - **the mission area's "from the state border where you are"** (`:406` → `AreaPanel.svelte:51`,
    `:109`).

**What it costs** (spike 4b; 20,000 trials per row; a place at true distance D; own fix 15 m
accuracy):

| D | Compass point wrong, from the cell | Same, from your own fix | Distance error p95, cell / own fix |
|---|---|---|---|
| 150 m | 73% | 7% | 249 / 19 m |
| 500 m | 32% | 2% | 252 / 19 m |
| 800 m | 20% | 1% | 253 / 19 m |
| 1.3 km | 12% | 1% | 255 / 19 m |
| 5 km | 3% | 0% | 255 / 19 m |

**The border readout is the sharp case.** "About 150 m from the state border, where you are", from a
fix that can be 354 m off (495 m with hysteresis, 1.4–7 km on a rough grid), can put somebody on the
wrong side. The area panel exists for border-crossing missions.

**Related, on the watch.** `nearestTo()` (`floor.ts:101-115`) ranks who an Assist goes to by the
distance between centres. It ignores each fix's precision: a coarse operator whose centre is 400 m
away can truly be 750 m away and still rank ahead of an exact one at 600 m. The watch decides, so
this is about showing honestly, not routing (§2.7).

### F6. The 15 m "moved" threshold sits inside GPS wander (LF14). VERIFIED mechanism; magnitudes LIKELY

- **The code.** Exact sharers beat every 15 s (`session.svelte.ts:287`) and send when
  d ≥ 15 m (`:289`, `:304-305`). Every sent exact fix becomes a trail point on the watch
  (`board.svelte.ts:197-203`).
- **Measured**, standing still for one hour (spike 3), as moved sends per hour, out of 240 beats:
  - open: 1.3;
  - urban: 34.8;
  - canyon: 77.4;
  - indoor: 97.7.
- **What the watch draws from that, in 10 minutes:** 17, 109, 261 and 347 m of path nobody walked.
- **The audit's max(15, accuracy) leaves urban unchanged.** Urban accuracy is 12.9 m, so the 15 m
  floor binds. It only helps in canyons and indoors.

### F7. The rough grid switches on accuracy without memory, and stacks on Android's own grid. VERIFIED / LIKELY

- **Switching.** `gridFor` is re-evaluated on every fix (`position.svelte.ts:146`). With accuracy
  hovering near 500 m, which is ordinary for network positions indoors, the grid changes
  **7.5–17.2 times an hour** at the beats (spike 2c). Each change is a send and a 500 m ↔ 2 km jump
  on the watch.
  - Choosing the grid from the worst accuracy of the last 300 s cuts that to **1.3–6.2**.
  - A plain 70% step-down threshold did not help (9.6–12.0): excursions above 500 m are brief, and
    stepping up at once catches every one.
- **Double snapping (LIKELY).** Android's "approximate location" is already snapped to a grid by
  `LocationFudger`:
  - the grid is 2 km by default (`DEFAULT_COARSE_LOCATION_ACCURACY_M = 2000.0f`), with a slowly
    drifting offset of σ = cell/4;
  - sources:
    https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/services/core/java/com/android/server/location/fudger/LocationFudger.java
    and `.../location/injector/SystemSettingsHelper.java`, both read 2026-12-22;
  - NavCom then snaps that point again onto its own 2 km grid;
  - modelled with Android's grid at an unknown phase, the result is |output − truth| median 1.17 km,
    **p95 2.27 km and worst 4.0 km**, labelled `precision_m: 2000` (spike 2e).

### F8. 180° and the poles: outputs the wire refuses. VERIFIED

- **Past 180°.** `coarsen()` can return longitudes past ±180. On the 5 km grid at Fiji's latitude,
  47 of 20,001 one-metre steps in the last 20 km before 180°E come out past 180. Taveuni straddles
  the line.
- **Past the pole.** `coarsen()` can return latitudes past 90°: 51 points within 20 km of the
  North Pole on the 500 m grid, and 3,801 on the 10 km grid (spike 4d).
- **What the readers do.** `isValidPosition()` refuses them (`validate.ts:76-89`), so every reader
  silently drops the fix. A wrap and a clamp after the snap leave 0 refused. The existing pole test
  only checks that the output is finite (`position.test.ts:83-87`).
- **A related bug.** `middle()` (`geometry.ts:51-56`) is an arithmetic mean of longitudes. Across
  180° it lands on the other side of the Earth: the same class of bug as G11. It feeds the map's
  centre and the radar's on a watch laptop (`+page.svelte:92`).

### F9. What is already right. VERIFIED, keep

- **Equirectangular on a sphere is good enough** for every distance the maps draw. Against WGS84
  Vincenty (spike 4a):
  - the distance is within 0.25–0.56%;
  - the bearing is within 0.2° to 10 km at any latitude tested (0–70°).
  - It degrades only at 1,000 km and 70° (0.83%, 12.7°), where only `nearest()` region search uses
    it, as an argmin.
  - Geodesic code would cost bytes for nothing.
- **The 500 m cell measures 497–502 m on WGS84 from 0° to 85°** (spike 4e). It shrinks only within
  half a degree of the pole. Following `cos(cellLat)` from the *rounded* latitude
  (`position.svelte.ts:77-84`) is the right call.
- **Rounding rather than jitter** (`position.svelte.ts:64-70`) is the right primitive. F2 and spike 2
  sharpen it rather than overturn it.

### F10. Readouts claim more than they know. VERIFIED

- `distance()` (`lookup.ts:44-46`) rounds to 50 m under 1 km and to 0.1 km above. So two coarse
  fixes produce "350 m" or "1.2 km" with ±700 m behind them, and anything under 25 m reads "0 m"
  (LF23).
- `ringsFor()` starts at 50 m (`geometry.ts:38-48`), so a radar centred on a 500 m self draws rings
  at 50, 100 and 250 m.
- **A narrative bug.** `presencePayload()` is commented "Coarse by construction"
  (`session.svelte.ts:725`). It sends `position.current`, which is exact for an exact sharer. The
  comment should say *what they chose*.

---

## 2. The best approach

### 2.1 Three layers of a position, and one rule between them

| Layer | Who holds it | What it is |
|---|---|---|
| **raw** | this phone, in memory | the fix as given: lat, lon, `accuracy` (68%), `timestamp`, `speed` |
| **shared** | the wire | the held cell (or the raw point for exact), `precision_m`, `accuracy_m` (bucketed), `at` |
| **drawn** | each screen | the point with r95(now): what it may be off by, and S2's age on it |

**The rule.** Only `shared` is ever built into a payload, and only the one core function makes it.

**In code:**
- `position.current` keeps its meaning (*shared*), so every send site stays as it is:
  `session.svelte.ts:268`, `:398`, `:493`, `:683`, `:727`, `:1151` and `internal/spot.ts:23`.
- A new `position.local` (*raw*) is read by display only: the self blip, Distance, Way, the area
  panel and the radar's centre.
- A branded type (`Shared`) on the payload builders makes passing `local` a type error.

**The data rules hold:** nothing persisted, no history, and `stop()` clears all three
(`position.svelte.ts:175-184`).

### 2.2 The grid (normative for S3)

- **Levels** s ∈ {500, 2,000, 5,000, 10,000 m}. Rows step s/111,320° in latitude. Each row's
  longitude step follows cos(row latitude), as today.
- **Fixed and public.** No offset of any kind (§2.11 R-A).
- **The output** is wrapped to [−180, 180) and clamped to [−90, 90] (F8).
- **`precision_m = s`** is a promise: |shared − raw| ≤ 0.99 s, always. That holds with the
  hysteresis margin at or under 0.207 s, since √2 × (0.5 + m) ≤ 1.

### 2.3 Held-cell hysteresis (LF13)

```
snap(raw, s, held):
  fresh = nearestCell(raw, s)                 // today's coarsen, wrapped
  if held is null or held.s != s: return fresh  // first fix of a session: deterministic, as today
  if fresh == held: return held
  (east, north) = metres from held's centre to raw
  if |east| <= s/2 + 0.2 s and |north| <= s/2 + 0.2 s: return held
  return fresh
```

- **The margin.** It is 0.2 s: 100 m on the 500 m grid, 400 m on 2 km.
- **Why 0.2.** It is the largest margin that keeps `precision_m` true, and it is above 3σ for every
  outdoor profile. **50 m is not enough**:
  - canyon still flips 0.3–0.4 an hour;
  - indoor flips 1.6 an hour, and 86% of indoor hours at the edge show two cells.
- **What it holds.** The held cell lives in memory only and is reset by `stop()`, by stand-down, by a
  wipe and by a change of precision. A session's first fix is today's plain snap, so a person who
  signs on from the same place every night is reported in **the same cell every night**. The
  property the code's comment defends is kept.
- **Equality.** `fixDue`'s equality on lat and lon (`session.svelte.ts:306`) stays correct because
  `snap` returns the held object itself.

### 2.4 Choosing the grid level

- **The input** is `gridFor` (`position.svelte.ts:50-53`), fed the **worst accuracy of the last 300 s**.
  - It steps up on the first wide fix.
  - It steps down only after five minutes of narrower fixes.
- **The state** is a list of numbers in memory, with no positions.
- **The comparison** stays against the 68% radius, because the ring (§2.6) adds the 95% term.

### 2.5 Accuracy on the wire

- **`accuracy_m`** is an optional field on `Position` (`packages/core/src/events/signal.ts:17-27`):
  the phone's 68% figure, **rounded up** to {10, 25, 50, 100, 250, 500, 1,000, 2,000, 5,000,
  10,000} m.
  - It is sent on every exact fix.
  - On a gridded fix it is sent only when it is above 0.1 s (50 m on the 500 m grid), bucketed up
    to 100, 250 or 500 m. Below that the cell dominates, and a small accuracy would tell a coarse
    sharer's watch whether they are indoors.
  - **What that costs.** On a gridded fix with no `accuracy_m`, the reader draws r = s. That
    understates the true 95% radius by at most 1.62 × 0.1 s: **81 m on the 500 m grid (16%)**. This
    is accepted, and written into the spec, as the price of not telling whether somebody is indoors.
- **It follows perspective 12's wire contract:** additive, sealed and readers first. Old readers
  ignore it and behave exactly as today.
- **`api.ts` passes it.** `shareFixNow` gains an `accuracy` argument and runs the same snap and
  `gridFor` (F4).

### 2.6 What a ring means (claim 11)

**The definition.** A ring is drawn wherever a point's true position is uncertain by more than a few
pixels:

> **r95 = B + 1.62 × a**
>
> - B = `precision_m` for a gridded fix (the promise in §2.2), 0 for an exact one;
> - a = `accuracy_m` if given;
> - 1.62 = r95 / r68 for a circular Gaussian, √(−2 ln 0.05) / √(−2 ln 0.32) = 2.448 / 1.510.

**Cases:**
- **A legacy exact fix with no `accuracy_m`** draws as today. Its label says "accuracy not given",
  never "exact".
- **A gridded fix with no `accuracy_m`** draws r = `precision_m`, whether it is a legacy fix or a
  new fix whose accuracy was at most 0.1 s (§2.5).
  - For the rounding alone, that bound is already true today (354 ≤ 500), and with hysteresis it is
    495 ≤ 500.
  - The GPS term it leaves out is at most 81 m.

**Labels say the number, not the category:**
- "within ~40 m" or "within ~500 m";
- "here" under about 25 m.
- **The word "exact" leaves the UI** (`fix.ts:27`, `internal/raise.ts:29`,
  `InternalMission.svelte:344`, `:466`, the map's Heard sub-line at `+page.svelte:439`).
- Six decimal places only when r95 ≤ 10 m; otherwise decimals follow r95, as `areas/points.ts:80-85`
  already does for dropped points.

**Pins and trails follow the same number:**
- `mapLink`'s zoom follows r95: 17 under 50 m, 15 under 500 m, then 13 and 11.
- The watch's trail admits a fix only with `accuracy_m` ≤ 25 (§2.8). A legacy fix without it keeps
  today's behaviour, so that is no regression.

**Records too.** The same function serves directory records once they carry a coordinate precision
(the `coordinate-precision` branch, `fdbdcb0f`). D3's "points at the precision their source earned"
and this are one idea, aimed at places and at people.

**Circle, not square.** With hysteresis the true raw fix can lie up to 100 m outside the square, and
a circle is what an exact fix's accuracy already looks like. One shape, one meaning.

### 2.7 Readouts that honour u

The combined uncertainty of a pair is u = r95(from) + r95(to). For a directory place, r95 is the
record's precision, or 0.

- **Distance:**
  - if d ≤ u, show "within ~u" (or "here" when u ≤ 25 m);
  - otherwise, d rounded to the largest step of {10, 25, 50, 100, 250, 500 m, 1, 2, 5 km} that is
    ≤ u/2;
  - prefix "about" when u > 50 m.
- **Compass point and arrow:**
  - shown when d ≥ u / sin 22.5° = **2.61 u** (spike 4c);
  - that is 65 m for u = 25 m, 925 m for today's coarse self, and 2.6 km for a 1 km uncertainty;
  - closer than that, a dimmed arrow with "roughly".
  - *Way* with the compass uses the same gate.
- **Border:** `AreaPanel.svelte:109`:
  - if the border distance ≤ u, "within ~u of the state border; which side is not certain";
  - otherwise as above.
  - It reads `position.local`.
- **Nearest:** `floor.ts:101-115`:
  - keep the order;
  - print each distance with its u;
  - mark candidates whose intervals overlap as "about the same". This is information for the
    person holding the watch, never a choice made for them.
- **Radar rings:** `ringsFor(farthest, floor)` with floor = r95(centre), so the smallest ring is
  never finer than the middle is known.
- **`middle()`:** unwrap longitudes about the first point before averaging (F8).

### 2.8 Moved, still and trails (LF14)

- **The rule.** **moved** ⇔ d ≥ max(15 m, 2a) **or** (d ≥ 15 m **and** `coords.speed` ≥ 1.0 m/s).
  - a = the current 68% accuracy.
  - The speed term applies only when the platform reports a speed; GNSS Doppler speed does not
    wander with multipath the way position does (LIKELY, see §7).
- **A still re-send** (`FIX_STILL_SECONDS`) repeats **the point already sent** with a new `at`, not
  the newest wander.
- **The trail.** `board.svelte.ts:198` adds `&& (fix.accuracy_m ?? 0) <= 25`. The owner's 2026-11-03
  reasoning ("a path nobody walked") extended by its own logic.

Measured (spike 3, 200 runs):

| | Standing, moved sends/h | Phantom trail m/10 min | Walking, lag p95 |
|---|---|---|---|
| today, urban / canyon / indoor | 35 / 77 / 98 | 107 / 261 / 347 | 32 / 48 / 76 m |
| proposed, urban / canyon / indoor | 8.4 / 5.2 / 2.7 | 40 / 47 / 39 | 34 / 50 / 78 m |
| 2a alone, without speed | 6.9 / 3.1 / 0.3 | 55 / 83 / 100 | 42 / 74 / 124 m |

- **Without speed.** The 2a-only row is the fallback where the platform reports no speed. The watch
  then lags a walker by up to a block indoors. That is acceptable, because the blip's r95 is
  already that wide.
- **An optimistic phone.** One that reports 0.6× its real error still drops from 78 to 19 sends an
  hour in a canyon (spike 3, sensitivity).

### 2.9 For S2: what age means in metres

- **The arithmetic.** A fix's position uncertainty grows with its age at walking pace, about
  1.4 m/s: 84 m after 60 s, 420 m after 300 s, 1.26 km after 15 min.
  - For an exact fix (r95 20–40 m), motion overtakes GPS error within about 20 s.
  - For a 500 m cell it takes about 6 minutes.
- **What follows for S2:**
  - **Keep the thresholds in time, in one table** (S2's job). Do not make them per-precision.
    Two clocks for one state would be the bug S2 exists to remove.
  - **Measure age from the fix's own time**, `Position.at`, clamped as S2 decides. The receipt time
    (`blips.ts:147`, `p.heard`) is the wrong clock for distance.
- **A proposal for the S2 reconciler (LIKELY useful; owner-visible).** On a selected blip that is
  aging, stale or last-known, the panel prints "could have walked ~X since" with X = 1.4 × age,
  and draws it as a dashed ring outside r95.
  - It is arithmetic on invariant 7, with no direction, no prediction and no alarm.
  - On a Distress card it tells the responder how wide to look.
  - It must never be drawn for anybody who is not sharing (invariant 1 is untouched: only operators
    who chose to share have fixes).

### 2.10 Where the fix agents' work sits

- **LC3 (self always "0 s ago").** The self blip takes `at` from `position.local.timestamp`. Once a
  fix is older than the beat, its r95 grows by §2.9 like anybody's.
- **LC6 (the location ask).** It sits *before* layer raw: nothing here asks for permission.
  `position-once.ts` keeps rounding before it holds anything. It is display only and sends nothing,
  so hysteresis does not apply.
- **LF5 (`at: null` on a Distress).** Gives the Distress fix a real `at`. r95 and §2.9 then apply to
  it like any other.
- **M7 (the watch opens on the mean).** Fitting the bounds should use r95-padded points, so a coarse
  operator's whole ring is on screen, and `middle()` should be 180°-safe (F8).

### 2.11 Rejected alternatives

**R-A. A grid offset drawn afresh at each sign-on** (the audit's owner option, C10).
- Each night's cell contains the true point, so an observer who sees a stationary person, for
  instance signing on from home, on N nights intersects N squares.
- Measured (spike 2a, 2,000 trials), median box:

| Nights | Median box | Share of one cell |
|---|---|---|
| 5 | 149 × 149 m | 8.9% |
| 10 | 77 × 77 m | 2.4% |
| 30 | 26 × 26 m | 0.3% |

- A fixed grid stays at 500 × 500 m forever.
- **This should go to the owner as a decline**, with this as its cost line. It does nothing for
  flapping either: it moves the edges, it does not remove them.

**R-B. Fresh noise per report** (planar Laplace, *geo-indistinguishability*).
- Andrés, Bordenabe, Chatzikokolakis and Palamidessi, CCS 2013,
  https://arxiv.org/abs/1212.1984 (not re-read today; cited for the mechanism only).
- With a mean displacement of 500 m, the average of 60 heartbeats (one hour) is within **68 m**
  median, and of 240 within **33 m** (spike 2b).
- It is exactly the averaging the code's own comment rejects (`position.svelte.ts:64-70`).

**Also considered, not chosen:**
- **Android's own design** (`LocationFudger`: a grid plus a secret offset that drifts 3% an hour).
  - Its comment says the offset exists "to mitigate against detecting grid transitions".
  - Hysteresis removes the stationary transitions, so the offset would buy little: spike 1 shows
    zero flips at 100 m in every outdoor profile.
  - It would need a persisted per-device secret, with a tier to argue over.
  - Keep it as the upgrade if the red team (X) judges a *walker's* crossing leak material (§3, X3).
- **Hexagonal, H3 or geohash cells.** Flapping is a property of edges, not of shape: three cells
  meet at a hex vertex instead of four. These would add a dependency (none is in the tree today) for
  no change to LF13.
- **Drawing the cell square instead of a circle.** Rejected in §2.6.

---

## 3. Risks

### R: robustness

- **R1. Hysteresis without raw-local display makes LF6 worse.** The self error grows from 354 m to
  495 m. Ship LF6 (§2.1) first or in the same change. A test asserts that the self blip and *Way*
  read `position.local`.
- **R2. Held state outliving its session.** If the held cell survives `stop()`, a new session's
  first fix is no longer the deterministic snap, and nights start to differ, which is R-A's leak in
  miniature.
  - A property test: after `stop()`, the next session's first output equals `coarsen()`.
- **R3. Four paths drift again.** The core function plus a test that greps for `111_320` outside
  `packages/core` and fails. That is the same pattern as the project's other single-source checks.
- **R4. The root console's budget.** The console is at 58.5 of 60 kB. The shared snap must
  tree-shake to the snap alone. Check with `budget.mjs` in the PR.

### E: error handling and reporting

- **E1. Missing or junk accuracy.** Firefox and desktop Chrome on IP or Wi-Fi give 20–5,000 m, and
  some return 0.
  - Treat a missing, non-finite or ≤ 0 value as **unknown**: draw no ring, label "accuracy not
    given", and never say "exact".
  - `gridFor` already treats it as unknown (`position.svelte.ts:51`).
- **E2. `coords.speed` null or NaN** (common off GNSS). Fall back to the 2a rule.
- **E3. Refused outputs.** After the wrap and the clamp, the core function asserts
  `isValidPosition` on its own output. On failure it sends no position and the phone says so, the
  same as `unavailable`, rather than a fix every reader silently drops (F8).
- **E4. Labels.** A fix with r95 over 2 km reads "within ~3 km: the phone gave only a rough
  position". That says why, as the code's own comment on `unavailable` versus `denied` asks
  (`position.svelte.ts:114-123`).

### X: edge cases

- **X1. Grid-plan cities and streets along cell lines.** Measured, fixed by the margin (F1).
- **X2. Path dependence across nights.** The same spot can be reported in either of two
  neighbouring cells, if the person walked in from different sides. Seeing both bounds them to a
  strip **2 × margin = 200 m** wide. That is bounded, and far weaker than today's ±2–9 m (F2). The
  first-fix rule keeps the common case, signing on at the same place, deterministic.
- **X3. A walker's crossing (LIKELY).** At a cell change, the walker was about 100 m past the line
  sometime in the last beat: up to 84 m of walking at 60 s. That places a moving person on a line
  for an instant. Hysteresis does not remove it, and Android's drifting offset (§2.11) would. Hand
  it to the red team with this number.
- **X4. 180° and the poles.** Fixed by the wrap and the clamp. Cells near 180° are partial, at 0.59
  of a cell at Taveuni's latitude (spike 4d): harmless.
- **X5. Android's approximate location** stacked on NavCom's grid (F7). With `accuracy_m` on the
  wire, r95 = 2,000 + 1.62 × 2,000 = 5.2 km is honest about it.
- **X6. Accuracy hovering near 0.1 s** sends `accuracy_m` on some fixes and not others. Use the
  300 s worst-accuracy window (§2.4) for that decision too.
- **X7. An exact sharer whose accuracy passes 500 m mid-walk.** The level changes, the held cell
  resets and the trail stops (that fix fails the trail gate). It should read "rough position" on
  the watch rather than a jump labelled precise.

---

## 4. Cost

| Line | Estimate | How to confirm |
|---|---|---|
| Code | snap with hysteresis, wrap and clamp ≈ 25 lines; grid window ≈ 10; r95, labels and the readout gate ≈ 40; moved and still ≈ 8. **About 1–1.5 kB minified, 0.6 kB gzipped**, almost all on the terminal's lazy map and session lines; 0.2 kB on the root console (LIKELY) | `npm run verify` / `budget.mjs` in the PR |
| Wire | `accuracy_m` ≈ 16 bytes of JSON inside the sealed payload, usually absorbed by padding (LIKELY) | perspective 12's matrix |
| Events a phone sends | **standing near an edge, coarse:** 10–22 cell changes an hour → 0. **Standing still, exact:** 35–98 moved sends an hour → 3–8. **Walking along a cell line:** 11 → 4 per 2 km. Bytes per event are perspective 12's; this table gives the counts | spikes 1 and 3; then the device log (§5) |
| CPU | one `offset()` per fix: nothing measurable on the floor device | — |
| Battery | fewer signs, encryptions and relay writes for the counts above. The speed term may let a future change drop to low accuracy when still (audit C7), not proposed here | device log |
| Hosting | 0 | — |
| Data | 0. No new datasets, extracts or tiles | — |

---

## 5. The measurement that will prove it

1. **Property tests on the core function** (vitest, 10⁶ generated cases each):
   - |shared − raw| ≤ 0.99 × `precision_m` over random AR(1) walks at latitudes from −89.9 to 89.9
     and longitudes up to 180;
   - every output passes `isValidPosition`;
   - after `stop()`, the next session's first output equals the plain snap;
   - with jitter of 3σ ≤ margin, a stationary walk produces 0 cell changes.
2. **Against the built artifact** (Playwright, geolocation emulation and a fake clock). This is the
   check that matters: the project's rule is that the output, not the logic, is what has to be
   right.
   - **Edge jitter.**
     - The setup: signed on as a coarse sharer, fed 10 minutes of 1 Hz fixes 5 m inside a cell
       edge with σ 8.5 m.
     - The count: outgoing `position` events at the WebSocket.
     - Acceptance: **≤ 1 cell change** (today about 3 in 10 minutes, by spike 1 A's 18 an hour).
   - **Exact on a bench.** 10 minutes still, with a reported accuracy of 12.9 m (σ 8.5 m), gives
     **≤ 2 moved sends**, against about 6 today (spike 3: 34.8 an hour today, 8.4 proposed).
   - **Readout.** With own position emulated and a destination 800 m away, the map's compass point
     equals the true octant, and *Distance* is within the stated rounding.
   - **No "exact" on a wide fix.** With accuracy 300 m, the Heard sub-line reads "within ~500 m"
     and no DOM node says "exact".
   - **Border.** With an area whose border is 150 m from the emulated fix, and self coarse in the
     legacy path, the panel never prints "about 150 m … where you are".
3. **On the device (Redmi), as calibration, not as a pass.**
   - A local-only debug log of `coords.accuracy`, `coords.speed` and `timestamp` at 1 Hz, kept on
     the phone and deleted after.
   - Sessions: one hour on a bench indoors, one outdoors, and a 2 km walk on a street computed to
     lie within 20 m of a cell line.
   - It fits σ, τ and the speed noise. It confirms or moves the 0.2 margin, the 2a factor and the
     1.0 m/s gate.
   - **If the measured σ indoors is above 33 m, the margin rule moves to max(0.2 s, 3σ) and the
     500 m ring's promise is restated.** This is the result that would change the decision.

---

## 6. Doctrine notes

- **Invariant 1 is untouched.**
  - Every point here belongs to an operator who chose to share.
  - Nothing infers, records or draws anybody being served.
  - The §2.9 reach ring is drawn only on operators' fixes.
- **Invariant 7, in space.** A dot reads as *here, now* (`blips.ts:8-9`). "Exact, 0 s ago" on a
  499 m fix is a stale read as fresh, in metres instead of seconds. r95 is the spatial half of
  "volatile data shows its age".
- **D3 (2026-10-18), aimed at people.** *Places are points at the precision their source earned.*
  §2.6 is the same sentence for a person's fix. Directory records with a coordinate precision use
  the same function.
- **"Live only, never a track"** (`position.svelte.ts:4-15`):
  - the raw layer, the held cell and the 300 s accuracy window are in memory only;
  - none is persisted, and `stop()` clears them;
  - the watch's trail, which the owner accepted (`board.svelte.ts:186-191`), gets *narrower*, not
    wider.
- **Owner decisions:**
  - The 2026-11-03 cadences (15 s, 240 s) are unchanged.
  - The 15 m threshold stays as the floor. Its own comment ("past what GPS wanders on its own") is
    what the 2a term makes true.
  - The trail gate follows the owner's stated reason.
  - **R-A is the owner's open option**, and this note recommends declining it with its measured cost
    (`declined.md` format).
  - Dropping the word "exact" from the UI is copy, not doctrine. It goes to the owner only if
    panel.md treats it as vocabulary.
- **Prefer deleting a rule:**
  - four coarsening paths become one;
  - "exact" stops being a special case in seven readers;
  - nothing new is added to `attestation.md`'s list: *show what you can show* is the whole of it.
- **The watch decides.** The "about the same" marks in `nearestTo` inform a person and choose
  nothing (invariant 8, *Let the agent judge* anti-pattern).

---

## 7. Confidence

| Claim | Confidence |
|---|---|
| Geometry of the bound (354 → 495 m), the ring's area, 180° and the poles, equirectangular adequacy, cell size by latitude | **High.** Closed form, confirmed by spikes 1 E and 4 |
| The code findings F3, F4, F5, F8, F10 | **High.** Read at the cited lines |
| Flapping exists and a 0.2-cell margin ends it | **High** in kind: it holds across σ 3.5–32 m and τ 30–300 s |
| The exact flip and send rates | **Medium.** The parameters come from the literature, not the Redmi (§5.3) |
| The observer's ±2–9 m localisation | **Medium.** It assumes the observer guesses σ to within a factor of two; a worse guess widens it, without removing the "near the line" fact |
| R-A's intersection numbers | **High.** Pure geometry |
| The speed gate (1.0 m/s) | **Low to medium.** The speed noise (0.3 m/s per axis) is assumed; the 2a fallback is measured and stands alone |
| The double snap with Android approximate (F7) | **Likely.** The AOSP grid phase and constants were modelled, not read |

**Note for the reconciler.** Perspective 12 gives a still city phone's events as "240 → 15 an hour".
Measured here with today's code they are **35–98 moved sends an hour plus 15 still re-sends**, and
240 only as the ceiling (every beat). Both perspectives agree on the direction; use these counts when
pricing bytes.

---

## Appendix: the spikes

All four run in under 30 s each with `node <script>` from [`02-gis-spikes/`](02-gis-spikes/). They are
seeded, so they reproduce exactly. Outputs are committed beside them as `spike*.out`.

| Script | What it measures | Findings |
|---|---|---|
| `grid.mjs` | verbatim copies of `coarsen`, `gridFor`, `metresApart`, `offset`, `bearing`, `compassPoint`, `fixDue`, `distance` and `isValidPosition`, with line references; the proposed `snapHeld`, `coarsenSafe` and `movedSignificant`; AR(1) error | — |
| `spike1-flap.mjs` | flips and sends standing near an edge or a corner, walking along a line, the observer's estimate, the bound with each margin | F1, F2, §2.3 |
| `spike2-offsets-grids.mjs` | per-sign-on offset intersection, Laplace averaging, `gridFor` switching, the exact labelling, double snapping | F3, F7, R-A, R-B |
| `spike3-moved.mjs` | moved sends, phantom trail and walking lag under five rules; the still re-send; an optimistic phone | F6, §2.8 |
| `spike4-distance-edges.mjs` | equirectangular against Vincenty, the compass and distance from the cell against your own fix, the gate distances, 180° and poles, cell size by latitude, ring area | F3, F5, F8, F9, §2.7 |
