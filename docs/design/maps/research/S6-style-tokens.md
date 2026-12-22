# S6 research: style tokens for both maps

Research team (scout, analyst, synthesist) for foundation **S6** in
[`map-program-2026-12-22.md`](../../map-program-2026-12-22.md) §4A: *panel.md tokens generate both
maps' styles; Low signature repaints both; contrast floors of 3:1 enforced by a test.* Absorbs LF23
(Low signature doesn't recolour the streets), G20 (map lines 1.5–2.3:1) and G19.

Read 2026-12-22. Every web source carries its URL and that date. **Claim** marks a vendor's or an
advocate's statement that nothing here checked. Where the system is open source and installed in the
worktree, the analyst read the code: `maplibre-gl` 6.16.0 (BSD-3-Clause),
`@maplibre/maplibre-gl-style-spec` 26.5.1 (ISC), `@protomaps/basemaps` 5.7.2 (BSD-3-Clause). Numbers
marked **measured** come from running the installed `layers()` function in Node and computing WCAG 2
contrast; no browser and no build was run.

---

## 0. Internal prior art, read first

- `web/src/lib/grid/layers/streets.ts:131-136, 203-221`: the streets read six tokens **once, at
  mount**, via `getComputedStyle`, then spread Protomaps' `dark` flavor with `background` and `earth`
  set to `--t-ground` and the POI hues set to `--t-muted`. Nothing re-reads them when the signature
  changes. That is LF23.
- `web/src/lib/grid/layer.svelte.ts:47-50`: the grid reads its `Ink` **once per frame**, so it already
  follows Low signature. It also states the rule the streets don't yet follow: in Low signature, tone
  barely separates anything (ink to muted ΔE 10, muted to faint ΔE 2), so **shape, fill and size carry
  every difference**.
- `web/src/lib/terminal/tokens.css:156-207`: Low signature is `--t-ground #000`, ink `#C98A2E`, the
  state ladder by brightness (station 8.2:1 > on-call 5.8 > auto 5.1 > dark 4.7), and `--t-alarm
  #DF4232` as the only red.
- `web/src/routes/terminal/map/+page.svelte:477-482`: MapLibre's controls are themed with tokens, so
  they follow the signature. **Their icons don't**: `filter: invert(0.85)` on MapLibre's `#333` icon
  fill gives about `#b5b5b5` (relative luminance about 0.46), brighter than Low signature's own ink
  (0.31). In Low signature the zoom and compass glyphs are the whitest thing on the screen.
- panel.md P5 and P9: Low signature removes white, keeps luminance at the floor and is amber-dominant.
  It is not on a timer and not on a sensor. `prefers-contrast: more` outranks it.

---

## 1. Systems studied

### 1.1 Protomaps basemaps: flavors and `layers()` (read in code)

1. **Problem, for whom.** One function turns a colour object (a *flavor*) into a complete MapLibre
   layer list for the Protomaps tile schema. It is for anybody restyling a basemap without hand-editing
   about 70 layers.
2. **Interaction.** `layers(source, flavor, { lang, labelsOnly? })` returns `LayerSpecification[]`.
   `namedFlavor('light' | 'dark' | 'white' | 'black' | 'grayscale')` gives the defaults. A custom
   flavor is `{ ...namedFlavor('dark'), buildings: '…' }`. The docs say nothing about switching at
   runtime: you regenerate the layers and set the style again.
3. **Numbers (measured, v5.7.2, `dark` flavor).**
   - 71 layers: 1 background, 15 fill, 41 line, 14 symbol.
   - **78 colour paints are literals, 4 are expressions.** One is zoom-dependent: `roads_minor`
     `line-color` interpolates `#3d3d3d` → `#333333` from z11 to z16. Three are data-driven:
     `landcover` and `landuse_park` `fill-color` (`match`/`case` on `kind`) and `pois` `text-color`.
   - The Flavor type has about 110 fields: 20 area colours, 10 tunnel, 7 road casings, 7 roads,
     10 bridge, 14 label and halo, optional fonts, and the nested `pois` (8 hues) and `landcover`
     (7 classes).
   - **Hues survive the project's override.** `park_a #1c2421`, `landuse_park #192a24`, landcover
     grassland `rgba(30,41,31)`: dark, but green, and green is `--t-station`.
   - **Contrast of today's streets against `--t-ground #0B0E12` (measured):**

     | Class | Colour | Ratio | | Class | Colour | Ratio |
     |---|---|---|---|---|---|---|
     | buildings | `#111111` | **1.02** | | highway | `#474747` | 2.08 |
     | railway | `#000000` | **1.09** | | boundaries | `#5b6374` | 3.21 |
     | road casings | `#1f1f1f` | 1.17 | | city label | `#7a7a7a` | 4.51 |
     | minor_b, other | `#333333` | 1.53 | | major road label | `#666666` | 3.37 |
     | water | `#31353f` | 1.58 | | minor road, subplace label | `#525252` | 2.48 |
     | minor_a, major, link | `#3d3d3d` | 1.78 | | country label | `#5c5c5c` | 2.89 |

     That is G20's "1.5–2.3:1", reproduced from the code. The `black` flavor is worse: its roads are
     1.27:1 against its own earth.
4. **Stack and data.** Plain TypeScript, no runtime dependencies. It emits MapLibre style JSON for the
   Protomaps vector schema. **Sprites are per flavor** (`sprites/v4/<flavor>`): rasters, not SDF, so
   their colours can't be driven by tokens. The project serves `grayscale`.
5. **Privacy.** Nothing leaves the device. It is a pure function.
6. **Failure modes.** A flavor change means regenerating about 70 layers and calling `setStyle`. The
   palettes are tuned for looks, not WCAG: every dark flavor's roads sit under 2.1:1.
7. **Licence.** BSD-3-Clause for the code (package.json). Tiles are ODbL (OpenStreetMap). The docs
   site says "BSD and ODbL".
8. **Take / surpass / forbid.** See §2.

Sources: https://docs.protomaps.com/basemaps/maplibre, https://docs.protomaps.com/basemaps/flavors,
https://raw.githubusercontent.com/protomaps/basemaps/main/styles/src/flavors.ts (all read
2026-12-22); installed package read in code.

