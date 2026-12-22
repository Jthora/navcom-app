# S1 research: the map shell and its covers

The research team's sheet for foundation **S1** in
[`../../map-program-2026-12-22.md`](../../map-program-2026-12-22.md) §4A. S1 decides:
- one full-screen layout for both maps;
- one covers model (corners, sheet, side panel) that every fit, bring and tap honours.

It absorbs these findings from [`../../map-audit-2026-12-22.md`](../../map-audit-2026-12-22.md):
- **G2**: the south is held under the sheet, and the far Pacific under the side panel;
- **G3**: a tap opens Com over what was tapped;
- **G10**: taps go through the corners;
- **M9**: the street map is a widget on a document page;
- **M12**: the world is not refitted beside the desktop panel;
- **M15**: the empty corner square;
- **LF21**: 6–8 px targets, and a page that scrolls under the map.

The question this sheet answers is how full-screen map apps keep **what was tapped visible above a
sheet or beside a side panel**: what they do, how they do it, the numbers they use, and where they
fail.

**Read 2026-12-22.** One analyst read the open-source code through the GitHub API, nothing cloned. I
re-read the load-bearing mechanisms myself: Organic Maps' selection tracking, and MapLibre's camera in
the installed `maplibre-gl` 6.16.0.

**No screenshots or video were taken.** The rules for this machine forbid running browsers. The
interaction steps below are reconstructed from code and from vendor documentation. Vendor statements
are marked **claim**. Where something could not be confirmed, it says **not verified**.

---

## Where NavCom is today (read from the code, 2026-12-22)

**Landing page** (`web/src/routes/+page.svelte`):
- **The phone sheet has three detents.**
  - Closed.
  - Half, at `--half: 55%`.
  - Full, at `calc(100% - 4rem)`.
- **It moves by a 200 ms height transition**, or none under reduced motion.
- **The grab is a `<button>`.**
  - A drag past ±40 px moves it a detent.
  - Anything shorter is a tap that cycles half ↔ full.
  - So a single-pointer alternative to dragging exists (WCAG 2.5.7).
  - The sheet snaps on release; it does not follow the finger.
- **On a wide screen Com is a side panel**, `min(28rem, 42%)` wide, and the map is told
  `--map-sheet: 0px`. **Nothing tells the map about the panel's side, which is the cause of M12 and G2.**

**The grid** (`GridMap.svelte`):
- It already keeps a covers list. That list holds the corners as boxes, plus `inset`, `reach` and
  `sheet` at the foot.
- `bring()` computes `floor = height - max(inset, reach, sheet)`. **The foot is the only side it
  knows.**
- A tap opens Com and never moves the map (G3). Only missions are brought into view.

**The streets** (`web/src/lib/grid/layers/streets.ts`):
- MapLibre with **no camera padding at all**.
- `frame()` is `fitBounds(..., { padding: 24, duration: 0 })`.
- `centre()` is `easeTo({ center, duration: 400 })`.
- Attribution is `{ compact: true }`, MapLibre's default, at the bottom right.
- `NavigationControl` is at the top right.

---

## Systems studied

### 1. MapLibre GL JS camera padding (our engine; code read at 6.16.0)

1. **Problem, for whom.** It lets any MapLibre app say which part of the canvas is covered, so the
   camera, its centre and its fits work in the part that is not.

2. **Interaction** (from `src/ui/camera.ts`, `src/geo/edge_insets.ts` and
   `src/render/transform_helper.ts`):
   - **`setPadding(p)` is exactly `jumpTo({padding: p})`.** It is instant and does not animate.
   - **`easeTo({padding})` and `flyTo({padding})` animate the padding.** Per the JSDoc, "the map keeps
     this padding once the transition ends".
   - **The camera's centre moves into the padded area.**
     - `EdgeInsets.getCenter()` returns `((left + width - right) / 2, (top + height - bottom) / 2)`,
       clamped to the canvas.
     - `transform.centerPoint` "accounts for padding".
     - So `getCenter()`, the zoom buttons and `easeTo({center})` all act about the centre of what is
       uncovered. **This is the fix for the G4 class of bug on the streets, for free.**
   - **The padding shifts the vanishing point.** At pitch, the horizon's perspective centres on the
     uncovered area, not on the canvas. This matters for 2.1.
   - **`fitBounds(b, {padding})` adds its padding on top of the map's current padding by default.**
     - `cameraForBounds` passes `fitPadding` and `mapPadding` separately.
     - `absolutePadding: true` makes it replace the map's padding instead.
     - The source says "This will become the default in version 7".
   - **`fitBounds` also takes `offset`** (pixels, relative to the centre) and `maxZoom`.
   - **Controls do not move with padding.** No file in `src/ui/control/` reads the padding. The
     attribution, the navigation buttons and the scale sit in their CSS corners whatever the camera's
     padding is.
   - **Debugging:** `map.showPadding = true` draws the padded area.

