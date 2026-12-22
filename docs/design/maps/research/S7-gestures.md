# S7 research: one gesture model

The research team's sheet for foundation **S7** in
[`../../map-program-2026-12-22.md`](../../map-program-2026-12-22.md) §4A. S7 decides:
- an anchor-correct pinch with pan;
- double-tap;
- inertia, and panel.md amended to say it is physics, not flourish;
- trackpads;
- ghost pointers;
- zoom anchored on what is open.

It absorbs these findings from [`../../map-audit-2026-12-22.md`](../../map-audit-2026-12-22.md):
- **G1**: the pinch drifts, measured at 77 px and 47 px on the Redmi A3;
- **G4**: + and − zoom into the South Atlantic;
- **G5**: names smear during gestures;
- **G12**: trackpads;
- **G16**: ghost pointers;
- **LC9**: follow fights the hand.

Every interactive item leans on it.

**Read 2026-12-22.**
- **Code, read on disk.** Nothing was cloned or installed. I read MapLibre GL JS 6.16.0 (our
  engine) and d3-zoom 3.0.0 myself. One analyst read Leaflet 1.9.4 and OpenLayers 10.11.0.
- **Web.** A second analyst read the platform sources: AOSP, Chromium, WebKit, MDN, W3C and WCAG, and
  the Google and Apple docs.
- **Labels.** Numbers computed from constants rather than measured are marked **derived**. Vendor
  statements are marked **claim**. Mechanisms read in code but not run are marked **LIKELY**.
- **Not run.** Nothing was run, because this machine's rules forbid browsers, so there are no
  screenshots or video. The steps are reconstructed from code and docs.

---

## Where NavCom is today (read from the code, 2026-12-22)

`web/src/lib/components/grid/GridMap.svelte` on `relay/integration` at `0e52c0bf`.

- **The pinch is incremental, with a clamp in the middle** (`zoomAt`, `:1114-1124`).
  1. Record the point under the anchor.
  2. Scale.
  3. **`clamp()`**, which also moves `cx` and `cy` (`:382-390`).
  4. Solve the anchor.
  5. **`clamp()` again.**
  - The pinch calls this with `d / pinch` against the **previous** distance, about the current
    midpoint (`:1344-1350`).
  - It never applies the midpoint's own movement as pan.
  - Error from each clamp compounds frame by frame. That is G1's mechanism, confirmed in code.
- **Positions come from `e.offsetX` and `e.offsetY`** in every handler (`:1320-1361`), under
  `setPointerCapture` (`:1321`). `offsetX` is not interoperable (system 8).
- **`pointercancel` is handled, by tap reset and up** (`:1780-1783`). **`lostpointercapture` is not**,
  and nothing resets a stale pointer on the next primary `pointerdown` (G16).
- **Wheel.** `zoomAt(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY)` (`:1368-1372`). It is
  non-passive and calls `preventDefault` on every event (`:1502`).
  - It ignores `deltaMode`, `deltaX` and `ctrlKey`.
  - **Derived:** Chromium encodes a trackpad pinch as `deltaY = 100·ln(scale)` (system 7). So the grid
    zooms by **scale^0.15**: the content moves about a seventh as far as the fingers. That is G12's
    "pinch is slow", quantified.
- **Keyboard** (`:1374-1395`).
  - The arrows pan 15% of the shorter side. `+`, `=` and `-` zoom ×1.5 (0.585 of a level). `0`
    resets.
  - **There is no check for `ctrlKey`, `metaKey` or `altKey`, and `preventDefault` is called.**
  - The canvas has `tabindex="0"`, and the `onfocus` comment says "a tap or a click focuses the canvas
    too".
  - **So after any tap, Ctrl/⌘ with +, − and 0, which is browser zoom, are taken by the map**
    (LIKELY: code read, not run). This is a second route to G12's page-zoom block, by keyboard. All
    three libraries below skip keys with a modifier held.
- **Taps.** `TAP_SLOP = 8` CSS px (`:1318`), which is Android's 8 dp touch slop, since a WebView's CSS
  px is a dp.
  - There is no double-tap, no two-finger tap and no inertia.
  - `touch-action: none` (`:1874`).
  - `touchend` calls `preventDefault` to kill the compatibility click (`:1784-1789`).
- **Measured** (audit M5): 60 fps under gesture on the floor device. **Speed is not the problem. The
  model is.**

---

## Systems studied

### 1. MapLibre GL JS 6.16 handlers (our street engine; BSD-3-Clause; code read)

1. **Problem, for whom.** The street map's touch, mouse, wheel and keyboard. Whatever the grid does,
   the streets already do this, so **"one model" means the grid meets MapLibre, or MapLibre is
   configured to meet the grid.**

2. **Interaction, in steps.**
   - **Event sources** (`handler_manager.ts:249-276`).
     - **Touch Events, not Pointer Events**, on the canvas container. `touchstart` is passive and
       `touchmove` is non-passive.
     - Mouse events, with `mousemove` and `mouseup` on the document. `wheel` is non-passive.
     - The CSS sets `touch-action: none` when both drag-pan and touch-zoom are on.
   - **Pinch** (`two_fingers_touch.ts`).
     - `pinchAround` is the **current** midpoint (`:64`).
     - `zoomDelta = log2(d / d_last)` per move, so it is **incremental** (`:146`, `:209`).
     - It is inactive until the total change reaches **0.1 of a level** (`:143`, `:206`).
     - Rotation engages after **25 px along the touch circle** (`:217`, `:256-272`), which is more
       degrees when the fingers are close together.
     - Pitch is two fingers moving vertically together, both moving ≥ 2 px, within 100 ms of each
       other (`:282`, `:346`).
   - **Pan during a pinch** (`touch_pan.ts:64-96`). The mean of each finger's movement is applied
     after `clickTolerance` (3 px, `map.ts:558`).
   - **Composition** (`handler_manager.ts:544-564`, `:660-756`;
     `mercator_camera_helper.ts:43-51`). This is the anchor math S7 is after.
     1. Find `preZoomAroundLoc`, the place that was under `around − panDelta` *before* this frame.
     2. Apply zoom and bearing.
     3. Call `setLocationAtPoint(preZoomAroundLoc, around)`.
     - **One solve per frame zooms about the midpoint and pans by the midpoint's movement.**
     - Changes from all handlers are merged and applied once per animation frame.
     - The centre is constrained after the solve, so at a bound the anchor slips. With world copies
       on, only the ±85° latitude bound applies.
   - **Taps** (`tap_recognizer.ts:12-14`, `tap_zoom.ts`, `tap_drag_zoom.ts`).
     - **Double-tap zooms in one level at the tap, over 300 ms.**
     - **A two-finger tap zooms out one level at the centroid, over 300 ms.**
     - **Double-tap-and-drag** zooms by `dy / 128` levels. **Dragging down zooms in.**
   - **Wheel** (`scroll_zoom.ts`): see the wheel tables below.
     - Lines are ×40.
     - A value that is an exact multiple of **4.000244140625** means a mouse wheel. `|v| < 4` means a
       trackpad.
     - A gap of more than 400 ms starts a new action, and a 40 ms timer classifies a lone event.
     - Otherwise `|Δt · v| < 200` means a trackpad.
     - Shift divides by 4 for fine zoom.
     - `ctrlKey` matters only to cooperative gestures (`:164`).
     - **A plain wheel always zooms. Nothing pans on wheel.**
   - **Inertia** (`handler_inertia.ts`):
     - Updates are kept for 160 ms.
     - Velocity is measured over the last **60 ms up to the moment of release, not to the last
       movement**, so a finger held still before lifting gets no fling.
     - Pan, zoom, bearing and pitch each have their own parameters.
     - **It is skipped under `prefers-reduced-motion`** unless `essential` (`handler_manager.ts:828`;
       `util/browser.ts:87`).
   - **Keyboard** (`keyboard.ts`): it ignores alt, ctrl and meta (`:53`). Pan is 100 px; zoom is
     ±1 level, eased over 300 ms.