### 1.2 MapLibre GL JS: `global-state`, `setStyle` diff, paint transitions (read in code)

1. **Problem.** Changing a style's look at runtime without tearing the map down.
2. **Interaction.** Three routes:
   - **(a) `setPaintProperty`**, one property at a time.
   - **(b) `setStyle(next, { diff: true })`.** Style-spec `diff.mjs` emits commands including
     `setPaintProperty`, `setSprite`, `setGlyphs`, `setGlobalState` and `setProjection`, so a sprite
     can change in place.
   - **(c) A `global-state` expression in any property**, with a root `state` block for defaults,
     then `map.setGlobalStateProperty(name, value)`. Supported since GL JS 5.6.0, Native Android
     13.7.1 and iOS 7.0.0.
3. **Numbers and behaviour (read in `maplibre-gl-dev.mjs` 6.16.0, `Style._applyGlobalStateChanges`
   about line 47675).** On a global-state change, each layer is sorted into one of four cases:
   - **A paint property that reads the ref and is not data-driven** is updated in place
     (`_updatePaintProperty`) and **transitions from the prior state**. No tile work.
   - **A data-driven paint property** (one that also reads feature properties) makes
     `setPaintProperty` return true. That calls `_updateLayer`, which marks the **whole source
     `"reload"`**: every loaded tile of that source is parsed again in the worker. Data-driven values
     do not transition (line 14699).
   - **A layout property or filter** that reads the ref also reloads the source.
   - **Light and sky** re-evaluate and transition.

   The style's root `transition` defaults to **300 ms** (`v8.json`), so a signature switch fades over
   300 ms unless the style sets `{"duration": 0}`.
   **Validator rule (style-spec `gl-style-validate.mjs:4947`):** *"\"zoom\" expression may only be used
   as input to a top-level \"step\" or \"interpolate\" expression."* Wrapping an existing zoom
   interpolation in `['case', ['==', ['global-state','sig'], 'low'], …]` is **invalid**. The `case`
   has to go *inside* each stop's output.