3. **Numbers.**
   - Padding is in CSS px, per side.
   - Default padding is 0 on every side.
   - `fitBounds` default padding is 0.
   - **`maxPitch` defaults to 60.**

4. **Stack.** WebGL2. The camera state lives in `transform`.

5. **Privacy.** Not applicable: all of this is local.

6. **Failure modes.**
   - The `absolutePadding` default will flip in v7. Code that relies on additive padding changes
     meaning at the upgrade.
   - `setPadding` is a jump. Calling it on every frame of a sheet drag moves the map under the finger.

7. **Licence.** BSD-3-Clause.

8. **Take, surpass, forbid.**
   - **Take:** one `setPadding` per settled change of the covers. Every fit, bring and button then
     inherits it, and `fitBounds` adds only a margin (24 px today) inside the uncovered area. Write
     `absolutePadding` explicitly now, so v7 changes nothing.
   - **Surpass:** controls and attribution placed by the same covers model rather than by
     MapLibre's corners (finding 1 below).
   - **Forbid:** nothing.

### 2. Organic Maps (offline maps; Apache-2.0; code read)

1. **Problem, for whom.**
   - An offline map for anyone, on low-end Android too.
   - The place page (a bottom sheet) must not hide the point that was tapped.

2. **Interaction**, from `libs/map/framework.cpp`, `libs/drape_frontend/frontend_renderer.cpp`,
   `selection_tracking.cpp`, and on Android `PlacePageController` and `PlacePageUtils`:
   1. **A tap selects without centring.**
      - `OnTapEvent` → `ActivateMapSelection` → `SelectObject(..., keepInView=false)`.
      - The renderer records the screen as it was (`m_startRect`) in a `SelectionTrackInfo`.
   2. **The sheet settles.**
      - `onStateChanged` ignores SETTLING and DRAGGING.
      - On any other state it calls `nativeSetVisibleRect(0, 0, screenWidth, placePageDistanceToTop)`.
   3. **The map scrolls by the least amount that keeps the selection inside the new visible
      rectangle.** `SelectionTrackInfo::CalcOffset` does this, for example
      `offset.y = min(startPos.y - pos.y, newViewport.maxY() - rect.maxY())`. The move is animated.
   4. **When the sheet lowers again, the same code rolls the scroll back** toward where the map was.
   5. **On dismiss**, if the track info is still alive, the map animates back to `m_startRect`.
   6. **Any touch on the map kills the track info.** These reset it:
      - `OnTouchMapAction(isMapTouch)`;
      - `OnScaleRequested` and `OnScaleEnded`;
      - a tap on the compass.

      After that there is no roll-back and no restore: **the person's own move wins.**
   7. **An item already scrolled out of view is not chased.** `outOfView` with `keepInView=false`
      gives no offset.
   8. **Search results and bookmarks are different.** They are centred in the visible viewport with
      `SetViewportCenter(..., trackVisibleViewport=true)`, and re-centred whenever that viewport
      changes.
   9. **iOS** (`VisibleArea.swift`) builds the visible frame from every view that declares which
      sides it covers.

3. **Numbers.**
   - The selection rectangle is inflated by `kOffset = 50 × visualScale` px.
   - Polygon bounds are scaled by 1.2.
   - There is no scroll when the selection is larger than the viewport.
   - Viewport updates are ignored if the rectangle is under 100 px or the change is under 0.5 px.
     Android ignores a distance to the top under 100 dp. iOS ignores an area under ¼ of the screen.
   - Peek is the preview plus 56 dp of buttons plus 32 dp, animated over **200 ms**.
   - Zoom on opening a bookmark with no stored scale: 17 (`GetUpperComfortScale`).
   - Landscape `place_page_bottom_sheet_width_ratio` is 0.65. **Not verified** where it is applied.

4. **Stack.** A C++ renderer ("drape"); Material `BottomSheetBehavior` on Android; Swift on iOS.

5. **Privacy.** A tap resolves against offline data on the device. Nothing is sent.