3. **The numbers it uses.**

   | Constant | Value | Where |
   |---|---|---|
   | Pinch activation | 0.1 of a level | `two_fingers_touch.ts:143` |
   | Rotate activation | 25 px of arc | `:217` |
   | `clickTolerance` | 3 px | `map.ts:558` |
   | Double-tap window and distance | 500 ms between taps, 500 ms per touch, 30 px | `tap_recognizer.ts:12-14` |
   | Double-tap and two-finger tap | ±1 level, 300 ms | `tap_zoom.ts:61,72` |
   | Tap-drag zoom | 128 px per level, down zooms in | `tap_drag_zoom.ts:75-86` |
   | Pan inertia | `linearity 0.3`, `easing bezier(0,0,0.3,1)`, `deceleration 2500`, `maxSpeed 1400` | `handler_inertia.ts:10-17` |
   | Zoom inertia | `deceleration 20`, `maxSpeed 1400` | `:20-23` |
   | Bearing / pitch inertia | 1000 / 360; 1000 / 90 | `:25-32` |
   | Inertia buffer and window | 160 ms and 60 ms | `:50,55` |
   | Wheel | line ×40; mouse quantum 4.000244140625; rates 1/100 (trackpad) and 1/450 (wheel); at most ×2 per frame; 200 ms ease | `scroll_zoom.ts:14-28` |
   | Keyboard | pan 100 px, ±1 level, 300 ms | `keyboard.ts:8-10,123-129` |

   **Pan inertia is configurable**: `dragPan: {linearity, easing, deceleration, maxSpeed}` (`shim/drag_pan.ts:7-21`). Zoom inertia is not.

4. **Stack.** TypeScript. Handlers produce deltas, and a manager merges them and applies them once
   per frame.

5. **Privacy.** Not applicable.

6. **Failure modes.**
   - **#8809, open, filed 2026-10-18 against 6.14.0:** "Lifting one finger after a pinch disables
     panning with the remaining finger." Our streets have it.
   - **#2238**, fixed by #3068 (2023): under reduced motion, the map *teleported* to where the fling
     would have ended.
     - **Lesson:** reduced motion must remove the fling, not shorten its animation to zero.

7. **Licence.** BSD-3-Clause.

8. **Take, surpass, forbid.** See the surpass sheet.

### 2. Leaflet 1.9.4, and 2.0 beta (BSD-2-Clause; code read at 1.9.4, releases read)

1. **Problem, for whom.** The most widely embedded open web map, raster-first.
2. **Interaction, in steps** (from `src/map/handler/`).
   - **Pinch is absolute** (`Map.TouchZoom.js:40-104`).
     - At the start, it records the lat/lng under the **initial** midpoint, the start distance and the
       start zoom.
     - Each move: `zoom = z₀ + log₂(d/d₀)`, then a centre that puts that lat/lng under the **current**
       midpoint.
     - **Midpoint movement is pan. Error cannot accumulate across frames.**
     - At most one update per frame.
   - **There is no clamp during the pinch** (`bounceAtZoomLimits: true`).
     - At the end it snaps to `zoomSnap` (1) **about the view centre, not the anchor**, so it drifts by
       up to 2^±0.5 of the offset.
     - **Leaflet has the anchor bug at gesture end.**
   - **Going from two fingers to one does not resume a drag.**
   - **Double-tap** uses the native `dblclick`, with a 200 ms fallback and no distance check. **There
     is no two-finger tap.**
   - **Wheel** zooms. There is no `ctrlKey` handling, and two-finger trackpad scroll zooms.
3. **The numbers.**
   - Inertia: `inertiaDeceleration 3400` px/s², `easeLinearity 0.2`, samples older than 50 ms are
     dropped, and `inertiaMaxSpeed ∞`.
   - Wheel:
     - `wheelPxPerZoomLevel 60` and `wheelDebounceTime 40`;
     - deltas are mapped through a sigmoid that saturates at 4 levels and then **rounded up to a whole
       level**;
     - line ×20, page ×60;
     - `wheelPxFactor` is 3·DPR on a Mac and 2·DPR elsewhere.
   - Click tolerance 3 px (Manhattan). Tap-hold 600 ms with a 15 px tolerance.
   - Keyboard: pan 80 px (×3 with Shift), ±1 level. Ignored with alt, ctrl or meta.
   - Zoom animation 250 ms, `cubic-bezier(0,0,0.25,1)`. No animation for changes over 4 levels.
4. **Stack.** It listens on `document` during a drag, with **no pointer capture**. Positions are
   `clientX − getBoundingClientRect()` on every event, corrected for CSS scale.
5. **Privacy.** Not applicable.
6. **Failure modes.**
   - The end-of-pinch snap is about the view centre.
   - Every wheel burst is at least one whole level, which is why trackpad zoom steps.
   - A pointer that never sends `pointerup` stays in its table forever.