4. **Stack.** WebGL2, with a worker for tile parsing.
5. **Privacy.** Local.
6. **Failure modes.** A repaint that touches a data-driven colour silently costs a full re-parse of the
   basemap source. On the Redmi (M6: p95 40–53 ms per frame flat) that is a visible hitch. The only
   difference between "cheap" and "reload" is whether a colour expression reads `["get", …]`.
7. **Licence.** BSD-3-Clause (maplibre-gl), ISC (style-spec).
8. See §2.

Sources: https://maplibre.org/maplibre-style-spec/state/,
https://maplibre.org/maplibre-style-spec/expressions/,
https://maplibre.org/maplibre-gl-js/docs/examples/filter-layer-symbols-using-global-state/ (read
2026-12-22); installed code read.

### 1.3 Mapbox Standard: style configuration and colour themes (docs; proprietary)

1. **Problem.** One maintained basemap that apps restyle through a **small named configuration**
   rather than by editing layers.
2. **Interaction.** `map.setConfigProperty('basemap', 'lightPreset', 'night')`. The example page says
   configuration changes happen *"without reloading the style"*. The config can also be set at
   construction, or in style JSON under `imports[].config`.
3. **Numbers.**
   - `lightPreset`: `dawn | day | dusk | night`.
   - `theme`: `default | faded | monochrome | custom`. `custom` takes `theme-data`, a base64 PNG
     **cube-strip LUT** (height ≤ 32 px, width = height²) that remaps every colour in the style.
   - About 17 colour overrides (`colorRoads`, `colorMotorways`, `colorWater`, `colorLand`,
     `colorGreenspace`, …), 13 `show*` toggles, and POI density 1–5.
   - Example GL JS version: v3.37.0.
4. **Stack.** Mapbox GL JS v3, Mapbox tiles, and style imports.
5. **Privacy.** Mapbox's tile and telemetry terms. The server learns the view.
6. **Failure modes.** A community write-up warns that a LUT tuned to today's defaults *"may not apply
   as expected"* once Standard's colours change. A transform aimed at the input colours is brittle
   against upstream changes. The docs don't say whether a preset change animates.
7. **Licence.** Mapbox GL JS v2 and later are proprietary, under Mapbox's terms (known; not re-read
   today). Studied for the API shape only.
8. See §2.

Sources: https://docs.mapbox.com/map-styles/standard/guides/,
https://docs.mapbox.com/mapbox-gl-js/example/set-config-property/,
https://docs.mapbox.com/help/tutorials/create-a-custom-color-theme/ (via search summary),
https://docs.mapbox.com/style-spec/reference/types/ (via search summary), all 2026-12-22.

### 1.4 Google Maps JavaScript API `colorScheme` (anti-inspiration for runtime switching)

`ColorScheme.LIGHT | DARK | FOLLOW_SYSTEM`, for roadmap and terrain only. Google's page says it can
be set **only when the map is initialised**, and changing it afterwards has no effect. A runtime
switch therefore means a new map instance: a new WebGL context, refetched tiles, and the
context-loss exposure of S5 (LC7, LC8). Proprietary. Source:
https://developers.google.com/maps/documentation/javascript/mapcolorscheme (via search summary,
2026-12-22).

*Scouted only.* **Apple MapKit JS `colorScheme`** is documented as a constructor option. A runtime
setter wasn't confirmed:
https://developer.apple.com/documentation/mapkitjs/mapconstructoroptions/colorscheme.

### 1.5 IHO S-52, ECDIS colour tables (read in full text; the strongest primary on night displays)

1. **Problem.** Ships' electronic charts must stay readable from bright sun to a blacked-out bridge,
   **without costing the watchkeeper's night vision**. Same job, older and regulated.
2. **Interaction.** Day, dusk and night colour tables, chosen by the mariner, with fine adjustment
   between them.
