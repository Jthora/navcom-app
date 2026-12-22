# S5 research: engines and failure

The research team's sheet for foundation **S5** in
[`../../map-program-2026-12-22.md`](../../map-program-2026-12-22.md) §4A. S5 decides:
- the grid's Canvas and MapLibre's streets, and how one hands over to the other;
- the WebGL2 probe;
- timeouts and fallback;
- one live instance per screen;
- recovery from a lost context.

It absorbs these findings from [`../../map-audit-2026-12-22.md`](../../map-audit-2026-12-22.md):
- **LC7**: the streets wait for `load` with no timeout and no `error` listener;
- **LC8**: nothing handles a lost context that never comes back;
- **LF7**: the probe checks WebGL1, but the engine needs WebGL2;
- **LF9**: `navigator.onLine` is trusted on a jammed cell;
- **LF10**: the map is rebuilt on every toggle;
- **G17**: failures are reported under the wrong cause and retried on every paint.

Items 1.1 (the handoff), 2.1 and 3.1 cite what this sheet finds rather than finding it again.

**Read 2026-12-22.**
- **Code.** I read MapLibre GL JS 6.16.0 as installed (`node_modules/maplibre-gl/src`, the same files
  as tag `v6.16.0`). I also read `pmtiles` 4.5.0 as installed, and the app on `relay/integration` at
  `0e52c0bf`.
- **Web.** One analyst read the web sources: specs, browser source, issue trackers, vendor docs. I
  re-checked every load-bearing MapLibre and PMTiles claim against the installed source.
- **Labels.** Vendor statements are marked **claim**. Numbers I computed from constants rather than
  measured are marked **derived**. Mechanisms read in code but not run are marked **LIKELY**.
- **Not run.** Nothing was run on a device or in a browser, because this machine's rules forbid it,
  so there are no screenshots. The tests that would settle each open point are at the end.

**Words.** In [`map.md`](../../map.md) §5, *handoff* means leaving NavCom for another map app. Here,
as in item 1.1, it means **the grid handing over to the streets**. The memo should rename one of the
two.

---

## Where NavCom is today (read from the code, 2026-12-22)

The live map screen is `web/src/routes/terminal/map/+page.svelte`. The engine wrapper is
`web/src/lib/grid/layers/streets.ts`. Line numbers are for `relay/integration` at `0e52c0bf`.

- **The probe is WebGL1, and it is never released.**
  - `document.createElement('canvas').getContext('webgl')` runs on every mount of the streets
    (`+page.svelte:133-139`, `:175`).
  - The probe's context is never lost on purpose, so it holds one of the browser's live-context slots
    until garbage collection (see system 2).
- **A GPU failure is reported as a network failure, and retried as one.**
  - MapLibre since 6.7.0 **throws** `GPUInitializationError` from `new Map()` when it cannot get
    WebGL2. The installed source does this at `map.ts:4236-4258`.
  - The page's single `catch` turns any throw into `unreachable = true` (`+page.svelte:198-200`).
  - A 30 s interval then calls `preload()`. That only fetches the engine's two files, succeeds, and
    clears `unreachable` (`:296-299`).
  - The streets are tried again and throw again. **This is the mechanism behind LF7's 30 s loop**
    (LIKELY: code read, not run).
- **`load` is awaited with no timeout** (`streets.ts:326`).
  - MapLibre fires `load` only once every visible tile has answered.
  - So on a jammed cell the function never returns, and no blips are drawn (LC7, confirmed in code).
- **Our own tile protocol is the natural place for a watchdog.**
  - `addProtocol('navcom-streets', …)` already receives MapLibre's `AbortController`
    (`streets.ts:185-191`), and it passes the signal on to `PMTiles.getZxy`.
  - Nothing aborts on time.
- **The PMTiles archives are rebuilt on every mount.** `useArchive` calls `new PMTiles(...)` per mount
  (`streets.ts:106-112`).
  - Today this rebuild accidentally clears a poisoned header cache (system 4).
  - **Once S5 decides to keep one instance alive, that accident goes away.**
- **The map is destroyed whenever `drawStreets` goes false** (`+page.svelte:206-211`). That is LF10.
  It is built again later with a fresh worker (system 1).
- **No `webglcontextlost` or `webglcontextrestored` listener exists anywhere in `web/src`** (searched
  2026-12-22). That is LC8.
- **The installed engine is 6.16.0.** `package.json` says `^6.16.0`.
  - npm's latest is 6.23.1, published 2026-12-21.
  - Several of the fixes below landed after 6.16.

---

## Systems studied

### 1. MapLibre GL JS 6.x: engine lifecycle (our engine; BSD-3-Clause; code read at 6.16.0)

1. **Problem, for whom.** A vector-tile renderer for web apps. The question here is narrower: how it
   starts, fails, loses its GPU and is torn down.