7. **Licence.** BSD-2-Clause.
8. **2.0.** 2.0.0-alpha (2025-05-18) "switched … to PointerEvents".
   - **2.0.0-beta.1** (2026-11-02):
     - respects `prefers-reduced-motion` ("big zooms and pans happen instantly, flyTo doesn't zoom out
       and back in, and inertia is shorter");
     - adds `inertiaMaxSpeed: 1400`;
     - keeps dragging when the pointer leaves the window.
   - The latest prerelease is beta.6 (2026-12-03). npm's `latest` is still 1.9.4.

### 3. OpenLayers 10.11.0 (BSD-2-Clause; code read)

1. **Problem, for whom.** A GIS-grade web map, projection-agnostic.
2. **Interaction, in steps.**
   - **Pinch is incremental, about the current centroid** (`PinchZoom.js:79-98`).
     - `DragPan` also pans by the centroid's movement on the same events (`DragPan.js:99-125`).
   - **The constraint comes first, then the anchor solve** (`View.js:1629-1651`).
     1. The resolution is constrained.
     2. **The anchor is solved with the constrained resolution.**
     3. The centre constraint is applied last.
     - This is the order the grid gets wrong. **At a zoom limit, OpenLayers' anchor stays put.**
   - **During a gesture the constraints are soft.** A log rubber band beyond the limits, at
     `ratio = 50` for resolution and `30·resolution` for the extent.
   - **At the end** (`endInteraction(400, direction)`), the snap goes in the direction of the gesture.
     **No anchor is passed at pinch end**, the same flaw as Leaflet. Wheel does pass one.
   - **Rotation** engages after 0.3 rad accumulated, and snaps to 0 within 5°.
   - **Kinetic pan** (`Kinetic.js`, `new Kinetic(-0.005, 0.05, 100)`).
     - It refuses a fling if the newest sample is more than 100 ms old, if the window is under
       1000/60 ms, if the speed is ≤ 0.05 px/ms, or **if more than one pointer was ever down**.
     - Distance `200·(v − 0.05)` px, over a fixed **500 ms** cubic ease-out.
   - **Wheel** (`MouseWheelZoom.js`).
     - `|Δ| < 4` at the start of a burst means a trackpad, which zooms continuously at 300 px per
       level with no animation.
     - Otherwise it is a wheel: accumulated for 80 ms, at most 1 level per burst, over 250 ms.
     - A trackpad pinch (`ctrlKey` with no physical Ctrl held, tracked through keydown and keyup) is
       **×3**. The source comment: "5 = google maps. 3 = apple maps, MapLibre".
     - Line ×40, page ×300. **`deltaX` is never read.**
   - **Clicks** are synthesised from `pointerup` with a 1 px move tolerance (Chebyshev).
     - **`singleclick` is delayed 250 ms** to tell it from `dblclick`. There is no distance check
       between the taps.
   - **Ghost-pointer defence** (`MapBrowserEventHandler.js:185-194`). On any up, it also deletes one
     tracked pointer whose target differs, because "some platforms assign a new pointerId when the
     target changes".
3. **The numbers.**
   - Kinetic −0.005 / 0.05 px/ms / 100 ms, 500 ms.
   - Double-click: +1 level, 250 ms. Pinch end 400 ms. Rotate end 250 ms. Keyboard 128 px and
     ±1 level, both over 100 ms.
4. **Stack.** Pointer Events. `move` and `up` listen on the document, with **no pointer capture**.
   `touch-action: pan-x pan-y`, plus a non-passive `touchmove` `preventDefault`.
5. **Privacy.** Not applicable.
6. **Failure modes.**
   - The pinch-end snap is about the view centre.
   - Every single tap pays a 250 ms latency.
   - The anchor uses the last *rendered* frame's transform, so it is slightly stale when events
     outrun frames (the analyst's inference).
7. **Licence.** BSD-2-Clause.
8. See the surpass sheet.

### 4. d3-zoom 3.0.0 (ISC; code read)

1. **Problem, for whom.** Generic zoom and pan for SVG and Canvas visualisations. **It is the closest
   peer to a hand-written Canvas map.**
2. **Interaction, in steps** (`src/zoom.js`).
   - **Pinch is fully absolute in world space** (`:340-366`).
     - Each finger stores its world point at touch-down.
     - Each move: `k = |p₁ − p₀| / |l₁ − l₀|`, the screen distance over the world distance. The
       translate puts the world midpoint under the screen midpoint.
     - **Both fingers' world points stay under the fingers to first order, and nothing accumulates.**
     - `constrain` then clamps to `translateExtent`. At an edge the anchor slips, but it does not
       compound.
   - **Wheel** (`:34-35`): `k ×= 2^(−deltaY · (line 0.05 | page 1 | pixel 0.002) · (ctrlKey ? 10 : 1))`.
     - **`ctrlKey` is treated as a trackpad pinch and multiplied by 10.**
     - The anchor is the mouse point from the gesture's start, held for 150 ms (`wheelDelay`).
   - **Double-click or double-tap** (`:303-312`, `:386-390`): ×2 at the point (Shift ×0.5), over 250 ms.
     A double-tap needs two taps within **500 ms** and **< 10 px** apart.
   - **No inertia. No two-finger tap.**
   - The filter ignores secondary buttons and ctrl-click (`:13-14`).
3. **The numbers.** `duration 250`, `touchDelay 500`, `wheelDelay 150`, `clickDistance 0`,
   `tapDistance 10`.
4. **Stack.** Plain JavaScript. Positions come from `d3.pointer`, which uses the client position
   against the bounding rect on every event.
5. **Privacy.** Not applicable.
6. **Failure modes.** There is no inertia, and the clamp comes after the solve, as in the grid.
   **Its absolute formulation is what keeps that clamp from compounding.**
7. **Licence.** ISC. 3.0.1 (2026-11-03) changes only tooling.

### 5. Google Maps (documented behaviour; proprietary; every item a claim)

- **Web, `gestureHandling`** (Maps JavaScript API reference):
  - `"cooperative"`: "Scroll events and one-finger touch gestures scroll the page… Two-finger touch
    gestures pan and zoom the map… Scroll events with a ctrl key or ⌘ key pressed zoom the map."
  - `"greedy"`: "All touch gestures and scroll events pan or zoom the map."
  - `"auto"` (the default) chooses between them by whether the page scrolls or is in an iframe.
  - `isFractionalZoomEnabled` defaults to true on vector maps.
  - The JavaScript docs do not document double-tap or two-finger tap.
- **Android SDK, "Map gestures"**, which says it "supports the same gestures as the Google Maps
  application":
  - "Double tap to increase the zoom level by 1."
  - "**Two finger tap to decrease the zoom level by 1.**"
  - Two-finger pinch.
  - "One finger zooming by double tapping but not releasing on the second tap", then "sliding the
    finger up to zoom out, or down to zoom in."
  - `UiSettings.setScrollGesturesEnabledDuringRotateOrZoom` is on by default, so **pan during a pinch
    is a documented default.**
- **Desktop keyboard** (Maps help): Tab to the map, arrows pan, Shift+arrows move "one square at a
  time", and + and − zoom.
- **Lesson from WebKit.** On 2026-10-04 WebKit added `NeedsGoogleMapsMagnificationWheelDeltaScalingQuirk`
  for macOS (bug 326298, PR 75851). **Even Google's map needed a browser-side fix for Safari's scale
  of trackpad-pinch wheel deltas.**

### 6. Apple Maps and MapKit (documented behaviour; proprietary; claims)

- **HIG:**
  - a double tap means "Zoom in; zoom out if already zoomed in";
  - "Use shortcut gestures to supplement standard gestures, not replace them";
  - "Don't assume that people can use a specific gesture".
- **iPhone User Guide** (iOS 17): "Double-tap (leaving your finger on the screen after the second
  tap), then drag **up to zoom in** or drag down to zoom out." **That is the opposite of Google,
  Android's `ScaleGestureDetector` and MapLibre**, all of which zoom in on a downward drag.
- **MapKit JS `isZoomEnabled`:** "Pinch-to-zoom with a trackpad requires browser touch event
  support."

### 7. The platform underneath: Android, Chromium and the browser input layer

**Android** (AOSP `main`; Apache-2.0). Because a WebView's CSS px is a dp, these apply as they stand:

| Constant | Value | File |
|---|---|---|
| `TOUCH_SLOP` | 8 dp | `ViewConfiguration.java`, `config.xml` |
| `DOUBLE_TAP_TIMEOUT` | 300 ms (first up to second down) | `ViewConfiguration.java` |
| `DOUBLE_TAP_MIN_TIME` | 40 ms | same |
| `DOUBLE_TAP_SLOP` | 100 dp | same |
| `TAP_TIMEOUT` | 100 ms | same |
| `DEFAULT_LONG_PRESS_TIMEOUT` | 400 ms (the user can change it) | same |
| `MINIMUM` / `MAXIMUM_FLING_VELOCITY` | 50 / 8000 dp/s | same, `config.xml` |
| `SCROLL_FRICTION` | 0.015 | same |
| `ScaleGestureDetector` span slop | 2 × touch slop = 16 dp. Quick scale (double-tap-drag) is on, anchored at the tap; dragging down zooms in | `ScaleGestureDetector.java` |
| `OverScroller` | `DECELERATION_RATE = ln 0.78 / ln 0.9` ≈ 2.358, `INFLEXION 0.35`, physical coefficient g·39.37·ppi·0.84 | `OverScroller.java` |

**Chromium flings.**
- `mobile_scroller.cc` reuses Android's values: friction 0.015, deceleration rate 2.3582018,
  inflexion 0.35.
- The desktop default `fling_curve.cc` uses α −5707.62, β 172, γ 3.7.
- The physics-based curve, behind a feature flag, uses 2300 px/s² and at most 2.0 s.

**iOS.** Apple publishes no numbers for `UIScrollView.decelerationRate`. The commonly quoted
0.998/0.99 per ms is from secondary sources only (**not verified**).

**Trackpad pinch on the web.**
- It arrives as **`wheel` with `ctrlKey: true`** in Chrome 31+, Firefox 55+ (macOS) and **Safari 15+**,
  and Windows touchpad drivers "nearly universally" send it too (browser-compat data; Firefox bug
  1052253).
- iOS sends no wheel events for touch.
- **Chromium encodes it as `deltaY = 100·ln(scale)`.** The source comment gives the inverse as
  `Math.exp(-deltaY/100)` (`components/input/touchpad_pinch_event_queue.cc`).
- **Only the first wheel event of a pinch is cancelable.** Later events are cancelable only if that
  first one was prevented.
- The behaviour is "(mostly) undocumented but interoperable" (W3C list, 2024-10). Nothing specifies
  it, and uievents#31 is open.

**Safari `GestureEvent`** (`gesturestart`, `gesturechange`, `gestureend`, with `scale` and
`rotation`) is WebKit-only and "Not part of any specification". **It is needed only for Safari
earlier than 15.**

**`deltaMode`.**
- 0 means pixels, 1 lines and 2 pages.
- **Firefox returns lines only if `deltaMode` is read *before* the delta.** This is a pref
  (`dom.event.wheel-deltaMode-lines.disabled`) that has been on since Firefox 88. The hack is still in
  place (bug 1814084, open).
- Chrome switches to page mode on Windows when the OS is set to scroll by page.
- Libraries convert a line as ×40 (MapLibre, OpenLayers, normalize-wheel), ×20 (Leaflet) or 25 px
  (d3).

**Trackpad scroll versus mouse wheel.**
- **There is no API to tell them apart** (w3c/pointerevents#596, open since 2022).
- A boolean `momentum` on wheel was agreed on 2026-03-11 (#587). It is in Chrome M150 behind a flag,
  and it marks inertia, not the device.

**Passive listeners by default.**
- Only `window`, `document` and `body` are affected: for touch since Chrome 56, and for wheel since
  Chrome 73.
- A listener on the element itself should still pass `{passive: false}` explicitly.

### 8. Pointer Events (W3C Recommendation, 30 June 2026) and their pitfalls

- **Implicit capture.** Direct manipulation "SHOULD behave exactly as if setPointerCapture was
  called". Under capture, events "MUST always be targeted at this element".
  - `lostpointercapture` fires after the capture is released, which includes an implicit release on
    `pointerup` and on suppression.
- **`pointercancel`.**
  - The user agent "MUST suppress a pointer event stream" when it takes over to pan or zoom the
    viewport.
  - `touch-action` changes made during a gesture are ignored.
  - Chrome ignores `touch-action` changes made in a `pointerdown` handler. **Set it in CSS.**
- **`touch-action: manipulation`** "MUST NOT trigger … double-tap zoom".
  - WebKit bug 240917 (open): with `manipulation`, iOS sends no `pointercancel`.
- **`offsetX` and `offsetY` are not interoperable.**
  - Chromium and WebKit measure from the nearest block ancestor, while CSSOM View says the padding
    edge (WebKit bug 271694, Chromium 1518093).
  - Under transforms, Chrome and WebKit scale by every ancestor transform, and Firefox differs by 2×
    in the cited case (w3c/pointerevents#627).
  - **Use `clientX − rect.left`, with a rect cached per gesture.**
- **`getCoalescedEvents`** is in Chrome 58, Firefox 59 and Safari 18.2. **`getPredictedEvents`** is in
  Chrome 77, Firefox 89 and Safari 18.2.
- **Android WebView.**
  - `setBuiltInZoomControls` is false by default, and Capacitor's `zoomEnabled` is false since 6.0.0,
    so page pinch-zoom never competes with the map.
  - **Text zoom follows the system font scale** unless `setTextZoom` is set (`AwSettings.java`).
    Whether that scales canvas `ctx.font` is **not verified**. If it does not, DOM labels and canvas
    labels will diverge on a phone with large text.

### 9. WCAG 2.2: the criteria a map's gestures must meet

- **2.5.1 Pointer Gestures (A).** Multipoint and path gestures need a single-pointer alternative. The
  pinch example's alternative is +/− buttons. **Gestures an author implements are in scope.**
- **2.5.7 Dragging Movements (AA).** "A map allows users to drag the view … and the map has
  up/down/left/right buttons to move the view as well." Content that "implements its own scrolling is
  in scope".
- **2.3.3 Animation from Interactions (AAA).** Motion triggered by an interaction can be turned off.
  The technique is `prefers-reduced-motion`.
- **1.4.4 Resize Text (AA)** is met by "not interfering" with the user agent's zoom.
- **1.4.10 Reflow** exempts the two-dimensional map itself, but not what surrounds it.
  - **Inference:** taking ctrl+wheel *over the map* is defensible. Taking it page-wide, or taking
    Ctrl/⌘ with +, − and 0, is not.
- **Chrome Android** has "Force enable zoom", and iOS since 10 ignores `user-scalable=no`. **People
  who need zoom will override a page that blocks it.**

---

## The numbers side by side

### Pinch: how each formulates it

| | Anchor | Formulation | Midpoint movement → pan | Clamp during the gesture | End |
|---|---|---|---|---|---|
| **Grid today** | current midpoint | incremental (`d/d_last`) | **no** | hard, *between* scale and solve, then again | none |
| MapLibre 6.16 | current midpoint | incremental, but re-anchored on *location* each frame | yes, in the same solve | after the solve (slips only at ±85°) | zoom inertia |
| Leaflet 1.9.4 | **initial** midpoint's lat/lng under the current midpoint | **absolute** | yes, in the same solve | none (bounce) | snap to a whole level **about the view centre** |
| OpenLayers 10.11 | current centroid | incremental | yes, through `DragPan` | **soft rubber band, constraint *before* solve** | direction-biased snap about the view centre |
| d3-zoom 3 | both fingers' world points | **absolute, in world space** | yes | after the solve | none |

### Inertia (derived from each library's constants; 1 CSS px = 1 dp, Android at 160 dpi)

| Release speed | MapLibre: ms / px / start speed | Leaflet: ms / px / start | OpenLayers: ms / px / start | **Android `OverScroller`**: ms / dp |
|---|---|---|---|---|
| 500 px/s | 200 / 15 / **0.50 v** | 147 / 7 / 0.50 v | 500 / 90 / 1.08 v | 333 / 58 |
| 1000 px/s | 400 / 60 / **0.50 v** | 294 / 29 / 0.50 v | 500 / 190 / 1.14 v | **555 / 194** |
| 2000 px/s | 800 / 240 / 0.50 v | 588 / 118 / 0.50 v | 500 / 390 / 1.17 v | 925 / 647 |
| 4000 px/s | 1600 / 960 / 0.50 v | 1176 / 471 / 0.50 v | 500 / 790 / 1.19 v | 1541 / 2157 |

**Reading it.**
- **MapLibre and Leaflet start the glide at half the finger's speed.** That is the slope at t = 0 of
  `bezier(0,0,0.3,1)` (3.33) and of Leaflet's power-5 ease, times `linearity`. **The map visibly brakes
  at the moment of release.**
- At 1000 px/s they travel 3× (MapLibre) and 6.7× (Leaflet) less far than Android's own lists, which
  the floor phone's owner uses every day.
- **OpenLayers lands within 2% of Android's distance at 1000 px/s**, but always takes 500 ms.
- Android's spline starts at exactly the release speed.

The script is `fling.py` in this session's scratchpad.

### Wheel and trackpad (derived)

| | One wheel event of Δ = 100 px | Trackpad pinch (Chromium's `deltaY = 100·ln s`): content scale for a finger scale *s* |
|---|---|---|
| **Grid today** | 0.22 of a level, instant | **s^0.15** (a seventh as fast as the fingers) |
| MapLibre | 0.15 of a level, 200 ms ease | ≈ s^0.5 for small steps |
| Leaflet | **1 whole level**, because it rounds up | steps, since `ctrlKey` is not distinguished |
| OpenLayers | 0.33 of a level, 250 ms | s^0.69 (×3) |
| d3-zoom | 0.2 of a level | s^1.39 (×10) |
| **1:1 with the fingers** | — | `exp(−deltaY/100)` = s^1.0 (Chromium's stated inverse) |

### Taps, keys and thresholds

| | Grid | MapLibre | Leaflet | OpenLayers | d3-zoom | Android / Google |
|---|---|---|---|---|---|---|
| Move slop before a drag | 8 px | 3 px | 3 px (Manhattan) | 1 px | 0 | 8 dp |
| Double-tap window | — | 500 ms | native, or 200 ms | 250 ms (single tap delayed 250 ms) | 500 ms | **300 ms** (40 ms minimum) |
| Double-tap distance | — | 30 px | none | none | 10 px | **100 dp** |
| Double-tap zoom | — | +1 level, 300 ms | +1, 250 ms | +1, 250 ms | ×2, 250 ms | +1 |
| Two-finger tap | — | **−1 level, 300 ms** | — | — | — | **−1** |
| Double-tap-drag | — | 128 px per level, down zooms in | — | — | — | down zooms in (Apple: up) |
| Keyboard pan | 15% of the short side | 100 px | 80 px | 128 px | — | arrows; Shift+arrows "one square" |
| Keyboard zoom | ×1.5 (0.585 of a level) | ±1 level, 300 ms | ±1 | ±1, 100 ms | — | ± |
| Modifier keys skipped | **no** | yes | yes | yes | n/a | — |
| Reduced motion | n/a (no motion yet) | skips the fling | no (2.0: yes) | no | no | — |

---

## Surpass sheet

**What the best does better than anybody.**
- **MapLibre's per-frame composition** zooms about the midpoint and pans by its movement in one
  location-anchored solve. It also measures fling velocity **up to the release**, so a held finger
  never flings.
- **OpenLayers' constraint order**, constrain first and then solve the anchor with a soft rubber band,
  is the only one studied where the anchor survives a zoom limit.
- **d3-zoom's world-space pinch** is the simplest formulation that cannot accumulate error.
- **Android's `OverScroller`** is the only fling studied that keeps the finger's speed.

**How they are built.**
- All of them keep one source of truth for the view state.
- All of them coalesce changes to one apply per animation frame.
- MapLibre and OpenLayers merge independent handlers. Leaflet and d3 solve pinch-pan in one function.

**The lesson of failure.**
- **Leaflet and OpenLayers both snap the zoom at pinch end about the view centre**, so their anchor
  drifts in the last 400 ms. The grid's G1 is the same bug, made worse by running every frame.
- MapLibre #8809 shows that going from two fingers to one is where handler models break.
- MapLibre #2238 shows that reduced motion done as "animate in 0 ms" is a teleport.
- **WebKit's 2026 site quirk** shows that even Google's map got trackpad-pinch scaling wrong in one
  browser.

**What NavCom takes: a draft model for the S7 memo, one for both maps.**

The numbers are starting points for the sweep, not decisions.

1. **Pinch: absolute, as d3 and Leaflet do; constraint first, as OpenLayers does.**
   - At two-finger down, record the world points under both fingers, *d₀* and *z₀*.
   - Each frame:
     - `z = z₀ + log₂(d/d₀)`;
     - constrain `z` **softly**, with a log rubber band past the limits;
     - solve the centre so that the world midpoint sits under the screen midpoint;
     - constrain the centre softly too.
   - At release, animate to the hard limits **with the anchor held**, which neither Leaflet nor
     OpenLayers does.
   - **Re-baseline whenever the number of pointers changes.** Two to one continues as a pan from the
     remaining finger (MapLibre #8809 is the counter-example). One to two restarts the pinch.
   - Activation: Android's 16 dp span slop, or MapLibre's 0.1 of a level.
   - **Positions are `clientX − rect.left`**, with the rect cached at gesture start and refreshed by
     the existing `ResizeObserver`. That fixes G1's horizontal part (system 8).
2. **Fling: continue the finger's speed. That is the physics.**
   - **Velocity.** Use MapLibre's rule, over the last 60–100 ms *up to the release*. No fling if:
     - the newest sample is more than 100 ms old;
     - the speed is under 50 dp/s, Android's minimum;
     - a second finger was down at any point in the gesture (OpenLayers).
   - Cap at 8000 dp/s, Android's maximum.
   - **Curve:** Android's `OverScroller` spline on the grid.
   - **On the streets**, approximate it through `dragPan` (derived):
     - `linearity 0.6` with `easing bezier(0,0,0.3,1)` starts at 1.0 v;
     - `deceleration ≈ 1550` matches Android's 194 dp at 1000 px/s, and gives 776 px against 647 dp at
       2000 px/s;
     - `maxSpeed ≈ 4800`, which is 0.6 × 8000.
   - The next `pointerdown` catches the map.
   - **Reduced motion: no fling at all.** That is MapLibre's default; on the grid it would be a
     deliberate choice to match.
3. **Taps.**
   - Double-tap: +1 level about the tap point, 250–300 ms, within Android's 300 ms and 100 dp.
   - Two-finger tap: −1 level about the centroid. MapLibre and Google both have it.
   - Double-tap-drag: 128 px per level, **down zooms in**, the Android convention MapLibre already
     follows.
4. **Wheel: classify, then act.**
   - Read `deltaMode` **before** the delta, every time, and convert lines at ×40.
   - **`ctrlKey` (a trackpad pinch) zooms by `exp(−deltaY/100)` about the cursor**, at 1:1 in
     Chromium. Sweep the exponent per browser: Safari's scale is suspect (system 5).
   - A plain wheel is classified with MapLibre's tested heuristic: the 4.000244140625 quantum, `|v| < 4`,
     the 400 ms and 40 ms timers, and `|Δt·v| < 200`.
   - Shift divides by 4 for fine zoom.
   - Non-passive, with `preventDefault` from the first event, since only the first is cancelable.
5. **Pointer hygiene (G16).**
   - Keep a map keyed by `pointerId`.
   - Delete on `pointerup`, `pointercancel` **and `lostpointercapture`**.
   - On each primary `pointerdown`, drop entries whose `buttons === 0`. Clear everything on `blur` and
     on `visibilitychange`.
   - Mouse: accept only `isPrimary && button === 0`.
   - Keep `touch-action: none` in CSS. **Use `getCoalescedEvents` where present**, so a pinch on a
     busy frame uses every sample.
6. **Keys.**
   - Skip any key pressed with `ctrlKey`, `metaKey` or `altKey`, as all three libraries do.
   - Never call `preventDefault` on a key the map does not use.
   - **Take ctrl+wheel only while the pointer is over the canvas.**
   - Pick one step for both maps. The grid's ×1.5 against MapLibre's ±1 level is two models today.
7. **Zoom anchored on what is open (G4).**
   - The + and − buttons zoom about the open item when it is on screen.
   - Otherwise they zoom about the centre of the uncovered area. On the streets that is MapLibre's
     padded centre (see [S1](S1-map-shell.md), system 1).
   - Never about the canvas centre.
8. **Names during gestures (G5).**
   - MapLibre draws its text from signed-distance-field glyphs every frame, so names stay sharp at
     any fractional zoom.
   - Leaflet's raster tiles scale as bitmaps during a pinch, labels included, until new tiles
     arrive. That is the grid's G5, and the raster world's known artefact.
   - How OpenLayers' vector labels behave during a gesture was **not read**.
   - **For the grid there are two options:**
     - draw the names every frame, which M5's 60 fps headroom may allow;
     - or hide them during a gesture and draw them on settle.
   - That choice belongs to G5's own item. **The gesture model must emit the "settled" event either
     option hangs on.**

**How NavCom surpasses them.**
- **An anchor that holds at the limits and at release.** Every library studied loses it in one of
  those two places.
- **A fling that keeps the finger's speed**, on both maps, matching the phone the person already
  owns. Two of the three web libraries brake at release.
- **Trackpad pinch at 1:1 in Chromium**, where the others scale the content by the finger scale
  raised to 0.5–1.4, and the grid by 0.15.
- **One model across two engines.** The streets are configured to the grid's fling, double-tap,
  two-finger tap and direction, so the same hand works on both maps.
- **Accessibility held, not traded.**
  - Browser zoom keys and page ctrl+wheel are left alone.
  - Single-pointer alternatives exist for every gesture (WCAG 2.5.1 and 2.5.7: buttons and keys).
  - Reduced motion removes motion instead of teleporting.
- **Offline and privacy.** Nothing here touches the network.

**What doctrine forbids NavCom to copy.**
- **Motion that decorates.** panel.md:459 forbids "easing flourishes on navigation".
  - **The test that separates physics from flourish:** a fling is physics if its first frame moves at
    the release velocity (within 10%) and it ends by friction alone. Anything that starts faster or
    slower, overshoots, or bounces for effect is a flourish.
  - By this test MapLibre's default (0.5 v) and Leaflet's (0.5 v) are flourishes, and OpenLayers'
    (about 1.15 v, fixed 500 ms) nearly is.
  - **The panel.md amendment can carry the test, not just the word "physics".**
- **Rubber-band bounce as play.** The soft constraint is there so that the anchor holds under the
  finger, not to make the map spring.
  - On release it settles once, at the anchor, with no overshoot.
  - Under reduced motion it jumps.
- **OpenLayers' 250 ms delay on every single tap.**
  - The grid's tap opens a record or a region. Somebody reaching for `Distress` or a place on a bad
    night should not wait a quarter-second on every tap so that a double-tap can exist.
  - The open question in the findings below must be answered without that delay, or double-tap must
    give way.
- **`cooperative` gesture handling** (Google, MapLibre). It makes one finger scroll the page and
  shows an overlay telling people to use two.
  - The landing page is a map now, full screen, not a widget in a scrolling document.
  - The overlay is exactly the kind of "do this instead" nag the install-prompt rule bans.
- **Taking page zoom** (the grid today): WCAG 1.4.4 and 1.4.10.

---

## Findings most likely to change a design decision

1. **Fling is a measurable property, so the panel.md amendment can be a test.**
   - Android's own scroller keeps the finger's speed.
   - MapLibre's and Leaflet's defaults start at **half** of it and go 3–7× less far at 1000 px/s.
   - **Decision:**
     - one fling for both maps: the `OverScroller` spline on the grid, MapLibre's `dragPan`
       configured to match;
     - panel.md amended with "first frame within 10% of the release velocity, ends by friction".
2. **Absolute pinch, with the constraint before the solve and the anchor held at release.**
   - The grid's G1 comes from incremental steps with a hard clamp between scale and solve.
   - Leaflet and OpenLayers both still drift at pinch end.
   - **Decision:** d3's world-space formulation, OpenLayers' order, and a release animation that
     neither library has.
3. **Trackpads: ctrl+wheel is the one interoperable pinch path, including Safari 15+.**
   - Safari `GestureEvent` work drops out of G12, needed only before Safari 15.
   - The grid runs at s^0.15 against an available 1:1.
   - **"Two-finger scroll pans" (G12's proposed fix) is a bet.** No library does it, and no API can
     tell a trackpad from a wheel (w3c#596). It needs the desktop personas' A/B, not a default.
4. **The grid takes Ctrl/⌘ with +, − and 0 after any tap** (LIKELY), as well as ctrl+wheel.
   - **Decision:** a fix-lane item now. Skip modifier keys and take ctrl+wheel only over the canvas.
5. **Double-tap collides with tap-to-open.** Every tap on the grid opens something. Three ways out:
   - (a) delay every open by 300 ms, OpenLayers' way, which doctrine resists above;
   - (b) open at once, and let a second tap within 300 ms and 100 dp zoom at that point, keeping the
     card open;
   - (c) no double-tap on the grid, with the two-finger tap and double-tap-drag still offered.
   - **This is a persona A/B**, with the Medic and Outpost as the hard panel.
6. **Direction.** Down zooms in for double-tap-drag on Android, Google and MapLibre; Apple goes the
   other way. **Decision:** Android's, on both maps, because the floor device is Android.

---

## Proposed acceptance tests for the S7 decision memo

Run against the built artifact on the other machine, with CDP `Input.dispatchTouchEvent` for real
multi-touch, and repeat 1, 2 and 6 on the Redmi A3.

1. **Pinch anchor.**
   - Steps: pinch on New York from 40 to 120 px, in 30 steps.
   - Pass:
     - New York ends within **2 px** of the midpoint (today 77 px and 47 px);
     - the same at the maximum zoom and at whole Earth (the limits);
     - the same after release and settle.
2. **Pinch and pan together.**
   - Steps: move the midpoint 200 px during a ×2 pinch.
   - Pass: the anchor's world point ends within 2 px of the final midpoint.
3. **Two fingers to one.**
   - Steps: lift one finger mid-pinch and drag the other 100 px.
   - Pass: the map pans 100 ± 2 px on both maps. On the streets this guards MapLibre #8809.
4. **Ghost pointer.**
   - Steps: dispatch `pointerdown` and `lostpointercapture` with no `pointerup`, then tap a region.
   - Pass: the region opens, and a one-finger drag pans rather than pinching.
5. **Fling.**
   - Steps: release at 1000 px/s.
   - Pass:
     - the first frame's speed is 900–1100 px/s;
     - the distance is 194 ± 40 px on the grid;
     - holding still for 150 ms before release gives no fling;
     - a pinch release gives no fling;
     - under reduced motion there is no fling and no jump.
6. **Trackpad pinch.**
   - Steps: send wheel events with `ctrlKey`, whose deltaY sums to −100·ln 2.
   - Pass: the zoom is ×2 ± 2% about the cursor within 2 px. `preventDefault` takes effect on the first
     event.
7. **Page zoom left alone.**
   - Steps: focus the canvas by a tap, then press Ctrl/⌘ with + and 0.
   - Pass: the key events are not default-prevented, and ctrl+wheel outside the canvas is not
     prevented.
8. **Double-tap and two-finger tap**, if they are adopted.
   - Pass:
     - +1 level about the tap point, within 2 px;
     - −1 level about the centroid;
     - a tap that is not followed by a second opens with **no added delay**, if variant (b) is chosen.
9. **`offsetX` regression.**
   - Steps: put the map inside a CSS-transformed ancestor in a fixture.
   - Pass: taps open what is under the finger.

---

## Not verified, and what would settle it

| | What would settle it |
|---|---|
| The size of Safari's ctrl+wheel `deltaY` for a given pinch scale; Firefox's on macOS | Test 6 in each browser on the other machine. The 1:1 constant is confirmed only for Chromium |
| Whether a canvas `ctx.font` follows Android WebView text zoom | One device check with system font scale at 1.3 |
| iOS Safari: whether `touch-action: none` on the canvas fully stops page pinch-zoom on iOS 18 | The iPhone row of the environment matrix. iOS was not covered by the audit |
| iOS deceleration constants | Apple publishes none. Measure on a device if iOS parity ever matters |
| Whether the grid's Ctrl/⌘ +/− capture happens in practice (Chrome can let pages cancel these) | Test 7 |
| MapLibre zoom inertia after a pinch on the floor phone: wanted, or a surprise? | The persona A/B. The grid may omit zoom inertia; MapLibre's cannot be configured off separately from `touchZoomRotate` |

---

## Sources

All read 2026-12-22. The licence follows each group.

**MapLibre GL JS 6.16.0** (BSD-3-Clause). Installed, and the same as
`https://github.com/maplibre/maplibre-gl-js/tree/v6.16.0/src`:
- `ui/handler_inertia.ts` (10–37, 50, 55, 113–220)
- `ui/handler/scroll_zoom.ts` (14–28, 160–235, 286–345)
- `ui/handler/two_fingers_touch.ts` (64, 143–210, 217–272, 282, 346)
- `ui/handler/touch_pan.ts` (22–96)
- `ui/handler/tap_recognizer.ts` (12–14, 119–122)
- `ui/handler/tap_zoom.ts` (21–75)
- `ui/handler/tap_drag_zoom.ts` (6, 52–86)
- `ui/handler/click_zoom.ts` (33)
- `ui/handler/keyboard.ts` (8–10, 53, 123–129)
- `ui/handler/shim/drag_pan.ts` (7–21)
- `ui/handler_manager.ts` (249–276, 544–564, 660–756, 828)
- `geo/projection/mercator_camera_helper.ts` (43–51)
- `ui/map.ts` (534–558)
- `util/browser.ts` (87)
- `dist/maplibre-gl.css`: `touch-action` rules

**MapLibre issues and PRs:**
- https://github.com/maplibre/maplibre-gl-js/issues/8809
- https://github.com/maplibre/maplibre-gl-js/issues/2238
- https://github.com/maplibre/maplibre-gl-js/pull/3068
- https://github.com/maplibre/maplibre-gl-js/pull/6661
- https://github.com/maplibre/maplibre-gl-js/issues/6691
- https://github.com/maplibre/maplibre-gl-js/pull/8730
- https://github.com/maplibre/maplibre-gl-js/pull/7066
- Mapbox GL #8288 (the origin of the reduced-motion work)

**Leaflet 1.9.4** (BSD-2-Clause):
- Installed, and the same as `https://github.com/Leaflet/Leaflet/tree/v1.9.4/src`:
  - `map/handler/Map.TouchZoom.js`, `Map.Drag.js`, `Map.ScrollWheelZoom.js`,
    `Map.DoubleClickZoom.js`, `Map.Keyboard.js`, `Map.TapHold.js`
  - `dom/Draggable.js`, `DomEvent.js`, `DomEvent.Pointer.js`, `DomEvent.DoubleTap.js`,
    `PosAnimation.js`
  - `map/Map.js`
- https://github.com/Leaflet/Leaflet/releases: 2.0.0-alpha, beta.1, beta.6

**OpenLayers 10.11.0** (BSD-2-Clause):
- Installed, and the same as `https://github.com/openlayers/openlayers/tree/v10.11.0/src/ol`:
  - `interaction/defaults.js`, `DragPan.js`, `PinchZoom.js`, `PinchRotate.js`,
    `MouseWheelZoom.js`, `DoubleClickZoom.js`, `KeyboardPan.js`, `KeyboardZoom.js`,
    `Interaction.js`
  - `Kinetic.js`, `MapBrowserEventHandler.js`, `View.js`, `resolutionconstraint.js`,
    `centerconstraint.js`, `events/condition.js`, `Map.js`, `ol.css`
- https://github.com/openlayers/openlayers/releases/tag/v10.11.0

**d3-zoom 3.0.0** (ISC):
- Installed, and the same as https://github.com/d3/d3-zoom/blob/v3.0.0/src/zoom.js: lines 13–70,
  238–262, 303–312, 334, 340–366, 386–390
- https://github.com/d3/d3-zoom/releases/tag/v3.0.1

**Google** (proprietary; claims):
- https://developers.google.com/maps/documentation/javascript/reference/map
- https://developers.google.com/maps/documentation/javascript/interaction
- https://mapsplatform.google.com/resources/blog/smart-scrolling-comes-to-mobile-web-maps/
- https://developers.google.com/maps/documentation/android-sdk/controls
- https://developers.google.com/android/reference/com/google/android/gms/maps/UiSettings
- https://support.google.com/maps/answer/6396990

**Apple** (proprietary; claims):
- https://developer.apple.com/tutorials/data/documentation/mapkit/mkmapview/iszoomenabled.json
- https://developer.apple.com/tutorials/data/documentation/mapkitjs/map/iszoomenabled.json
- https://developer.apple.com/tutorials/data/design/human-interface-guidelines/gestures.json
- https://support.apple.com/en-asia/guide/iphone/view-maps-iph10d7bdf26/17.0/ios
- https://developer.apple.com/tutorials/data/documentation/uikit/uiscrollview/decelerationrate-swift.struct/normal.json
- https://developer.apple.com/tutorials/data/documentation/webkitjs/gestureevent.json

**Android** (AOSP, Apache-2.0):
- https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/core/java/android/view/ViewConfiguration.java
- https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/core/res/res/values/config.xml
- https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/core/java/android/view/ScaleGestureDetector.java
- https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/core/java/android/widget/OverScroller.java
- https://developer.android.com/reference/android/webkit/WebSettings
- https://chromium.googlesource.com/chromium/src/+/refs/heads/main/android_webview/java/src/org/chromium/android_webview/AwSettings.java
- https://capacitorjs.com/docs/config

**Chromium** (BSD-3-Clause):
- https://chromium.googlesource.com/chromium/src/+/refs/heads/main/components/input/touchpad_pinch_event_queue.cc
- `ui/events/mobile_scroller.cc`, `fling_curve.cc`, `physics_based_fling_curve.cc`,
  `web_gesture_curve_impl.cc`, all on chromium.googlesource.com `main`
- https://groups.google.com/a/chromium.org/g/chromium-dev/c/L_kaBhYFi5U/m/RIMFBx12dJoJ (crbug 289887)
- https://developer.chrome.com/blog/scrolling-intervention
- https://developer.chrome.com/blog/scrolling-intervention-2/
- https://groups.google.com/a/chromium.org/g/blink-dev/c/APeuu5hH8NI
- https://support.google.com/chrome/answer/96810?hl=en&co=GENIE.Platform%3DAndroid

**Firefox** (MPL-2.0):
- https://bugzilla.mozilla.org/show_bug.cgi?id=1052253
- https://bugzilla.mozilla.org/show_bug.cgi?id=1392460
- https://bugzilla.mozilla.org/show_bug.cgi?id=1696384
- https://bugzilla.mozilla.org/show_bug.cgi?id=1814084
- https://bugzilla.mozilla.org/show_bug.cgi?id=1673278
- https://bugzilla.mozilla.org/show_bug.cgi?id=1680669

**WebKit:**
- https://bugs.webkit.org/show_bug.cgi?id=326298
- https://github.com/WebKit/WebKit/pull/75851
- https://bugs.webkit.org/show_bug.cgi?id=225788
- https://bugs.webkit.org/show_bug.cgi?id=218842
- https://bugs.webkit.org/show_bug.cgi?id=240917
- https://bugs.webkit.org/show_bug.cgi?id=271694
- https://webkit.org/blog/7367/new-interaction-behaviors-in-ios-10/

**Standards and MDN:**
- https://www.w3.org/TR/pointerevents3/
- https://github.com/w3c/pointerevents/issues/596
- https://github.com/w3c/pointerevents/issues/587
- https://lists.w3.org/Archives/Public/public-pointer-events/2026JanMar/0064.html (#627)
- https://lists.w3.org/Archives/Public/public-webapps-github/2024Oct/0088.html
- https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/WheelEvent.json
- https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/PointerEvent.json
- https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/Element.json
- https://raw.githubusercontent.com/mdn/browser-compat-data/main/css/properties/touch-action.json
- https://developer.mozilla.org/en-US/docs/Web/API/WheelEvent/deltaMode
- https://developer.mozilla.org/en-US/docs/Web/API/GestureEvent
- https://developer.mozilla.org/en-US/docs/Web/CSS/touch-action
- https://www.w3.org/WAI/WCAG22/Understanding/pointer-gestures.html
- https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html
- https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html
- https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html
- https://www.w3.org/WAI/WCAG22/Understanding/reflow.html

**NavCom code** (`relay/integration` at `0e52c0bf`):
- `web/src/lib/components/grid/GridMap.svelte` (319, 336–360, 382–390, 1114–1124, 1315–1395, 1502,
  1772–1800, 1874)
- `docs/design/panel.md` (455–461)