3. **Numbers (S-52 Ed. 6.1(.1), Oct 2014, clarifications to June 2015).**
   - §2.1.1, design considerations: *"night when so little luminance is tolerated that area colours are reduced to shades of dark
     grey (**maximum luminance of an area colour is 1.3 cd/sq.m compared with 80 cd/sq.m. for bright
     sun**) and **only fine lines can be bright**."*
   - §2.2.6: at night, *"important features are distinguished by redundant symbol/linestyle coding as
     well as colour."* Also: *"A dark colour may drop below the screen cut-off and become black."* And
     the mariner should *"adjust the night display … by contrast control, not by brightness."*
   - UI rule, §3.4.3 (a separate text panel on the same screen): *"At night it is essential that any interface panel or other
     information added … should **never generate more light than the chart display itself**."* And:
     *"Even a small panel of text in this colour can produce more light on the bridge than the entire
     route monitoring chart display."*
   - §4.2.2: *"some area-fill colours are indistinguishable on the night display … colours of lines may
     be difficult to distinguish."*
4. **Stack.** Calibrated displays, CIE-specified colour tables, and redundant symbology.
5. **Privacy.** Not applicable.
6. **Failure modes recorded in the standard itself:**
   - text panels overwhelming the dimmed chart;
   - brightness controls crushing dark colours to black;
   - one-depth-zone displays losing absolute colour meaning, answered with a pattern rather than a
     colour.
7. **Licence.** © IHO publication. Principles only; nothing is copied.
8. See §2.

Source: https://iho.int/uploads/user/pubs/standards/s-52/S-52%20Edition%206.1.1%20-%20June%202015.pdf
(read 2026-12-22 via text extraction).

### 1.6 WCAG 2.2 SC 1.4.11 Non-text Contrast (normative text and Understanding doc)

1. **Text.** *"Parts of graphics required to understand the content"* need **3:1 against adjacent
   color(s)**, *"except when a particular presentation of graphics is essential."*
2. **The Understanding doc never mentions maps.** Its graph example says *"each line in a graph"*
   needs 3:1 against the background, but lines *"do not need to contrast with each other."* For
   several adjacent colours or a gradient, *"choose the least contrasting area to test."* It also warns
   that *"particularly thin lines … may be rendered … with a much fainter color."*
3. **Numbers (derived from the WCAG 2 formula).**
   - Contrast is `(L1 + 0.05) / (L2 + 0.05)`.
   - On pure black, 3:1 needs **relative luminance ≥ 0.10**; on `#0B0E12`, ≥ 0.114.
   - The first neutral grey at 3:1 on `--t-ground` is `#606060` (measured 3.08).
   - The first amber on Low signature's black is about `#77521b` (3.01).
   - Today's `--t-line` (1.35:1 neutral, 1.28:1 low) and `--t-line-strong` (1.90, 1.79) **cannot
     carry a required map line.**