2. **Lifecycle, in steps** (from `src/ui/map.ts` 6.16.0 and the CHANGELOG on `main`):
   1. **Construct.**
      - `_setupPainter` asks for a `webgl2` context only. WebGL1 was removed in **6.0.0**.
      - If creation fails, it throws `GPUInitializationError` (`map.ts:4236-4258`). Since **6.7.0** this
        is a throw from the constructor, not an `error` event "no listener can catch" (CHANGELOG,
        #8066).
      - The error carries `requestedAttributes` and the browser's `statusMessage` from
        `webglcontextcreationerror`.
   2. **Style.**
      - A failed style fetch fires one `error` event and nothing else. There is no retry, and `load`
        never fires (`style.ts` `loadURL`, read on `main`).
      - **An inline style object**, which is what our extracts use, has no style fetch to fail. It
        still waits on the sprite, the glyphs and the tiles.
   3. **`load` and `idle`.**
      - `load` fires the first time `map.loaded()` is true, meaning every visible tile has answered.
      - 6.21.0 fixed `load` and `idle` not firing when the last tiles answer 404 (#9198).
      - Before `load`, `style.load` fires once the style is parsed.
   4. **Requests.**
      - `src/util/ajax.ts` wraps `fetch` with an `AbortController` and **no timeout anywhere**.
      - A network or CORS failure becomes `AJAXError(0, …)`, and an HTTP failure `AJAXError(status, …)`.
      - `transformRequest` can rewrite a URL but cannot add a signal.
      - `addProtocol(name, (params, abortController) => …)` is the supported place to wrap `fetch`.
   5. **`online`.**
      - The map listens for `window` `online` (`map.ts:851`) and calls `_update()`.
      - Whether that re-requests tiles that errored is **not verified**.
   6. **Context lost** (`map.ts:4187-4188`, `:4277-4314`).
      - `_contextLost` calls `preventDefault()`, which is what allows a restore. It then aborts the
        frame, destroys the painter, snapshots the style and fires `webglcontextlost`.
      - `_contextRestored` rebuilds the painter from the snapshot, then fires
        `webglcontextrestored`. If the rebuild fails, it fires `error` with `GPUInitializationError`.
      - Custom layers and layer listeners are not restored; the map warns about them.
      - A worker restart fires **synthetic** lost and restored events (`:4319-4337`).
   7. **Remove.**
      - `remove()` calls `WEBGL_lose_context.loseContext()` (`map.ts:4623`), which frees the slot at
        once.
      - It releases the map's claim on the worker pool. The pool **terminates its workers when the
        last claim goes** (`util/worker_pool.ts:76-80`).
      - There is **one worker on every non-Safari browser** (`worker_pool.ts:117`; the comment cites
        an A/B test in #2354).
      - `prewarm()` keeps the pool alive between maps.

3. **The numbers it uses.**

   | | Value |
   |---|---|
   | Context type | WebGL2 only (6.0.0+) |
   | `canvasContextAttributes` defaults | `antialias:false`, `preserveDrawingBuffer:false`, `powerPreference:'high-performance'`, `failIfMajorPerformanceCaveat:false`, `desynchronized:false`; alpha, depth, stencil and premultipliedAlpha are always forced on (`map.ts:536-543` on `main`) |
   | Workers | 1, or on Safari `max(min(floor(cores/2), 3), 1)` |
   | `fadeDuration` | 300 ms (`map.ts:556`) |
   | Request timeout | none |
   | Projection `'globe'` | shorthand for `['interpolate',['linear'],['zoom'], 11,'vertical-perspective', 12,'mercator']` (`geo/projection/projection_factory.ts:47-72`) |

4. **Stack and data.**
   - TypeScript, WebGL2, and Web Workers for tile parsing.
   - Sources by URL or by custom protocol.
   - It keeps no offline store of its own; offline is whatever the protocol handler or the service
     worker returns.

5. **Privacy.**
   - Every tile, glyph and sprite request goes to whatever host the style names.
   - With our extracts that is `navcom.app` or the phone. With OpenFreeMap, it is OpenFreeMap, and
     the requests reveal the viewport (`streets.ts` comment and `what-leaves.md`).
   - Probing, losing and restoring a context sends nothing anywhere.

6. **Failure modes and post-mortems.** Issue numbers are on `github.com/maplibre/maplibre-gl-js`. The
   release named is the one whose CHANGELOG lists the fix.

   | Issue | What broke | Fixed in |
   |---|---|---|
   | #8837 | Android Chrome, after background and resume: the canvas stuck at 1×1 and showed a solid colour "on nearly every round trip" | **6.16.0** |
   | #8461 | iOS killed the workers in the background, and tiles never loaded again | 6.16.0 (#8491) |
   | #8690 | The context was lost while the style was still loading, and the map stayed **blank forever** | **6.21.0** (#9107) |
   | #6242, #6935 | Blank after a restore; a resize before the restore left it blank | 5.12.0, 5.16.0 |
   | #8607 | A dead GPU process made shader compilation throw | 6.12.0 |
   | #8689, #8693 | `setStyle` while the context was lost threw | 6.14.0 |
   | #8883 | `getSource()` is undefined between loss and restore, and data set in that window is lost | closed 2026-10-25 |
   | #4811 | Memory leak on `map.remove()` in single-page apps that remount | 5.0.0 (#4824, likely) |
   | #9174 | A map removed after a context loss was never garbage-collected | 6.21.0 (#9175) |
   | #8968 | A tile-expiry timer kept the removed map alive | 6.21.0 (#8969) |
   | #9150 | A reload timer kept the removed map alive | closed 2026-12-01 |
   | #9084 | The last removed map was kept alive through the worker's abort reason | **6.23.0** (#9360) |
   | #3064 | "Too many active WebGL contexts" with 8 maps on one page | no fix in the library |

   **The lesson:** remounting leaked again and again until three weeks ago, and Android
   background-and-resume was broken until 6.16. **Every A/B or sweep run on 6.16.0 would partly
   measure bugs that are already fixed upstream.**

7. **Licence.** BSD-3-Clause.

8. **Take, surpass, forbid.** See the surpass sheet.

### 2. Browser WebGL context limits (Chromium/WebView, Firefox, WebKit; source code)

1. **Problem, for whom.** Every browser caps live WebGL contexts and silently loses the oldest when a
   page goes over. Any app that probes, remounts or runs two maps is exposed.

2. **What happens, in steps.**
   1. A new context is created while the cap is full.
   2. The browser logs a warning and loses the least recently used context. In Chromium and WebKit
      that is a *synthetic* loss.
   3. Chromium puts the evicted context on a list. It restores the context when a slot frees, **only
      if its `webglcontextlost` handler called `preventDefault()`**, and it tries once a second.
   4. WebKit's source says the developer "won't be able to force the restoration" of an evicted
      context.

3. **The numbers.**

   | Engine | Live contexts | Workers | Warning text | Source |
   |---|---|---|---|---|
   | Chromium on **Android, including WebView** | **8** | 4 | "WARNING: Too many active WebGL contexts. Oldest context will be lost." | `content/renderer/webgraphicscontext3d_provider_impl.cc:136-154`; `webgl_rendering_context_base.cc:562-595` |
   | Chromium, other platforms | 16 | 4 | same | same |
   | WebKit (Safari) | 16 | 4 | "There are too many active WebGL contexts on this page, the oldest context will be lost." | `WebGLRenderingContextBase.cpp` |
   | Firefox | 1000 total, 300 per principal | — | "Exceeded %u live WebGL contexts…" | `StaticPrefList.yaml`, `WebGLContext.cpp` |

   - Chromium retries a restore every 1 s (`kDurationBetweenRestoreAttempts`); so does WebKit
     (`secondsBetweenRestoreAttempts = 1_s`).
   - Chromium's active set is a static in the renderer process. So it is shared by everything in that
     process, including all of a WebView app's pages (LIKELY, from reading the code).
   - **Canvas 2D does not count against this cap.** The grid is outside it.

4. **Stack.** Not applicable.

5. **Privacy.** Not applicable.

6. **Failure modes.** The eviction is silent unless the page listens for `webglcontextlost`.
   - **Our app.** Each mount of the streets makes one WebGL1 probe context that is never released.
     MapLibre's own context is freed by `remove()`.
   - **What that could do.** Open and leave the map screen about eight times before a garbage
     collection, and the newest probe could evict **the live street map's** context.
   - **What we would see.** With no listener, the result is a frozen or blank map and nothing said.
   - **Status:** LIKELY. It depends on when garbage collection runs, which is exactly why it has not
     been seen. It needs the device test at the end.

7. **Licence.** Chromium BSD-3-Clause; Firefox MPL-2.0; WebKit LGPL-2.1 and BSD. Read for numbers, not
   copied.

8. **Take, surpass, forbid.** See the surpass sheet.

### 3. How many phones have WebGL2 (datasets)

1. **Problem, for whom.** How many phones on the floor can draw MapLibre 6 at all.

2. **What the datasets say.**

   | Source | WebGL2 | Date | Note |
   |---|---|---|---|
   | web3dsurvey.com | **97.57%** overall; **Android 99.2%**, iOS 98.09%, Windows 99.03%, macOS 96.51%, Linux 82.9% | the page shows no date and no sample window | "share of reports with API support, excluding reports where API support was not tested" |
   | caniuse.com/webgl2 | 97.26% global, full support | usage from StatCounter, November 2026 | iOS Safari 12–14.8 had it off by default; Opera Mini none; Android Browser ≤4.4.4 none |
   | MDN browser-compat-data | Chrome 56, **Chrome Android 58**, Firefox 51, Safari 15; WebView follows Chrome | `main`, read 2026-12-22 | — |

3. **The numbers.**
   - **About 1 in 125 Android reports lacks WebGL2** (web3dsurvey). It is not evenly spread.
   - WebGL2 needs OpenGL ES 3.0, which "a device cannot support … unless the device manufacturer
     provides an implementation" (Android developer docs).
   - Chromium's blocklist has no Android-specific WebGL2 entry. Its `accelerated_webgl2` entries are
     all old Windows drivers (ids 142–145).
   - It does carry Android entries for ES2-only Adreno 3xx drivers (106), for PowerVR SGX (102, 105),
     and "WebGL is disabled on Android unless the GPU runs in a separate process or reset
     notification is supported" (76).
   - **So the phones that lack WebGL2 are the cheapest and oldest.** That is the device floor.

4. **Stack.** web3dsurvey collects reports from sites that embed its probe. caniuse weights by
   StatCounter traffic.

5. **Privacy.** Not applicable to us.

6. **Failure modes.** **Neither dataset is a sample of prepaid phones on a night shift.** The share
   that matters is unknowable from here. The honest design treats the missing 0.8% as certain to
   include somebody.

7. **Licence.** Data, cited.

8. **Take, surpass, forbid.** See the surpass sheet.

### 4. PMTiles JS and the Cache API on the failure path (BSD-3-Clause; code read at 4.5.0)

1. **Problem, for whom.** It reads one tile archive by HTTP range requests, or here from a saved
   `Blob`.

2. **Failure path, in steps** (`node_modules/pmtiles/src/index.ts`):
   1. `getZxy` calls `getZxyAttempt`. On `EtagMismatch` it invalidates the cache and **retries once**.
      Every other error is thrown back to MapLibre (`:1005-1020`).
   2. `SharedPromiseCache.getHeader` stores the **unsettled** promise in its cache before the fetch
      settles (`:784-801`). On rejection it calls `reject(e)` and leaves the cache entry where it is.
      - Only an abort deletes entries (`trackSignal`, `:804-821`). Only `invalidate()`, LRU pruning or
        a new instance clears them otherwise.
      - **So a header fetch that fails once, on a jammed cell, fails every later tile from that
        instance.** I read this in the source myself and it is confirmed in code. Not yet run.
   3. There is no timeout on any range request.
   4. A 200 response to a range request without a usable length throws "Check that your storage
      backend supports HTTP Byte Serving".
   5. A missing tile returns an empty result, unless `errorOnMissingTile` is set.

3. **The numbers.** One retry on `EtagMismatch` only. The LRU holds 100 entries. There is no timeout.

4. **Stack and data.**
   - The Cache API refuses to store 206 responses: `Cache.put` rejects a status-206 response with a
     `TypeError`, and so does `addAll` (Service Workers spec).
   - Browsers also do not HTTP-cache range requests against `.pmtiles` (PMTiles #272, open).
   - **So "saved" can only mean a whole archive kept as a `Blob`**, which is what the app does. That
     belongs to S4.

5. **Privacy.**
   - A remote archive's range offsets reveal which tiles, and therefore which place, are being viewed
     to whoever serves the file. With our own extracts that is `navcom.app`.

6. **Failure modes.** The poisoned header (step 2).
   - **Today** LF10 remounts and builds new instances, which hides the poisoning.
   - **Once one instance lives all night** (this sheet's own recommendation), one jammed minute
     would leave remote streets dead until a reload.

7. **Licence.** BSD-3-Clause.

8. **Take, surpass, forbid.** See the surpass sheet.

### 5. Telling "online" from "working" (HTML spec, Network Information API, Workbox, web.dev)

1. **Problem, for whom.** Deciding when to stop waiting for the network on a cell that is connected
   but passing nothing.

2. **What each offers.**
   - **`navigator.onLine`.** The HTML standard: "Returns false if the user agent is definitely
     offline… true if the user agent might be online… **This attribute is inherently unreliable.**"
     MDN adds: "you should not disable features based on the online status, only provide hints."
   - **Network Information API** (`navigator.connection`). It gives `effectiveType`, `rtt` (rounded
     to 25 ms), `downlink` (rounded to 25 kbps) and `saveData`.
     - Supported in Chrome Android 38 and **WebView 50**. Never in Safari; removed from Firefox for
       Android in v99. It is not Baseline.
   - **`AbortSignal.timeout(ms)`.** Full support in Chrome 124, Firefox 100 and Safari 16. Chrome
     103–123 aborts with `AbortError` rather than `TimeoutError`, so handle both.
   - **Workbox `NetworkFirst`** (MIT). `networkTimeoutSeconds` defaults to 0, meaning no timeout. Its
     docs say it is "used to combat 'lie-fi'".
   - **web.dev, "Understanding low bandwidth and high latency".** Lie-fi "refers to connectivity that
     isn't what it seems". Its example uses `networkTimeoutSeconds: 3`.

3. **The numbers.**

   | `effectiveType` | Minimum RTT | Maximum downlink |
   |---|---|---|
   | slow-2g | 2000 ms | 50 kbps |
   | 2g | 1400 ms | 70 kbps |
   | 3g | 270 ms | 700 kbps |
   | 4g | 0 | ∞ |

   - **The only published timeout found is 3 s**, and it is for a page that has a cache to fall back
     to.
   - **Derived:** at the audit's slow point, 128 kbps or about 16 kB/s, a tile of *N* kB takes about
     *N*/16 s to arrive. A fixed 3 s total timeout would abort every tile bigger than about 48 kB that
     is arriving steadily. **A total-time timeout cannot tell slow from stuck.**

4. **Stack.** All in-browser. NetInfo reads the OS's own estimate.

5. **Privacy.** NetInfo and timeouts send nothing. A probe request to our own origin tells our origin
   that someone is there, which it already knows from the tile requests.

6. **Failure modes.**
   - Trusting `onLine` (LF9).
   - A single total-time number that is tuned on wifi and fails at 128 kbps.
   - NetInfo absent on Safari and iOS, so it can only ever be a hint.

7. **Licence.** The specs are W3C and WHATWG documents; Workbox is MIT.

8. **Take, surpass, forbid.** See the surpass sheet.

### 6. Changing renderer or projection by scale (MapLibre globe, Mapbox globe, ArcGIS, CesiumJS, deck.gl ⚠, Google Maps, Windy)

1. **Problem, for whom.** Getting from a whole-Earth view to a street view without the picture
   jumping.

2. **The patterns, in steps.**
   - **One renderer, a projection blend by zoom.**
     - *MapLibre 5+*: `'globe'` is vertical perspective below z11 and Mercator above z12, interpolated
       linearly between them, all in one camera.
     - *Mapbox GL JS*: proprietary, so only its numbers were read and no code was copied. Its source
       has `GLOBE_ZOOM_THRESHOLD_MIN = 5` and `GLOBE_ZOOM_THRESHOLD_MAX = 6`, with `smoothstep(5, 6,
       zoom)`.
     - **Nothing jumps, because both projections are drawn by one renderer that blends them vertex by
       vertex.**
   - **Two renderers, the viewpoint copied, a fade.**
     - *ArcGIS Maps SDK for JS*: proprietary; its documented sample.
     - It clones the viewpoint and multiplies the scale by cos(latitude) going 2D→3D, dividing going
       back.
     - Both views stay alive, at "higher GPU usage because both components are active", and `hidden`
       is suggested to cut it.
     - The only animation is a **400 ms CSS opacity fade**.
     - **The two pictures do not register. The fade hides the fact.**
   - **A deliberate morph.** *CesiumJS* (Apache-2.0) has `morphTo2D`, `morphTo3D` and
     `morphToColumbusView`, 2.0 s by default. `completeMorphOnUserInput` defaults to true. Only the
     user or the API triggers it, never the scale.
   - ⚠ **Anti-inspiration: deck.gl `GlobeView`** (MIT). It is "experimental", has "no high-precision
     rendering at high zoom levels (> 12)", and lists "known rendering issues when… mixing GlobeView
     and MapView, or switching between the two".
   - **Google Maps desktop globe.** The help page says only that you can "zoom out and view the world
     in 3D". The automatic switch by zoom is reported by the press (**claim**).
   - **Windy.** A "3D" button, with a maximum zoom "equivalent of 6 on 2D Windy", per staff on the
     forum (**claim**). There is no automatic switch.

3. **The numbers.**
   - MapLibre blends between z11 and z12, linearly.
   - Mapbox blends between z5 and z6 with smoothstep.
   - ArcGIS fades for 400 ms and corrects scale by cos φ.
   - Cesium morphs for 2.0 s.

4. **Stack.** MapLibre and Mapbox use WebGL with one camera. ArcGIS runs two views. Cesium uses one
   scene with modes.

5. **Privacy.** Not applicable.

6. **Failure modes.**
   - deck.gl's stated issues with switching views.
   - **ArcGIS's mismatch, which only the fade hides.**
   - MapLibre's globe still had fixes landing in 6.23.1, for fog, terrain, and markers during the
     globe→Mercator change.

7. **Licence.** MapLibre BSD-3-Clause; Mapbox GL JS v2+ proprietary (Mapbox TOS); CesiumJS Apache-2.0;
   deck.gl MIT; ArcGIS proprietary.

8. **Take, surpass, forbid.** See the surpass sheet, and the measurement that follows.

### 7. ⚠ `@mapbox/mapbox-gl-supported` (the probe everybody copies; BSD-3-Clause; code read on GitHub)

- **What it does.** `notSupportedReason()` checks for a browser, `Object.hasOwn`, `Worker`, canvas
  `getImageData`, and a WebGL2 context with a compiled vertex shader. `failIfMajorPerformanceCaveat` is
  optional. Version 4.1.1 was published 2026-12-03.
- **What it gets wrong.** **It never calls `loseContext()`.** Its probe context holds a slot until
  garbage collection: the same defect as ours, in the package people install to avoid writing one.
- **No MapLibre equivalent exists.** `maplibre-gl-supported` and `@maplibre/maplibre-gl-supported`
  both return 404 on npm.

---

## Our own measurement: the grid and the streets cannot line up at city scale (derived)

The grid is Equal Earth with its central meridian at 0°, using the coefficients in
`web/src/lib/grid/topology.ts:22-25`. The streets are Web Mercator.

**The method.**
- For each city, I computed both projections' local Jacobians numerically.
- I fitted the best scale-and-rotation that maps the grid's neighbourhood onto the streets'.
- I then took what is left over: the shear and stretch that no centre-and-zoom match can remove.
- That leftover, at **360 px from the centre** (the edge of a 720 px phone), is how far a feature at
  the screen edge would sit from its street-map position in a crossfade.

The script is `ee.py` in this session's scratchpad, which a reboot clears. The method is above, so
anyone can re-run it.

| City | Grid meridian vs parallel | Best-fit rotation | Leftover | **Misfit at 360 px** |
|---|---|---|---|---|
| London (0°) | 90.0° | 0.0° | 11.9% | **43 px** |
| Quito (equator) | 90.1° | −0.1° | 14.8% | **53 px** |
| New York | 70.2° | 10.2° | 17.7% | **64 px** |
| Los Angeles | 65.1° | 13.7° | 24.1% | **87 px** |
| Tokyo | 120.1° (60° the other way) | −16.7° | 29.0% | **104 px** |
| Sydney | 59.4° | 17.2° | 30.0% | **108 px** |
| Anchorage | 37.7° | 25.0° | 49.3% | **177 px** |

**What it means.**
- At New York the grid's meridians lean, and "up" on the grid is about 10° off north on the streets.
  Even after the best rotation, things at the screen edge are 64 px out.
- Even on the central meridian, Equal Earth stretches north–south against Mercator, by about 1.35:1
  at the equator. It is equal-area, not conformal, and Mercator is conformal.
- **An automatic crossfade (item 1.1, variant A) would visibly swim everywhere, and badly away from
  0°.**

**Three ways to hand over honestly.**
1. **A blend in the grid** (MapLibre's own answer, moved to Canvas). Above some zoom the grid
   interpolates each projected vertex from Equal Earth towards a local Web Mercator centred on the
   view, so that at the handoff zoom the grid *is* Mercator around the centre and the streets register
   exactly.
   - The cost is one lerp per vertex in a projection the grid already runs every frame.
   - The cost is in the meaning: the world view stays Equal Earth, but the city view stops being
     equal-area. map.md §3 (D1) chose Equal Earth for the world. Its one reason for Mercator was "the
     road layer would have to line up with the grid at the same viewport, and that layer was never
     built". **It is built now. This is the owner's call**, because it qualifies D1 at city scale.
2. **Copy centre and scale, then fade** (ArcGIS's answer).
   - Match the centre exactly. Match the scale with the geometric mean of the grid's two local
     scales.
   - Rotate to north-up, and fade quickly.
   - The mismatch is then a deliberate cut that the person chose, not a swim.
3. **No visual continuity: an explicit "Open the streets here" control** (item 1.1, variant B). The
   picture changes because the person asked for it.

**The sweep for item 1.1 should measure misfit at the handoff zoom in px**, not only the zoom itself.

---

## The numbers side by side

| | MapLibre 6.x | Chromium/WebView | WebKit | Firefox | PMTiles 4.5 | Published guidance |
|---|---|---|---|---|---|---|
| WebGL version | 2 only | — | — | — | — | — |
| Live WebGL contexts | — | **8 on Android**, 16 elsewhere | 16 | 1000, 300 per origin | — | — |
| Restore attempt every | — | 1 s, only if prevented | 1 s; evicted contexts not restorable | — | — | — |
| Request timeout | none | — | — | — | none | 3 s (web.dev, Workbox example) |
| Retry | none on style | — | — | — | once, on ETag only | — |
| Workers | 1 (Safari up to 3) | — | — | — | — | — |
| Projection blend | z11→z12 linear | — | — | — | — | Mapbox z5→z6 smoothstep; ArcGIS 400 ms fade; Cesium 2.0 s morph |
| WebGL2 share | — | Android 99.2% (web3dsurvey, undated) | iOS 98.09% | — | — | caniuse 97.26% global (StatCounter, Nov 2026) |

---

## Surpass sheet

**What the best does better than anybody.** MapLibre's context-loss path as of 6.21–6.23:
- `preventDefault` on loss;
- a snapshot of the style;
- a rebuild on restore;
- synthetic loss events when a worker dies, so the app has one path for both;
- `loseContext()` on remove.

Nobody else studied treats the GPU as something that can disappear and come back.

**How it is built.**
- Listeners on the canvas, and a serialised copy of the style.
- On restore, the painter is set up again from that copy.
- Remove explicitly frees the GPU slot.
- The workers sit in a shared pool with claims.

**The lesson of failure.**
- MapLibre's own tracker shows that remounting leaked for years (#4811 through #9084), and that
  Android background-and-resume was broken until 6.16 (#8837). The engine was fine every time a map
  was built once and kept.
- ArcGIS shows that two renderers in different projections never register, and that a fade is how
  everybody hides it.
- deck.gl shows what happens when a library pretends they do.

**What NavCom takes.**
1. **Probe once, for WebGL2, and release the probe.**
   - Before loading the 1.6 MB engine, call `getContext('webgl2')`, then immediately
     `getExtension('WEBGL_lose_context')?.loseContext()`.
   - Cache the answer for the session, as a value rather than a context.
   - The probe exists so that a phone that cannot draw streets never downloads the engine or is
     offered "Save Manhattan · 22 MB" (M10).
2. **Wrap the constructor in `try`/`catch`, and catch `GPUInitializationError` by `instanceof`.**
   That is the authoritative test, because the probe can pass and the real context still fail.
3. **One failure taxonomy, with one message and one retry policy for each kind** (this also absorbs
   G17):

   | Kind | Signal | Message | Retry |
   |---|---|---|---|
   | **No GPU** | `GPUInitializationError`; probe fails | "This phone can't draw street maps. The radar shows the same people." | never this session |
   | **Network** | `AJAXError` status 0, our stall watchdog, `TypeError` | "Streets aren't arriving." | backoff on the protocol, not per paint |
   | **HTTP** | `AJAXError` status ≥ 400 | "Streets unavailable from the server." | backoff |
   | **Decode** | a parse exception in the protocol or worker | "This map file is damaged." | never; offer to delete the saved area (S4) |
   | **Context lost** | `webglcontextlost` | nothing at first | wait for restore (system 2's 1 s attempts); after a bound, the radar, and rebuild once when the page is visible again |

4. **Fit the watchdog inside our own protocol, and base it on stalls, not on a total time.**
   - `navcom-streets://` already receives MapLibre's `AbortController`.
   - Wrap remote range reads so that:
     - no first byte within *T₁*, or no new bytes for *T₂*, aborts;
     - *K* consecutive failed tiles in view flip the screen to the radar.
   - Read the bytes with `response.body.getReader()`, so slow-but-moving data is never killed.
   - Use NetInfo's `effectiveType` and `rtt` as a hint to widen *T₁* where they exist (WebView 50+).
     Never treat them as the test.
   - *T₁*, *T₂* and *K* are for the sweep. The only published number, 3 s, is a total-time number for
     cached pages, and the derivation above shows why it cannot be used here.
5. **Draw the blips on `style.load`, not `load`.** The people are never held hostage by the slowest
   tile (LC7).
6. **One instance, kept all night.**
   - Hide the map instead of removing it, and pause `setData` while it is hidden (LF23's 5 s tick).
   - Call `resize()` when it is shown again.
   - Use `prewarm()` if a rebuild is ever unavoidable. The worker pool otherwise terminates with the
     last map, and the next mount pays for spawning and evaluating the worker again on the floor
     phone.
   - **Pair this with invalidating the PMTiles cache on any header failure** (system 4).
     Otherwise keeping the instance turns one jammed minute into a dead night.
7. **Bump `maplibre-gl` to ≥ 6.23.1 before any S5 measurement**, and write a test that pins the floor
   of that version. #8690, #9174, #8968 and #9084 are exactly the failures S5 exists to handle.

**How NavCom surpasses it.**
- **The device floor.**
  - A phone without WebGL2 never downloads the engine.
  - The radar is a first-class map there, not an error page.
  - The grid is Canvas 2D, outside the WebGL cap, so the landing page can never be evicted by
    anything.
- **Honesty about failure.** Each failure gets its own cause on screen. No surveyed product
  distinguishes "can't draw" from "can't reach" from "file damaged" to the person holding the phone.
  Invariant 2's spirit, never fail silently, is pointed at the map.
- **Offline.** The watchdog decides from bytes arriving, not from a flag the OS sets. A saved area
  never depends on the network path at all.
- **Privacy.** The probe, the watchdog and the context handling send nothing. Nothing here adds a
  request to a third party.

**What doctrine forbids NavCom to copy.**
- **MapLibre's globe as the world view.**
  - It is not Equal Earth. It shows one hemisphere at a time, which reverses D1's "the whole Earth,
    Antarctica included, at its true areas".
  - It needs WebGL2 on the landing page.
  - It would put a 1.6 MB engine (460,708 B of JS against the terminal's 220 kB ceiling, per
    budget.mjs) on the one page whose own script budget is 60 kB.
  - **This answers 1.1's audit question.** The grid does not become MapLibre. The two engines hand
    over.
- **Two live renderers at once, ArcGIS-style, on a phone.**
  - Holding the grid and the streets both alive "for a smooth fade" doubles GPU and memory on the
    device the floor protects.
  - The grid can stay alive cheaply because it is Canvas 2D. The streets are kept alive only while
    their screen is open.
- **An automatic handoff that sends requests.** If the handoff is automatic at a zoom (1.1 variant
  A), the streets would fetch tiles because somebody zoomed.
  - With our own extracts that asks only `navcom.app`.
  - With OpenFreeMap it would tell a third party where somebody is looking, without their asking.
    `what-leaves.md` makes that the person's choice, so **an automatic handoff may never reach
    OpenFreeMap**.
- **Retrying forever in silence.** The current 30 s loop is a loop the person cannot see or stop.

---

## Findings most likely to change a design decision

1. **Android allows 8 live WebGL contexts per renderer process, and ours leaks one per map mount.**
   - The v1 probe is never released. Enough mounts before a garbage collection can evict the live
     street map's context, and nothing listens for it (LIKELY; device test below).
   - **Decision:** probe WebGL2 once per session and release it with `loseContext()`; listen for
     loss.
2. **A phone without WebGL2 is told the network is down, and retried every 30 s.**
   - MapLibre ≥ 6.7 throws `GPUInitializationError` from the constructor. Our `catch` maps every
     throw to `unreachable`, and `preload()` "succeeds" because it only fetches files.
   - **Decision:** the failure taxonomy above. It is the same fix as G17's on the grid.
3. **Keeping one instance alive (LF10) is right, but it turns a PMTiles quirk into a dead night.**
   - `pmtiles` 4.5.0 caches a rejected header promise for the life of the instance. Today's remounts
     hide this.
   - **Decision:** LF10 ships together with invalidate-on-failure and the stall watchdog, never
     alone.
4. **The grid and the streets cannot register at city scale: 43–177 px out at a phone's edge** (64 px
   at New York), and the grid's "up" is 10–25° off north at most cities.
   - **Decision for 1.1:** a projection blend in the grid (the owner's call against D1), or
     centre-and-scale plus a short fade, or an explicit control. **Not a crossfade.**
5. **Most of what S5 handles was fixed upstream after the version we run.**
   - **Decision:** bump to ≥ 6.23.1 before the pilot measures anything.

---

## Proposed acceptance tests for the S5 decision memo

These are for the other machine and the device. **Run against the built artifact**, per
`verification.md`.

1. **No WebGL2.**
   - Setup: Chromium with WebGL2 disabled (`--disable-es3-apis`, or a stub returning null for
     `webgl2`).
   - Pass:
     - the radar shows with a "can't draw street maps" line;
     - no request for `maplibre-gl*.mjs`;
     - no "Save … MB" offered;
     - no retry after 60 s.
2. **Probe hygiene on the device.**
   - Steps: open and close the map screen 20 times on the Redmi A3, then pan the streets.
   - Pass: no "Too many active WebGL contexts" in WebView DevTools; the streets still draw.
3. **Context loss.**
   - Steps: call `WEBGL_lose_context.loseContext()` on the streets' canvas, then `restoreContext()`
     after 1 s.
   - Pass: the streets come back with the same camera and the blips redrawn.
   - Without the restore, the radar shows within the bound.
4. **Background and resume** on the device, 10 times. Pass: no 1×1 canvas, no solid colour (#8837
   class).
5. **Jammed, not offline.**
   - Setup: request interception that holds tile responses open and never sends a byte, while
     `navigator.onLine` stays true.
   - Pass:
     - blips are drawn before any tile arrives;
     - the radar takes over within *T₁* + *T₂*;
     - there are no per-frame retries.
6. **Slow, not stuck.**
   - Setup: 128 kbps throttling.
   - Pass: tiles that are still arriving are never aborted, and the streets finish.
7. **Header poisoning.**
   - Steps: fail the first range request of a remote archive, then let requests through.
   - Pass: tiles load without a reload.
8. **One instance.**
   - Steps: toggle Streets and Radar 20 times, cross an area box, and flip online and offline.
   - Pass:
     - one `maplibre-gl` canvas in the DOM throughout;
     - the camera is preserved;
     - the heap returns to its baseline within 10%.

---

## Not verified, and what would settle it

| | What would settle it |
|---|---|
| Whether the leaked probe really evicts the live map on Android (it depends on GC timing) | Test 2 on the Redmi A3 |
| Whether MapLibre's `online` handler re-requests errored tiles | Read `_onWindowOnline` → `_update` → source cache retry, or run test 5 then restore |
| The real WebGL2 share on prepaid Android | Not knowable from public data. The floor design must assume it is not 100% |
| Whether software WebGL (SwiftShader) is ever used on Android, which `failIfMajorPerformanceCaveat` would catch | Chromium GPU docs, or `chrome://gpu` on the floor device |
| Which grid zoom the handoff lands at, and the misfit there in px | Item 1.1's sweep, using this sheet's method |
| Whether the Redmi A3's GPU (reported as PowerVR GE8320, ES 3.2) exposes WebGL2 in WebView 159 | `chrome://gpu` or a one-line probe over WebView DevTools |

---

## Sources

All read 2026-12-22. The licence follows each group.

**MapLibre GL JS** (BSD-3-Clause). Installed 6.16.0 is the same as these tagged files:
- https://github.com/maplibre/maplibre-gl-js/blob/v6.16.0/src/ui/map.ts: `_setupPainter` and the
  throw (4236–4258), context listeners (4187–4188, 4277–4337), `online` (851), `loseContext` on
  remove (4623), defaults (534–558)
- https://github.com/maplibre/maplibre-gl-js/blob/v6.16.0/src/util/worker_pool.ts: release and
  terminate (76–80), worker count (117)
- https://github.com/maplibre/maplibre-gl-js/blob/v6.16.0/src/geo/projection/projection_factory.ts:
  the globe interpolation (47–72)

These were read on `main`:
- https://github.com/maplibre/maplibre-gl-js/blob/main/CHANGELOG.md: 3.0.0, 3.1.0, 5.0.0, 6.0.0,
  6.7.0, 6.16.0, 6.21.0, 6.23.0
- https://github.com/maplibre/maplibre-gl-js/blob/main/docs/guides/v5-to-v6-migration-guide.md
- https://github.com/maplibre/maplibre-gl-js/blob/main/src/util/gpu_initialization_error.ts
- https://github.com/maplibre/maplibre-gl-js/blob/main/src/util/ajax.ts
- https://github.com/maplibre/maplibre-gl-js/blob/main/src/util/request_manager.ts
- https://github.com/maplibre/maplibre-gl-js/blob/main/src/source/protocol_crud.ts
- https://github.com/maplibre/maplibre-gl-js/blob/main/src/style/style.ts: `loadURL`, 466–495
- https://github.com/maplibre/maplibre-gl-js/blob/main/developer-guides/globe.md
- https://github.com/maplibre/maplibre-style-spec/blob/main/src/reference/v8.json: `projection`
- Issues on https://github.com/maplibre/maplibre-gl-js/issues/: 3064, 4811, 6242, 6935, 8461, 8607,
  8689, 8690, 8837, 8883, 8968, 9084, 9150, 9174
- https://registry.npmjs.org/maplibre-gl: latest 6.23.1, published 2026-12-21

**Mapbox** (`mapbox-gl-supported` BSD-3-Clause; Mapbox GL JS v2+ proprietary: numbers read, no code
copied):
- https://registry.npmjs.org/@mapbox/mapbox-gl-supported
- https://github.com/mapbox/mapbox-gl-supported/blob/gh-pages/index.js
- https://docs.mapbox.com/mapbox-gl-js/guides/globe/ (claim)
- https://github.com/mapbox/mapbox-gl-js/blob/main/src/geo/projection/globe_constants.ts
- https://github.com/mapbox/mapbox-gl-js/blob/main/src/geo/projection/globe_util.ts
- https://github.com/mapbox/mapbox-gl-js/blob/main/LICENSE.txt

**PMTiles** (BSD-3-Clause), 4.5.0 as installed:
- https://github.com/protomaps/PMTiles/blob/main/js/src/index.ts: `SharedPromiseCache.getHeader`
  784–801, `trackSignal` 804–821, `getZxy` 1005–1020; local line numbers
- https://github.com/protomaps/PMTiles/blob/main/js/src/adapters.ts
- https://github.com/protomaps/PMTiles/issues/272

**Browsers** (Chromium BSD-3-Clause; Firefox MPL-2.0; WebKit LGPL-2.1/BSD):
- https://chromium.googlesource.com/chromium/src/+/main/content/renderer/webgraphicscontext3d_provider_impl.cc
  (136–154)
- https://chromium.googlesource.com/chromium/src/+/main/third_party/blink/renderer/modules/webgl/webgl_rendering_context_base.cc
  (562–595)
- https://chromium.googlesource.com/chromium/src/+/main/gpu/config/software_rendering_list.json
- https://chromium.googlesource.com/chromium/src/+/main/gpu/config/gpu_util.cc
- https://github.com/mozilla-firefox/firefox/blob/main/modules/libpref/init/StaticPrefList.yaml
- https://github.com/mozilla-firefox/firefox/blob/main/dom/canvas/WebGLContext.cpp
- https://github.com/WebKit/WebKit/blob/main/Source/WebCore/html/canvas/WebGLRenderingContextBase.cpp

**Specs and platform docs:**
- https://registry.khronos.org/webgl/specs/latest/1.0/: context lost and restored,
  `failIfMajorPerformanceCaveat`, `powerPreference`
- https://registry.khronos.org/webgl/extensions/WEBGL_lose_context/
- https://html.spec.whatwg.org/multipage/system-state.html: `navigator.onLine`
- https://developer.mozilla.org/en-US/docs/Web/API/Navigator/onLine
- https://developer.mozilla.org/en-US/docs/Web/API/NetworkInformation
- https://github.com/mdn/browser-compat-data/blob/main/api/NetworkInformation.json
- https://wicg.github.io/netinfo/
- https://github.com/mdn/browser-compat-data/blob/main/api/AbortSignal.json
- https://github.com/mdn/browser-compat-data/blob/main/api/WebGL2RenderingContext.json
- https://w3c.github.io/ServiceWorker/: `Cache.put` and 206
- https://developer.android.com/develop/ui/views/graphics/opengl/about-opengl

**Datasets:**
- https://web3dsurvey.com/webgl2 and https://web3dsurvey.com/ (undated)
- https://caniuse.com/webgl2 (StatCounter, November 2026)

**Patterns and guidance:**
- https://github.com/GoogleChrome/workbox/blob/v7/packages/workbox-strategies/src/NetworkFirst.ts (MIT)
- https://web.dev/articles/performance-poor-connectivity

**Handoff systems:**
- https://cesium.com/learn/cesiumjs/ref-doc/Scene.html
- https://cesium.com/learn/cesiumjs/ref-doc/SceneModePicker.html (Apache-2.0)
- https://developers.arcgis.com/javascript/latest/sample-code/views-switch-2d-3d/ (proprietary)
- https://deck.gl/docs/api-reference/core/globe-view (MIT)
- https://support.google.com/maps/answer/3092439
- https://9to5google.com/2018/08/03/google-maps-globe-zoom-out/ (claim, press)
- https://community.windy.com/topic/16541/windy-3d-mode-is-back (claim, forum)
- https://developer.apple.com/forums/thread/760542 (claim, forum)

**NavCom code** (`relay/integration` at `0e52c0bf`):
- `web/src/routes/terminal/map/+page.svelte` (133–139, 172–211, 285–300)
- `web/src/lib/grid/layers/streets.ts` (82–112, 140–195, 268–326)
- `web/src/lib/grid/topology.ts` (22–25)
- `web/package.json` (63–64)
- `docs/design/map.md` §3 and §5
- `docs/design/panel.md` (455–461)