6. **Failure modes.**
   - [#14601](https://github.com/organicmaps/organicmaps/issues/14601), open: on iPad **the side
     panel is not counted in the visible viewport**, so "Place Page can cover the point that the camera
     centers". **This is NavCom's M12 and G2 exactly.**
   - [PR #14279](https://github.com/organicmaps/organicmaps/pull/14279): fitting a rectangle in the
     visible viewport went wrong on rotated maps, leaving corners outside.

7. **Licence.** Apache-2.0.

8. **Take, surpass, forbid.**
   - **Take the rule whole:**
     - least scroll on a tap;
     - recompute on settle only;
     - roll back on close, but only if the person has not touched the map since;
     - never chase what they scrolled away from;
     - centre on what was *brought* (a search or a bring).
   - **Surpass:**
     - one covers model on all four sides, so a side panel counts (their #14601);
     - one code path for both entry points, where they have two.
   - **Forbid:** nothing.

### 3. OsmAnd (offline maps; GPL-3.0 code, some artwork CC-BY-NC-ND or proprietary; code read)

1. **Problem, for whom.** The context menu ("card") for a tapped point must not cover the point.

2. **Interaction** (`MapContextMenuFragment.java`, `MapDisplayPositionManager.java`):
   - **Portrait.** On the card's change to or from `HEADER_ONLY`, `adjustMapPosition` shifts the map
     so the marker sits at least `MARKER_PADDING_DP = 20` above the card's top.
   - **Landscape.** It shifts the marker at least `MARKER_PADDING_X_DP = 50` right of the side panel.
   - **Full screen is not chased.** Going `FULL_SCREEN` uses the `HALF_SCREEN` position.
   - **No double shift.** The manual shift is skipped when the map's focus is already off-centre: a
     ratio more than 0.01 from 0.5.
   - **The zoom buttons ride the card's top**, over 200 ms (`DecelerateInterpolator`).
   - **Landscape panels report themselves as covered rectangles** (`ICoveredScreenRectProvider`).
     `calculateVisibleMapRect()` subtracts them.

3. **Numbers.**
   - **Card states:**
     - `HEADER_ONLY`;
     - `HALF_SCREEN`, at **0.75** of the view height (`getHalfScreenMaxHeightKoef`);
     - `FULL_SCREEN`.
   - Entering HALF_SCREEN zooms to **17** if the map is below 17.
   - The landscape panel is **360 dp**.
   - **Focus ratios.**
     - Ratio Y: 0.25 (middle-top), 0.5 (centre), 0.70 (middle-bottom), 0.85 (bottom).
     - Ratio X: 0.5, or 0.75 / 0.25 when shifted.

4. **Stack.** Java on Android, with a native renderer.

5. **Privacy.** The tap is resolved locally.

6. **Failure modes.**
   - Three overlapping systems: a custom ratio, a display position and a manual shift. Guards exist
     only to stop them shifting twice.
   - No specific issue was found in a quick search.

7. **Licence.** GPL-3.0 for the code. NavCom takes ideas and numbers, not code.

8. **Take, surpass, forbid.**
   - **Take:**
     - a fixed margin beyond the card edge (20 dp vertical, 50 dp horizontal);
     - the map does not chase a full-screen card;
     - controls ride the sheet's top.
   - **Surpass:** one system, not three.
   - **Forbid:** copying code (GPL).

### 4. StreetComplete (OSM survey app; GPL-3.0; code read)

It runs on Compose Multiplatform with **MapLibre** (through maplibre-compose), the closest stack to
ours.

1. **Problem, for whom.** The quest form sheet must show the element it asks about.

2. **Interaction** (`CameraInspectionEffect`, `MapStateUtils.kt`, `MainMapCameraState.kt`):
   - **Opening a quest** calls `cameraState.focus(geometry, sheetPadding)`. That is a camera fit with
     the sheet's padding as its margin.
   - **Opening an overlay form** leaves the map in place.
   - **Closing** restores the camera saved before the sheet opened, keeping the current bearing and
     tilt ("too distracting and obstrusive" to reset them). If the person was following their own
     position, it returns there instead.
   - **The crosshair** sits at the centre of the padded area (`positionAtCenter(padding)`).

3. **Numbers** (`ui/theme/Dimensions.kt`).
   - **Peek** is `max(0.6 × window height, 360 dp)`.
   - **Form width:**
     - portrait, at most 480 dp;
     - landscape, `clamp(0.5 × width, 320 dp, 480 dp)`.
   - **Map padding:**
     - portrait: top is the inset + 56 dp (the buttons), bottom is the peek minus the top inset;
     - landscape: left is the form width.
   - **Zoom on focus** is `min(fitted − 0.5, 19)`, applied only if it changes by more than 0.5.
   - **Durations:**
     - focus: `450 ms × zoom change`, at least 450;
     - restore: `300 ms × zoom change`, at least 300;
     - locate: 600 ms, at `LOCATE_ZOOM = 18`.
   - **Zoom buttons** show by default only on windows of at least 500 × 500 dp.

4. **Stack.** Kotlin Multiplatform, Compose, MapLibre Native.

5. **Privacy.** Taps resolve against data already downloaded.

6. **Failure modes.** The padding is the **resting** peek, not the live height, so dragging the sheet
   higher can cover the element. No issue was found.

7. **Licence.** GPL-3.0. Ideas and numbers only.

8. **Take, surpass, forbid.**
   - **Take:**
     - padding from the resting detent, not the live drag;
     - a fit that zooms only when the change is worth it (0.5);
     - restoring the camera from before the sheet opened, unless the person moved it.
   - **Surpass:** re-pad when the sheet *settles* at a new detent, which they do not do.
   - **Forbid:** copying code (GPL).

### 5. ATAK-CIV (tactical awareness; GPL-3.0 per `LICENSE.md`; code read)

1. **Problem, for whom.** A tactical map for teams, with drop-down panes for detail and tools.

2. **Interaction** (`DropDownReceiver.java`, `SidePane.java`, `MapView.java`):
   - **A pane resizes the map surface rather than covering it.**
     - In landscape the map becomes `width − width × fraction` wide.
     - Otherwise it loses `height × fraction` of its height.
   - **After layout it polls until the map has changed size**, up to 50 × 100 ms (5 s), then sends
     `MAP_RESIZED`.
   - **The focus point is the centre of the surface plus an offset**, and `onSizeChanged` re-sends
     it.
   - **The selected item gets an outline marker owned by the pane.** The marker follows the item, and
     the pane closes if the item is deleted.
   - **Not verified:**
     - whether the geographic centre is kept across a resize;
     - whether the radial menu pans to fit.

3. **Numbers.**
   - Pane fractions: 1/4, 1/3, 3/8, 5/12, 7/16, 1/2, 5/8, 2/3 and 1.
   - Handle thickness: 0.05 in landscape, 0.12 in portrait.
   - The example plugin uses half width, full height in landscape, and full width, half height in
     portrait.

4. **Stack.** Java on Android, with an OpenGL engine (takkernel).

5. **Privacy.** Not applicable to this behaviour.

6. **Failure modes.**
   - Resizing a GL surface is dear. It needs polling (up to 5 s), and it moves every map widget.
   - The code's own note (ATAK-14582): the surface misbehaves at size 0, so the map is hidden then.

7. **Licence.** GPL-3.0.

8. **Take, surpass, forbid.**
   - **Take:**
     - pane sizes as fractions per orientation;
     - a selection mark owned by the pane's lifetime (gone when the pane closes).
   - **Surpass:** pad rather than resize. A WebGL canvas resized while a pane moves re-allocates its
     drawing buffer on every step, the same cost G6 already pays on the grid.
   - **Forbid:** copying code (GPL).

### 6. CalTopo (SAR and backcountry mapping; proprietary; every item a claim)

1. **Problem, for whom.** Planning and SAR mapping on the web and on phones.

2. **Interaction** (training pages and the 2026-03-04 update post):
   - **Two sidebars.**
     - Left, "Map Objects": collapsible by tab or Ctrl-O, and resizable by dragging.
     - Right, "Map Layers": Ctrl-L.
   - The scale is at the bottom left; the copyright and the locate button at the bottom right.
   - **March 2026:** the Map Object dialog moved to the bottom left of the map, and overlapping
     objects get a "deconfliction" list there.
   - **Mobile:** a fixed centre crosshair with a readout of its coordinates and elevation.

3. **Numbers.** None published. **Not verified:**
   - whether selecting pans the map;
   - the panel sizes.

4. **Stack.** Proprietary web and native.

5. **Privacy.** Hosted. Not studied here.

6. **Failure modes.** Not public.

7. **Licence.** Proprietary.

8. **Take, surpass, forbid.**
   - **Take:**
     - the centre crosshair with a live readout, for placing points (the streets' `middle()` already
       places a point at the centre);
     - a list when taps overlap (G15: thirteen pairs of records share a point exactly).
   - **Forbid:** nothing studied.

### 7. Google Maps SDKs and JavaScript API (proprietary; documentation, normative for the SDK)

1. **Problem, for whom.** Every app that puts its own UI over a Google map.

2. **Interaction.**
   - **`GoogleMap.setPadding(l, t, r, b)` on Android, `mapView.padding` on iOS:**
     - "The camera's target will reflect the center of the padded region."
     - Camera calls and the built-in buttons act "relative to the padded region".
     - `getCameraPosition`, `Projection` and `getVisibleRegion` return the padded region.
     - "UI controls are offset from the edge of the container". **Unlike MapLibre, the controls move
       with the padding.**
     - Google's terms require bottom padding under custom bottom UI "so that the logo and legal
       notices will always be visible".
   - **JS API:**
     - `fitBounds(bounds, padding)` fits "in the part of the map that remains after padding is
       removed".
     - **`panToBounds(bounds, padding)` "pans the map by the minimum amount necessary"**, the same
       idea as Organic Maps' least scroll.
     - There is no persistent padding option on the JS `Map`.

3. **Numbers.** None. Whether padding changes animate is **not verified**.

4. **Stack.** Proprietary.

5. **Privacy.** Every tile request goes to Google, which is outside NavCom's model. Studied for the
   behaviour only.

6. **Failure modes.** The Google Maps app's own sheet states were **not verified** from a primary
   source.

7. **Licence.** Proprietary.

8. **Take, surpass, forbid.**
   - **Take:**
     - controls and legal text ride the padding;
     - the least-pan verb, for which MapLibre has no equivalent, so we write it, about ten lines over
       `project` and `panBy`.
   - **Forbid:** Google as a tile source.

### 8. Material bottom sheets (material-components-android; Apache-2.0; code read)

1. **Problem, for whom.** The Android default sheet that most map apps on the platform inherit.

2. **Interaction.** Collapsed, half-expanded and expanded states.
   - With `fitToContents=true` (the default), half-expanded is skipped.
   - The drag handle's click cycles collapsed → half → expanded **when an accessibility service is
     on** (`BottomSheetDragHandleView`).

3. **Numbers.**
   - `halfExpandedRatio` is **0.5**.
   - **Automatic peek** is `max(64 dp, parentHeight − parentWidth × 9/16)` (the "16:9 keyline").
   - Hide threshold 0.5, hide friction 0.1, significant velocity 500.
   - **Maximum width is 640 dp.**
   - The drag handle is drawn 32 × 4 dp, with a minimum touch target of 48 dp (that value was not
     re-checked).
   - A docked side sheet is **256 dp**.

4. **Stack.** Android Views.

5. **Privacy.** Not applicable.

6. **Failure modes.** Tapping the handle to cycle detents works only with an accessibility service on.
   For everybody else the sheet is drag-only.

7. **Licence.** Apache-2.0.

8. **Take, surpass, forbid.**
   - **Take:**
     - the 16:9 peek arithmetic as a starting point for landscape phones, where our fixed 55% half
       already inverted once (`+page.svelte:1270`);
     - a maximum sheet width on wide phones.
   - **Surpass:** we already cycle on tap for everybody. Keep it.

### 9. Apple: sheets, MapKit and the HIG (proprietary; documentation)

1. **Problem, for whom.** iOS and iPadOS apps over maps, and Apple Maps' own card.

2. **Interaction.**
   - **`UISheetPresentationController` detents.**
     - `.medium()` is "approximately half the height of the screen".
     - The HIG says the grabber can be tapped "to cycle through the detents … also works with
       VoiceOver".
     - `largestUndimmedDetentIdentifier`: without dimming, "the undimmed area around the sheet
       responds to user interaction". A map behind a sheet stays live.
   - **HIG, Maps:**
     - "**Keep the location on your map visible when displaying a place card**" (via
       `selectionAccessoryOffset`).
     - Place the logo and legal link "10 points above the lowest resting position of the card".
     - "Clearly identify elements that people select."
   - **MapKit:**
     - `setVisibleMapRect(_:edgePadding:animated:)`.
     - In SwiftUI, `safeAreaInset` keeps UI from hiding the logo and legal link (WWDC23 10043).

3. **Numbers.**
   - Medium is about ½.
   - The legal text sits 10 pt above the lowest resting card.
   - Logo padding is 7 pt at the sides and 10 pt above and below.
   - Apple Maps' own card positions and its iPad sidebar were **not verified**.

4. **Stack.** UIKit and SwiftUI.

5. **Privacy.** Not studied.

6. **Failure modes.** None found.

7. **Licence.** Proprietary.

8. **Take, surpass, forbid.**
   - **Take:**
     - legal text pinned to the **lowest resting** detent, so it never jumps as the sheet moves;
     - an undimmed map behind the half sheet, so it stays operable;
     - the selected thing marked, not only centred.
   - **Forbid:** nothing.

### 10. Standards that bind the shell

**WCAG 2.2** (W3C Recommendation):
- **2.5.7 Dragging Movements (AA).**
  - The rule: "All functionality that uses a dragging movement for operation can be achieved by a
    single pointer without dragging".
  - What it binds: the sheet, and any pitch or rotate that is drag-only.
  - Where NavCom stands: the sheet passes (the grab cycles on tap). The streets' pitch is drag-only,
    since `NavigationControl` has `visualizePitch: false` and no pitch button. **That is a 2.1
    concern.**
- **2.5.8 Target Size (Minimum) (AA).** At least 24 × 24 CSS px, or spaced so that a 24 px circle
  centred on each target does not touch another. **LF21's 6–8 px phone targets fail this.**
- **2.4.11 Focus Not Obscured (Minimum) (AA).** A focused component may not be "entirely hidden due
  to author-created content".
  - For user-movable content, only the initial positions count.
  - Content the user opened may cover focus if they can reveal it without moving focus.
  - **What it binds:** focus on a map mark or corner must not sit wholly under a sheet at rest.

**The viewport and the keyboard** (Chrome, read 2026-12-22):
- Since Chrome 108 on Android, the on-screen keyboard resizes only the visual viewport by default.
- `<meta name="viewport" content="interactive-widget=resizes-content">` restores resizing the layout
  viewport. `overlays-content` resizes nothing.
- **"These changes do not affect WebView"**, so the Android shell keeps its activity's soft-input
  behaviour.
- The Com search field in the sheet therefore behaves differently on the site and in the app. **The
  covers model must read the visual viewport, not assume either.**

**Safe areas.** `env(safe-area-inset-*)` is Baseline since January 2020 (MDN). The landing page
already uses it with `viewport-fit=cover`.

---

## The numbers side by side

| | Sheet heights | Margin kept beyond the cover | Zoom on select | Animation | When it recomputes | Wide screens |
|---|---|---|---|---|---|---|
| **NavCom today** | closed / 55% / 100% − 4rem | grid: the foot only; streets: none | none | 200 ms height | on detent change, foot only | side panel `min(28rem, 42%)`, **not told to the map** |
| Organic Maps | peek = preview + 56 + 32 dp | 50 px × visual scale | 17 for bookmarks | 200 ms peek; animated scroll | **on settle**; ignores < 100 px, < 0.5 px | iPad side panel **missed** (#14601) |
| OsmAnd | header / **0.75** / full | 20 dp vertical, 50 dp horizontal | 17 if below | 200 ms for controls | header ↔ half only | 360 dp panel as a covered rectangle |
| StreetComplete | peek `max(0.6h, 360 dp)` | fit margin from the padding | fit − 0.5, at most 19, only if Δ > 0.5 | 450 ms × Δzoom, at least 450 | on open, from the **resting** height | form `clamp(0.5w, 320, 480 dp)` |
| ATAK | pane fractions 1/4 to 1 | not applicable: the map is resized | not verified | polls up to 5 s | on resize | half width in landscape |
| Material | half **0.5**; peek `max(64 dp, h − w·9/16)` | not applicable | not applicable | not applicable | not applicable | max width 640 dp; side sheet 256 dp |
| Apple | medium ≈ ½, large | legal text 10 pt above the lowest rest | not applicable | not applicable | not applicable | not verified |
| Google SDK | not verified | the padding; controls ride it | not applicable | not verified | per `setPadding` | not applicable |
| MapLibre 6.16 | not applicable | `fitBounds` padding **adds** to the map's | not applicable | `easeTo` animates padding; `setPadding` jumps | per call | not applicable |

---

## Surpass sheet

**What the best does better than anybody.** Organic Maps' selection tracking:
- It scrolls only as far as needed, and only when the sheet settles.
- It undoes the scroll when the sheet lowers.
- It returns the map on close, **but only if the person never touched it**.
- It never chases something the person moved away from.

The map moves exactly as much as the cover forces, and the person's own hand always wins.

**How it is built.**
- One visible-rectangle setter, fed by whichever UI covers the screen.
- A small state object per selection: the start rectangle, the snapped sides, and keep-in-view.
- It is reset by any touch, scale or compass tap.
- The offset is computed in screen space and converted to a geographic offset, so it works in
  perspective too: the selection's pivot height is used.

**The lesson of failure.** Organic Maps #14601 is the bug NavCom has today, M12 and G2: a model of the
covers that knew only the bottom. Every system that grew a side panel later grew this bug. OsmAnd
fixed it with covered-rectangle providers. ATAK avoided it by resizing the map, which costs a
re-layout of the surface and polling for up to 5 s.

**What NavCom takes.**

1. **One covers model: four insets, not a foot.** Every cover reports its own rectangle and the side
   it covers:
   - the corners;
   - the sheet, at its **resting** detent;
   - the side panel;
   - the Distress strip;
   - the safe areas;
   - the visual viewport when the keyboard is up.

   The model reduces them to `{top, right, bottom, left}` plus the list of boxes (the grid's labels
   already avoid boxes). Recompute on **settle**, never per frame of a drag.
2. **Both engines read it.**
   - **Streets:** `map.setPadding(insets)` once per change. Then `fitBounds` with an explicit
     `absolutePadding: false` and a 24 px margin, zoom buttons about the uncovered centre, and a
     vanishing point that is right at pitch.
   - **Grid:** `bring()` and the fit use all four sides. Today they use the foot only.
3. **Two verbs, one code path.**
   - **`reveal(item)`, for a tap.** Least scroll so the item plus a margin is inside the uncovered
     rectangle. No zoom.
     - Margin: Organic Maps' 50 px; OsmAnd's 20 dp; settle the number by sweep.
     - Roll back on close if and only if nothing touched the map in between.
     - Nothing chased once it is off screen by the person's own pan.
   - **`bring(box)`, for a search result, a mission, a Distress or "Show everybody".** Centre and fit
     inside the padded area. Zoom only if the change exceeds 0.5 (StreetComplete).
4. **The sheet never chases full.** At the full detent the map keeps the half-detent padding
   (OsmAnd). Only a strip of the map is visible then, and moving it under a full sheet is motion
   nobody sees.
5. **Controls and legal text ride the covers.**
   - MapLibre's attribution and `NavigationControl` are placed by our corners, not by MapLibre's CSS
     corners.
   - The ODbL credit sits above the **lowest resting** detent (Apple's rule), so it neither jumps
     nor hides.
6. **Selection is marked, not only centred** (Apple HIG; ATAK's outline). The mark lives as long as
   the screen that opened it.
7. **Pane sizes by fraction per orientation** (ATAK, StreetComplete):
   - a landscape phone gets a side sheet `clamp(0.5w, 320, 480)`, not a bottom sheet;
   - a wide screen gets `min(28rem, 42%)`, as today, but now counted.

**How NavCom surpasses it.**
- **Offline.** All of this is arithmetic on the device, with no round trip.
- **Honest about age.** A revealed blip carries its age line inside the margin, so the margin is sized
  to the mark plus its readout, not the dot alone. That means about 24 px more below a blip.
- **The device floor.**
  - Padding, not resizing. ATAK's resize re-allocates the GL drawing buffer, and the grid already
    pays that per sheet move (G6).
  - Recompute on settle. Changes under 0.5 px are ignored.
- **The Distress.** A rule no studied system has: **a Distress is never under a cover.** When a
  Distress is on the board, `bring` runs on every covers change, not only on open. It is a tested
  invariant in item 2.2. This is the only case where the map may move without the person's hand,
  which invariant 2 justifies.
- **One model for two engines.** Every system studied has one engine. Ours has two, and the same
  insets drive both, so the 1.1 handoff keeps the uncovered centre across engines.

**What doctrine forbids NavCom to copy.**
- **Google's and Cesium's hosted tiles, as a means.** Their padding APIs are studied for behaviour
  only.
- **Moving the map to follow a person by default** (Follow, LC9). The covers model must never
  re-centre on a blip's movement. Only the person's act or a Distress moves the camera.
- **A sheet that dims and blocks the map.** Apple's undimmed detent is the right one. A dimmed map
  under a sheet makes the board unreadable during a Distress.

---

## Findings most likely to change a design decision

1. **MapLibre's padding moves the camera, not the controls.**
   - `setPadding` re-centres `getCenter()`, the zoom buttons and the vanishing point into the
     uncovered area.
   - No control reads it. Once the street map goes full-screen with a sheet (C2), the bottom-right
     ODbL attribution and the top-right navigation buttons will sit under covers.
   - **The shell must place them itself, and attribution needs a test.**
   - Separately, `fitBounds` padding is **added** to the map's padding in 6.x, and the default flips
     in v7. Write `absolutePadding` explicitly.
2. **Tap and bring are different verbs, with different motion.**
   - The best system scrolls the least for a tap and undoes it on close, and centres only what was
     brought.
   - It gives the person's touch absolute priority, so the roll-back is cancelled.
   - Today NavCom has only `bring`, for missions, and nothing for a tap (G3).
3. **Covers on four sides, recomputed on settle.**
   - The desktop side panel tells the map `--map-sheet: 0px` and nothing else (`+page.svelte`). That
     is Organic Maps' open iPad bug exactly.
   - Every system that handles side panels has the panel report its own covered rectangle.
4. **The keyboard differs between the site and the app.**
   - Chrome 108+ resizes only the visual viewport; Android WebView is "not affected" by that change.
   - So the sheet's search field and the covers must be read from `visualViewport`, and tested in
     both.

## Not verified, and what would settle it

| Gap | What would settle it |
|---|---|
| The Google Maps app's sheet states, and whether padding changes animate in its SDKs | A run on a device, under instrument M, not this machine |
| Apple Maps' card positions and iPad sidebar | The same |
| Whether CalTopo pans on select | The same |
| Whether ATAK keeps the geographic centre across a pane resize, and whether its radial menu pans to fit | Reading `AtakMapController` further, or a run |
| Where Organic Maps applies its 0.65 landscape ratio | Reading its layout files |
| The reveal margin | Sweep 24, 50 and 72 px against task time and misses under instrument M |

## Sources

All read 2026-12-22.

**MapLibre GL JS** (BSD-3-Clause), 6.16.0 as installed (`node_modules/maplibre-gl/src`), which is the
same as these tagged files:
- https://github.com/maplibre/maplibre-gl-js/blob/v6.16.0/src/ui/camera.ts: `setPadding`,
  `cameraForBounds`, `_cameraForBoxAndBearing`, `_fitInternal`, the `absolutePadding` docs
- https://github.com/maplibre/maplibre-gl-js/blob/v6.16.0/src/geo/edge_insets.ts: `getCenter`
- https://github.com/maplibre/maplibre-gl-js/blob/v6.16.0/src/ui/map.ts: `defaultMaxPitch = 60`,
  `showPadding`
- https://github.com/maplibre/maplibre-gl-js/tree/v6.16.0/src/ui/control: no control reads the
  padding

**Organic Maps** (Apache-2.0):
- https://github.com/organicmaps/organicmaps/blob/master/libs/drape_frontend/selection_tracking.cpp
- https://github.com/organicmaps/organicmaps/blob/master/libs/drape_frontend/frontend_renderer.cpp:
  `ProcessSelection`, `OnNewVisibleViewport`, `OnTouchMapAction`, `OnScaleRequested`
- https://github.com/organicmaps/organicmaps/blob/master/libs/map/framework.cpp
- https://github.com/organicmaps/organicmaps/blob/master/android/app/src/main/java/app/organicmaps/widget/placepage/PlacePageController.java
- https://github.com/organicmaps/organicmaps/blob/master/iphone/Maps/UI/AvailableArea/VisibleArea.swift
- https://github.com/organicmaps/organicmaps/issues/14601
- https://github.com/organicmaps/organicmaps/pull/14279

**OsmAnd** (GPL-3.0):
- https://github.com/osmandapp/OsmAnd/blob/master/OsmAnd/src/net/osmand/plus/mapcontextmenu/MapContextMenuFragment.java
- https://github.com/osmandapp/OsmAnd/blob/master/OsmAnd/src/net/osmand/plus/helpers/MapDisplayPositionManager.java
- https://github.com/osmandapp/OsmAnd/blob/master/OsmAnd/src/net/osmand/plus/settings/enums/MapPosition.java

**StreetComplete** (GPL-3.0):
- https://github.com/streetcomplete/StreetComplete, under
  `app/src/commonMain/kotlin/de/westnordost/streetcomplete/`: `ui/theme/Dimensions.kt` and
  `screens/main/map/{MapStateUtils,MainMapCameraState,CameraInspectionEffect,ViewportUtils}.kt`

**ATAK-CIV** (GPL-3.0):
- https://github.com/deptofdefense/AndroidTacticalAssaultKit-CIV, under
  `atak/ATAK/app/src/main/java/com/atakmap/android/dropdown/`: `DropDownReceiver.java`,
  `SidePane.java`; plus `LICENSE.md`

**CalTopo** (claims):
- https://training.caltopo.com/all_users/getting-started/map-tour
- https://blog.caltopo.com/2026/03/04/update-map-object-sar-changes/

**Google:**
- https://developers.google.com/maps/documentation/android-sdk/configure-map ("Set up map padding")
- https://developers.google.com/maps/documentation/ios-sdk/configure-map
- https://developers.google.com/maps/documentation/javascript/reference/map (`fitBounds`,
  `panToBounds`)

**Material** (Apache-2.0):
- https://github.com/material-components/material-components-android/blob/master/lib/java/com/google/android/material/bottomsheet/BottomSheetBehavior.java
- https://github.com/material-components/material-components-android/blob/master/lib/java/com/google/android/material/bottomsheet/BottomSheetDragHandleView.java

**Apple:**
- https://developer.apple.com/documentation/uikit/uisheetpresentationcontroller
- https://developer.apple.com/design/human-interface-guidelines/sheets
- https://developer.apple.com/design/human-interface-guidelines/maps
- https://developer.apple.com/documentation/mapkit/mkmapview/setvisiblemaprect(_:edgepadding:animated:)
- https://developer.apple.com/videos/play/wwdc2023/10043/

**Standards and platform:**
- https://www.w3.org/TR/WCAG22/ (2.5.7, 2.5.8, 2.4.11)
- https://developer.chrome.com/blog/viewport-resize-behavior
- https://developer.mozilla.org/en-US/docs/Web/CSS/env