4. **Advocate's critique (claim).** The author of APCA argues that WCAG 2 overstates contrast for
   dark colour pairs, enough that its ratios are unreliable for dark mode. This is not normative and
   the evidence comes from APCA's own author. Sources:
   https://www.github.com/Myndex/SAPC-APCA/blob/master/documentation/WhyAPCA.md, and the Bath
   accessibility blog
   (https://blogs.bath.ac.uk/digital-content-and-development/2024/11/08/the-times-they-are-a-changin-for-how-we-measure-colour-contrast/),
   both via search summary, 2026-12-22.

Source: https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html (read 2026-12-22).

### 1.7 Design-token pipelines: DTCG 2025.10 and Style Dictionary

1. **Problem.** One source of colour truth emitted to several platforms.
2. **The modules.** The W3C Design Tokens Community Group published the **Format, Color and Resolver
   Modules 2025.10** (final CG reports, 2025-10-28).
   - **Color** supports sRGB, Display P3, OKLCH and the other CSS Color 4 spaces.
   - **Resolver** expresses *sets* plus *modifiers* with *contexts* (for example
     `theme: light | dark`), and resolves one document into one output per input: *"the number of
     possible resolutions equals the product of the context counts."* A `signature: document | low`
     modifier is exactly this shape.
3. **Style Dictionary** (Apache-2.0) builds tokens out to CSS, JS and other formats.
4. **Privacy.** Build-time only.
5. **Failure modes.** Another dependency and another format for a project whose tokens are about
   30 lines of CSS.
6. **Licences.** W3C Community Final Specification Agreement (reports); Apache-2.0 (Style Dictionary,
   LICENSE read).

Sources: https://www.w3.org/community/reports/design-tokens/CG-FINAL-resolver-20251028/ (read),
https://www.w3.org/community/reports/design-tokens/CG-FINAL-format-20251028/ and
https://www.w3.org/community/reports/design-tokens/CG-FINAL-color-20251028/ (via search summary),
https://raw.githubusercontent.com/style-dictionary/style-dictionary/main/LICENSE (read). All
2026-12-22.

### 1.8 OsmAnd and Organic Maps day/night modes (anti-inspiration for switching)

**OsmAnd** offers four map modes, documented: Day, Night, Sunrise/Sunset, and Light sensor
(Android-only, from the ambient light sensor). Android Auto follows the car's signal. Source:
https://osmand.net/docs/user/map/vector-maps/ (via search summary, 2026-12-22). Code under GPL-3.0 (licence from
knowledge, not re-read; code not read here).

**Organic Maps** issues report that "Auto" switches only navigation, and that the night style *"is
unusable at day time because it's low contrast."* Its January 2026 release lists "higher-contrast dark
theme colors", with no numbers. Sources:
https://polar.sh/organicmaps/organicmaps/issues/749 (via search),
https://organicmaps.app/news/2026-01-16/higher-contrast-dark-theme-colors-parking-rental-and-charging-capacity-and-more-in-the-january-2026-release/
(read 2026-12-22).

**MapTiler** says its January 2026 "OpenStreetMap Dark" redesigned the palette and contrast for night,
and that its SDK switches by system setting or time of day (**claim**, no numbers). Source:
https://www.maptiler.com/news/2026/01/openstreetmap-dark-the-community-favorite-now-optimized-for-the-night/
(read 2026-12-22).

### 1.9 Stellarium night mode (a lesson about leaks)

Stellarium's night mode tints the whole window red *"to preserve the user's dark adapted vision"*.
Its bug history records surfaces the mode **didn't reach**:
- *"Dialog windows are not affected by night vision mode"* (launchpad bug 539665, since fixed);
- stars, star labels and some plugin elements (bug 682033, 2010).

That is the same class of failure as LF23 and as the control icons in §0: a night mode is only as good
as the one surface it forgot. GPL-2.0-or-later (from knowledge, not re-read). Sources: https://launchpad.net/bugs/539665,
https://bugs.launchpad.net/stellarium/+bug/682033/+activity (via search summary, 2026-12-22).

### 1.10 CARTO Dark Matter (the neutral dark basemap, prior art)

CARTO describes Dark Matter as a *"dark gray map, good for polygon/line data"*: a basemap that stays
neutral so overlaid data carries the hue, which is this project's rule in the industry's own words.
- **Licence (LICENSE.md, read):** style code BSD-3-Clause, design CC-BY 4.0, and **hosted tiles
  restricted to enterprise customers and non-profit grants**.
- It is OpenMapTiles-schema, not Protomaps, so the take is the palette logic, not the file.

Source: https://raw.githubusercontent.com/CartoDB/basemap-styles/master/LICENSE.md and
https://github.com/CartoDB/basemap-styles (2026-12-22).

### 1.11 Dark adaptation: the physiology the palette rests on (secondary sources only)

- **Mesopic vision and the Purkinje shift.** As light falls, rods (peak about 507 nm) take over.
  **Reds look darker** and blues brighter before colour vision fades. Rods barely respond to long
  wavelengths, which is why red and amber light preserve adaptation.
- **The aviation trend:** guidance now stresses minimal *intensity* over colour, and NVG-compatible
  lighting has moved to blue-green.

Primary FAA handbook pages refused the fetcher (403), so these are secondary sources and need a
primary read before anything leans on them.

Sources (search summaries, 2026-12-22): https://en.wikipedia.org/wiki/Purkinje_effect,
https://en.wikipedia.org/wiki/Mesopic_vision, https://www.flyingmag.com/cockpit-lighting-choices/,
https://studentpilot.com/2012/06/10/medical-handbook-for-pilots-chapter-13-cockpit-lighting/.

---

## 2. Surpass sheet

| Question | Answer |
|---|---|
| **Best at anything** | **S-52** at the night rule: *areas dark, only fine lines bright, UI never brighter than the chart*. **Mapbox Standard** at the API shape: a dozen named slots changed at runtime without a reload. **MapLibre `global-state`** at the mechanism: one call, paint updated in place, open source and already installed |
| **How it is built** | S-52: calibrated CIE tables plus redundant symbology. Mapbox: style imports with a config schema and a LUT pass. MapLibre: expressions that record their global-state refs, so each layer knows which properties to re-evaluate and which sources to reload |
| **The lesson of failure** | Google: a scheme fixed at init forces a rebuild. Stellarium and our own LF23: a night mode leaks through whatever wasn't routed through it. Mapbox LUTs: a transform keyed to upstream colours breaks when upstream changes. Protomaps: palettes tuned by eye sit at 1.0–2.1:1 |

### Take

1. **One token source, two signatures, generated styles.** Keep `tokens.css` authoritative. Add a
   `tokens.ts` that mirrors it, or generate both from one small JSON shaped like the DTCG Resolver
   (`signature: document | low`). A dependency is not needed at about 30 tokens: Style Dictionary is
   an option, not a requirement. **A test checks that CSS and TS agree.**
2. **A short slot list, Mapbox-style, not 110 flavor fields.** Map the Protomaps Flavor onto about
   twelve slots derived from tokens:
   - ground;
   - fill-quiet (land use, parks, landcover: **all one neutral**, no green);
   - water-fill;
   - building-fill;
   - edge (building outline, shoreline);
   - road-minor, road-major and barrier (highway, rail);
   - casing;
   - label, label-quiet, halo.

   Flavor fields are then a pure function of slots. The 3 data-driven colour expressions collapse to
   literals once every landcover class and park kind gets the same fill-quiet. That also removes the
   last green.
3. **Repaint with `global-state`, paint-only.** Build the layer list twice, once from each
   signature's slots. Zip the two lists: wherever a colour differs, emit `['case', ['==',
   ['global-state', 'signature'], 'low'], low, document]`. For the one zoom-interpolated colour, push
   the `case` **into each stop's output**, because the validator rejects it outside. With no
   data-driven colour left, **a signature switch reloads no tiles**. Set the style's root
   `transition: { duration: 0 }`: the motion test says a palette fade is decoration. Our own layers
   (blips, area, trail) read their colours the same way. The hatch image is re-made with
   `map.updateImage`.
4. **S-52's luminance bands, in Low signature.**
   - **Area fills ≤ relative luminance about 0.016.** That is 1.3/80 from S-52, taken as a fraction of
     display white: an approximation, since S-52 is in absolute cd/m². Today's `--t-line #2A1D08`
     sits at 0.014: it is the brightest any area may be.
   - **Lines that carry meaning ≥ 0.10**, which is WCAG 3:1 on black.
   - A gap of about 6× between areas and lines is what *"only fine lines can be bright"* means in
     numbers.
5. **A UI that is never brighter than the map.** S-52's rule turns into a test on the four corners
   over the map in Low signature. The first defect it finds is the control icons at about `#b5b5b5`:
   tint them with the signature's ink (`--t-muted` as an SVG mask colour, not an `invert()` filter).
6. **Redundant coding.** Barriers and states differ by line style, width and shape, not tone alone.
   The grid already holds this rule (`layer.svelte.ts:47`), and S-52 holds it for the same reason.
7. **Test by enumeration, against the built style.** Call the style builder for each signature and
   walk every layer:
   - every colour comes from the slot set;
   - every **required** class clears 3:1 against **each** fill it can sit on, at z13, z15 and z17
     (zoom stops evaluated), taking the least-contrasting pair as the Understanding doc says;
   - no hue appears outside the state tokens;
   - in Low signature, fills stay under the area band.

   This is a Node test, with no browser. It checks the artifact MapLibre receives, not the token
   file, per CLAUDE.md's "prefer a test against the built artifact".

### Surpass

- **Declare what "required to understand" means on this map.** WCAG leaves that open for maps, so
  write it down and test it. Proposed required set:
  - streets (minor and up);
  - barriers to a walk: highways, rail, water edges;
  - building outlines at z ≥ 16;
  - every blip, ring, area edge and label that names something.

  Not required: land use, park fills and landcover tints. They may sit near ground.

  Nobody else ships a contrast contract for a basemap. This one is falsifiable.
- **Both signatures pass 3:1, and Low signature passes it with less light.** Thin lines get the
  luminance; areas get almost none. Mapbox's night preset and the Protomaps dark flavors put light
  into area fills and starve the lines. S-52 does the opposite, and so would this.
- **Off the device floor's critical path.** No `setStyle`, no tile reload, no second WebGL context
  (which Google's model forces), and zero-duration transitions.
- **Honest under `prefers-contrast: more`.** It already outranks Low signature (panel.md P9). It also
  gets a third slot set at higher line luminance, run through the same test.
- **On-device cut-off check.** S-52 warns that dark colours drop below a panel's cut-off.
  `--t-raised #0A0704` against `#000` may crush on the Redmi and A7. That goes on the environment
  matrix as an instrument-M check, read by eye, because no unit test can see a panel's black level.

### Doctrine forbids

- **Switching on a timer, sunrise or sunset, or a light sensor** (OsmAnd, MapTiler, Google Navigation).
  P9: a screen that redecorates on a clock is worse than either fixed default, and inferring where an
  operator stands is the guessing invariant 3 forbids.
- **Mapbox's `night` light preset or any decorative lighting.** Glows and lit windows encode no
  quantity (rule 9). Extrusion lighting in 2.1 is allowed only as shading that separates faces, and it
  is dimmed through the same global-state.
- **Any hue in the basemap**: no green parks, blue water or coloured POIs. Every hue on these screens
  is a watch state. Water is distinguished by fill and edge, not blue.
- **A LUT or other post-hoc transform keyed to upstream colours.** It breaks silently when Protomaps
  changes a flavor. Derive from slots and test the output instead.
- **A transition on the signature switch.** The static switch is equally true, so the fade is
  decoration (the motion test).
- **Following the phone's theme.** `tokens.css` commits to one visual world, *"a terminal you could
  learn by muscle memory."* The signature is the operator's choice and persists in the accruing tier.

---

## 3. Findings most likely to change a design decision

1. **The repaint mechanism is decided by one property of each colour expression, not by the API
   chosen.** `global-state` and `setStyle({diff})` both re-parse every tile of a source when a
   *data-driven* colour changes. Protomaps `dark` has three, the same three that carry green.
   Flattening them to one neutral fixes the hue rule and makes Low signature a zero-reload switch, in
   one move. Today's code would otherwise reach for `setStyle` and pay a full re-parse on the Redmi.
2. **3:1 and "minimum viable luminance" stop conflicting once areas and lines are separated, as S-52
   does.** 3:1 on black forces relative luminance ≥ 0.10 on every required *line*. S-52 caps *area*
   colours at about 1.6% of day white. So S6's test needs two numbers per signature, a line floor and
   an area ceiling, not one contrast floor. It also needs a written list of which map classes are
   "required", because WCAG doesn't say for maps.
3. **"The UI never emits more light than the map" is a real, testable rule, and it already fails.**
   MapLibre's control icons render about `#b5b5b5` in both signatures. In Low signature, that is
   brighter than the amber ink. The fix lane can take it today (§1A), ahead of S6.
