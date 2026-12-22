# S2 and S3, perspective 10: accessibility

How every freshness state (S2) and every position quality (S3) reaches somebody who cannot rely on
colour, small text or sight. Written 2026-12-22 against `relay/integration` at `0e52c0bf`, read-only.
One spike was run: contrast computed from the actual token values (§A). There was no build, no
browser and no device run, so anything about TalkBack's behaviour is marked LIKELY.

**Scope:**
- the radar (`Radar.svelte`);
- the street map (`streets.ts`);
- the map screen's list and panel (`routes/terminal/map/+page.svelte`);
- the position readouts on Status (`routes/terminal/+page.svelte`);
- the location ask (`position-once.ts`, landing `+page.svelte`).

The grid (`GridMap.svelte`) draws no people today. If S2 states reach it, the table in §1 applies
unchanged. It already reads its tokens correctly (`GridMap.svelte:487-488`).

---

## Findings

### F1. The street map never reads the terminal's colours, in either signature (VERIFIED)

- **The bug.** `streets.ts:132-133` reads every token from `document.documentElement`.
- **Why nothing resolves.** Only `--t-ground` is declared on `:root` (`tokens.css:20-22`, `:173-175`).
  Every other `--t-*` token is declared on `.terminal` (`tokens.css:24-64`, `:177-205`). That is a div
  inside the layout (`routes/terminal/+layout.svelte:133`), and custom properties inherit downward.
- **The result.** Each colour falls back to a literal (`streets.ts:204-209`):
  - `#7fbf7f` for out;
  - `#e0a030` for overdue;
  - `#e04030` for Distress;
  - `#e8e8e8` for ink.
- **Low signature, which is every operator's default once they have a callsign (P9).** It draws a
  near-white self mark and labels at **17.1:1 on black**, and green blips. This breaks P5's *no white
  anywhere* on the screen meant for a dark street.
- **The alarm channel is not sealed on the streets.** Its red is `#e04030`, not `--t-alarm`.
- **This is the root cause of LF23's "Low signature doesn't recolour the streets".** S6 cannot fix the
  streets' palette until this read is fixed.
- **The fix.** Read from the map container, which is inside `.terminal`, and re-read on
  `data-signature` changes, as `GridMap.svelte:1507-1511` already does.

### F2. Every freshness state is opacity or colour; nothing is a shape or a word (VERIFIED)

**Radar** (`Radar.svelte:113-115`):
- aging is `opacity: 0.7` on the whole group;
- stale is a ground-coloured fill with a 1-unit `--t-muted` stroke at `opacity: 0.6`.

**Streets** (`streets.ts:241-252`):
- aging is `circle-opacity: 0.7` on the fill only;
- stale is a ground fill *and* a ground stroke, which is LF3: 1.00:1, invisible.

**Labels.** Neither view prints an age. On the streets the callsign stays at full ink while the dot
vanishes (`streets.ts:259-260`).

**On the radar, opacity also dims the text in the group** (§A3). In Low signature the callsign of an
aging blip is **3.84:1** and of a stale one **3.05:1**. Its team initials are **2.80:1** and
**2.31:1**. All of them fail WCAG 1.4.3 (4.5:1 for small text).

### F3. Overdue is hue alone, and in Low signature it is barely a hue (VERIFIED by measurement)

**Where.**
- Radar: `Radar.svelte:109`.
- Streets: `streets.ts:247`.
- List: `+page.svelte:491` changes only a border colour.

**Standard signature.** Out (`#5FBF8F`) and overdue (`#E9A544`) differ by a luminance ratio of
**1.06**: pure hue. Their OKLab ΔE falls from 17.9 to **8.5** under simulated protanopia and to
**11.2** under deuteranopia (§A4).

**Low signature.**
- Out and overdue are one hue at a luminance ratio of **1.40**.
- An *aging out* blip and a *fresh overdue* blip are **1.36** apart, with ΔE 7.6. **On the default
  screen, "overdue" and "heard a minute ago" look the same.**

**This is C8's "Overdue is shown by fill only", measured.** No token choice inside P5's amber ladder can
separate four states by brightness alone while each still clears 3:1 on black. Only a shape can.

### F4. The alarm ring is dimmed when the Distress is stale, and the mark loses its fill (VERIFIED)

**The cascade.** `.blip[data-fresh='stale']` (`Radar.svelte:114-115`) comes after the overdue and
Distress fills (`:109-110`) with equal specificity, so it wins:
- a stale Distress's mark turns hollow grey;
- the group's `opacity: 0.6` takes the alarm ring (`:91`, `:111`) to **2.55:1** (standard) and
  **2.33:1** (Low): below 3:1.

**Why it is reachable today.** A Distress from somebody on the board keeps their board fix's
`position_at` (`blips.ts:84`). A phone that sends a Distress and no new fix shows a stale Distress.

**It gets more common once S2 is fixed.** Fixing LF5's `at: null` (`blips.ts:101`) makes every
off-board Distress age. **Fixing S2 without this rule makes the sealed channel dimmer at exactly the
moment it matters.**

**On the streets** the ring is a separate layer and is not dimmed (`streets.ts:228-234`). But at
`#e04030` on a grey highway it is **2.19:1** (§A2), and it has no casing.

### F5. The precision ring (S3) is effectively invisible, and on the radar it is a tap target (VERIFIED)

**What it looks like.**

| View | Stroke | Fill | Where |
|---|---|---|---|
| Radar | 0.49 px, `--t-station` at 0.3 opacity: **1.73:1** standard, **1.59:1** Low | 1.09:1 | `Radar.svelte:112` |
| Streets | 1 px hairline, with no casing | 1.16:1 | `streets.ts:226` |

**Two more problems.**
- **It is always the "out" green, whatever the person's state.** A self or overdue blip's uncertainty
  is drawn in another state's colour.
- **The radar's circle sits inside the `role="button"` group** (`Radar.svelte:71-92`). SVG hit-testing
  ignores `fill-opacity` (SVG 2 §16, below). So **the whole precision disc is that person's tap
  target**, up to the radar's full radius (`:85` caps it at `R`). Overlapping 500 m discs steal taps
  from the blips under them.
- **TalkBack.** Each node's bounds are the disc's, and they overlap (LIKELY).

### F6. Coarse positions stack exactly (VERIFIED)

- **Why.** `coarsen()` snaps to grid points (`position.svelte.ts:71-88`), so two people sharing
  "about 500 m" in one cell share one coordinate.
- **On the radar and the streets.** Their marks coincide and only the topmost can be tapped.
- **The list is the only way to reach the others.** It is also why the radar's 11 px marks comply with
  2.5.8 at all: under the *Equivalent* exception (cited below), the list does the same job at 38 px.
  **The list is load-bearing for compliance.** The full-screen shell (S1) must keep it on the same
  page.

### F7. Screen-reader text omits state, age, freshness and precision (VERIFIED)

**The radar.** A blip's accessible name is the callsign and team (`Radar.svelte:81`). A fresh Distress
and a 30-minute-stale peer are announced identically.

**The list** (`+page.svelte:456-465`):
- the button's name is the callsign;
- distance and age sit beside it as text;
- **Distress and overdue are border colour only** (`:490-491`);
- **Assist has no visual or textual mark at all**, in the list or on either map. `data-state='assist'`
  has no rule, and the word exists only in the panel (`:104`, `:427`);
- the list is re-sorted by distance on every 5 s tick (`:97`, `:57`), so TalkBack's swipe order
  changes under the user. Distress is not first.

**The panel** says "a place on record" for an off-board Distress (`:437`, LF5) and "0s ago" for a self
with no fix (`blips.ts:134`, LC3). Those are false sentences, and a screen-reader user has no picture
to correct them against.

**The streets.** MapLibre gives the canvas `role="region"`, `aria-label="Map"` and `tabindex=0`
(`node_modules/maplibre-gl/src/ui/map.ts:4189-4191`). Nothing inside it is reachable.

**No live region.** The map page has none (grep: none under `routes/terminal/map/`), and neither does
the watch page for an arriving Distress. The only `role="alert"` is on the Distress screen itself.

### F8. A position that is unknown is shown as nothing (VERIFIED)

- **On the watch.** `watchBlips` drops an entry with no position (`blips.ts:75`). Somebody on the board
  who shares nothing is absent from the map and its list, rather than listed as "no position".
  **Invariant 7 says blank reads *unknown*.**
- **For the operator's own phone.** Denied or unavailable is shown only on Status
  (`routes/terminal/+page.svelte:829-835`), never on the map.
- **One fact, three words.**
  - Status says `about 500m` (`:820-822`).
  - The map says `within 500 m` (`map/+page.svelte:439`).
  - The radar's precision has no word at all.

### F9. Small marks and small text at 360 px (VERIFIED by measurement)

**Scale.** The radar is 324.8 px wide on a 360 px phone (`+layout.svelte:312` padding), which is
**1.62 px per SVG unit**.

| Element | Size at 360 px | Bar |
|---|---|---|
| Callsign labels | **7.15 px** | C8 asks ≥ 11 |
| Ring distances | **6.5 px** | |
| N | 8.1 px | |
| Range-ring stroke | 0.65 px (1.98:1 standard, 1.79:1 Low) | below 3:1 for an object the distances need |
| Operator mark | 11.0 px | |
| Self mark | 8.4 px | |
| Distress ring | 19.5 px | |

**The labels are in user units** (`Radar.svelte:102-103`, `:117`). They do not follow the phone's text
size, which the sweep already models at 150% (`ui-sweep.spec.ts`, `largeText`).

**Focus and selection draw the same stroke** (`Radar.svelte:116`), so a keyboard user cannot tell which
blip has focus from which is selected.

**Space on a blip scrolls the page:** `onkeydown` never calls `preventDefault` (`:83`, LF23).

### F10. Reduced motion is honoured by MapLibre; follow still jumps every 5 s (VERIFIED)

**MapLibre 6.16 sets `duration = 0` for any non-`essential` `easeTo`** under
`prefers-reduced-motion: reduce` (`node_modules/maplibre-gl/src/ui/camera.ts:874`). It also degrades
`flyTo` (`:1426`) and drops inertia (`handler_manager.ts:828`).

**What follow does with it.** `centre()` (`streets.ts:365`) becomes a jump. Follow calls it on every
change of the followed blip (`+page.svelte:225-227`) on the 5 s tick: LC9, a camera jump every five
seconds. That is fine for vestibular safety. **For anybody using screen magnification, the map leaves
under them every five seconds.**

**The rest:**
- The radar's arrow transition is covered by the global rule (`tokens.css:149-153`).
- **Nothing tests the map under reduced motion.** `motion.spec.ts` exists. P4's lesson stands: the
  emulation has to be asserted before anything else.

### F11. Haptics cannot carry anything here, and in the app they carry nothing at all (VERIFIED)

**What Chromium does.** Its Android vibration backend vibrates only if the app holds
`android.permission.VIBRATE` **and the ringer is not silent** (`VibrationManagerAndroid.java:43-47`,
`:73-74`, cited below).
- **Neither manifest declares `VIBRATE`.**
  - `relay/integration`: `apps/android/android/app/src/main/AndroidManifest.xml:67-69`.
  - `relay/android-field-native` at `827a58f6`: lines 106-128.
  - So every `pulse()` in the Android shell is a silent no-op.
- **In Chrome, a phone on silent gets nothing either.** On a patrol at night that is the likely
  setting.
- **`haptic.ts:48` also suppresses pulses under reduced motion.** On Android that includes anybody who
  turned animations off to save battery.

**Doctrine already forbids haptics on arrival** (P7; `haptic.ts:10-18`). So no S2 transition may
vibrate. For S3, the only legitimate pulse is the `tap` on the press that asks for location.

**Conclusion:** no S2 or S3 state may depend on haptics. Adding `VIBRATE` to the shell is the Android
seat's to do (4), so the confirmations that exist actually happen.

### F12. The test suite cannot see any of this (VERIFIED)

- **axe-core 4.13 has no rule for WCAG 1.4.11.** No `wcag1411` tag appears in `axe.js`.
- **Its `target-size` rule is `enabled: false` by default** (`axe.min.js`, rule `target-size`). The
  sweep runs a default `AxeBuilder` (`ui-sweep.spec.ts:112-114`), so 2.5.8 is never checked.
- **axe never reads the SVG `fill` property.** No occurrence in `axe.js`, so it cannot measure the
  radar's labels as painted.
- **The streets are a canvas** that no DOM rule sees.

The sweep passing on `/terminal/map/`, with a stale peer and a Distress on the board, is therefore no
evidence about F2 to F5.

---

## 1. The best approach: one state table, four encodings, and the list as the map's accessible twin

S2 and S3 should end in **one table**. The radar, the streets, the list, the panel and every
accessible name read from it, so a state cannot be drawn one way and spoken another. This seat adds
three rules to that table:
- **each state has a shape and a word, never only a tone;**
- **every mark is cased**;
- **the list is a complete text twin of the map.**

### 1a. Channels, kept orthogonal

| Channel | Carries | Never carries |
|---|---|---|
| Fill and outline of the mark | **freshness** (S2): filled means heard recently; hollow means not | state, alarm |
| A badge at the mark's upper right | **the person's state**: overdue and Assist as the panel's hollow triangle (`panel.ts:165-171`, `warn`) | freshness |
| The alarm ring | **Distress only**, sealed (rule 7) | anything else, ever |
| A dashed ring at radius | **precision** (S3) | state colour; it is neutral |
| Printed text | callsign, then age from 60 s, then the clock time once last-known | anything about anybody else (invariant 1) |
| Casing | a `--t-ground` stroke, ≥ 1.5 px, under every mark and ring, so a mark's adjacent colour is always ground, whatever the basemap | |

### 1b. The table this seat proposes for S2 and S3 (encodings only; the thresholds are S2's)

| State | Mark | Map text | List and accessible name | Panel tone and glyph | Motion |
|---|---|---|---|---|---|
| fresh | filled, state colour, cased | callsign | "Raven, Lower Manhattan team. Heard 20 seconds ago" | neutral | none |
| aging | filled at **full** opacity, cased | callsign · `3 min` | "… heard 3 minutes ago" | neutral | none |
| stale | **hollow** ring, `--t-muted`, ≥ 2 px, cased | callsign · `7 min` | "… heard 7 minutes ago, not since" | **cold** (hollow disc), not warn | none |
| last-known | **hollow dashed** ring, `--t-faint`, cased | callsign · `21:04` | "… last heard at 21:04" | cold | none |
| position unknown | no mark | — | "… position unknown" (still listed) | cold, `unknown` | — |
| self: no fix / refused / not sharing | last fix as stale, or none | `You` | "You. No fix" / "You. Refused" / "You. Not sharing" | warn / warn / **neutral** (Alone is not degraded) | none |
| overdue | + hollow triangle badge, `--t-oncall` | — | "… past their time" | warn, hollow triangle | **none, ever** (rule 7) |
| Assist | + hollow triangle badge | — | "… Assist" | warn | none |
| Distress | + alarm ring, 2.5 px, cased, **never dimmed by freshness** | — | **"Distress"**, first in the name and **first in the list** | alarm, filled triangle | the sealed motion only |
| precision > 0 | dashed ring at radius, `--t-faint`, 1.5 px, cased; a fill of no more than 6% is decorative | — | "… within 500 m" | sub-line | none |

**Every row in the proposed colours passes 3:1 against its casing in both signatures** (§A5). With
the casing, the check becomes **independent of the basemap**: mark token against `--t-ground`.

Without a casing, no palette survives the street map:
- against Protomaps' grey highway, `--t-alarm` is 2.49:1 (standard) and 2.20:1 (Low);
- against the grid's own map neutrals, which S6 might adopt, Low `--t-oncall` is 1.89:1 and
  `--t-alarm` 1.61:1 (§A6).

### 1c. The concrete changes

1. **Fix F1 first.** It is one line, and S6 depends on it: tokens read from the map's container,
   re-read on a signature change.
2. **Drop opacity as an encoding** on both maps. Aging stays at full strength and gains printed age.
   Stale and last-known are outlines at full opacity. **A Distress's ring and fill are exempt from
   every freshness rule** (F4).
3. **Size the radar in CSS pixels, not user units:**
   - labels at `font-size: calc(0.75rem / k)`, with `k` from the radar's rendered width
     (ResizeObserver), so they are 12 px at any width and follow the phone's text size;
   - rings and outlines with `vector-effect: non-scaling-stroke` at ≥ 1.5 px;
   - focus as a separate dashed `--t-ink` ring outside the casing, distinct from selection.
4. **Take the precision circle out of the hit target.** Give it `pointer-events: none`, or draw it in
   its own group under the buttons.
5. **One accessible-name builder**, `describeBlip(blip, now, from)`:
   - **Its input is a `Blip` and nothing else**, so invariant 1 is structural.
   - It returns the words in the order of the table: callsign, team, state, age, precision, then
     distance and compass point from self.
   - **Bearings come from `bearing()`, never from screen position.** The words stay right even while
     the drawing is mirrored (LF2).
   - Age is spoken at **minute resolution after the first minute**, so a focused node's name changes
     at most once a minute rather than on every 5 s tick.
   - The radar's `aria-label`, the list's button and the panel all use it. **2.5.3 Label in Name:**
     it starts with the visible callsign, verbatim (invariant 6, `Readout.svelte:14-28`).
6. **The list becomes the twin:**
   - every blip, plus everybody on the board with no position;
   - **a stable order:** Distress, then Assist, then everybody else by callsign, as panel rule 4's
     *nothing reorders* asks;
   - each row carries the table's words as text, not as border colour;
   - a heading before it, so it can be reached by heading navigation;
   - the canvas labelled "Street map. Everybody on it is listed below, Distress first." **No counts**
     (panel.md *Refused*).
7. **One polite `role="status"` on the map, for the person's own acts only:**
   - the outcome of their own location press, "Sharing, about 500 m", "Refused" or "No fix", spoken
     next to the control they pressed (WCAG 4.1.3);
   - their own fix lost and regained.

   Peers going aging, stale or last-known are **never announced** (doctrine notes, below). A
   Distress's arrival on the watch is announced by the watch's own alert, which does not exist yet
   (F7), and not by the map.
8. **Follow with a dead zone.** Re-centre only when the followed blip leaves the middle half of the
   view (LC9). Under reduced motion it is then a rare jump rather than one every five seconds.
9. **One word for precision everywhere: `within`.** Status's `about 500m` becomes `within 500 m`.
10. **The location ask (S3) is said before the press:** "Share where I am · this phone will ask".
    - It is gated on `navigator.permissions.query` before any automatic call (LC6). For a
      screen-reader user, a system dialog at launch with no context is a focus jump into the
      unexplained.
    - Its result is reported in the status region of 1c.7.

### Two alternatives rejected

**A. Make the canvas itself accessible:** a focusable DOM proxy over every MapLibre feature, moved
on every render.
- It is the G9 defect class built on purpose: a drawn list and a tappable list that diverge.
- It costs per-frame DOM work during pans on the Redmi.
- Explore-by-touch over proxies that move is unstable (LIKELY).
- The list twin gives the same function with no per-frame cost. It also satisfies 2.5.8's
  *Equivalent* exception and 1.4.11's "available in another form". MapLibre's own position is the
  same: the canvas is one region, and keys pan it (`map.ts:4189-4191`).

**B. Tone-only repair:** brighter `--t-muted`, thicker strokes, higher opacity, and no shapes or words.
- §A4 rules it out. In Low signature out and overdue are 1.40:1 apart in one hue, and aging against
  overdue 1.36:1.
- Separating fresh, aging, stale, last-known, overdue and Distress by brightness alone would need a
  ladder spanning far more than P5's *minimum viable luminance* allows, each step ≥ 3:1 from black
  and from its neighbours.
- **Shape before tone** is already panel doctrine (`Readout.svelte:30-45`, `panel.ts:121-176`).

A third, **announcing freshness changes or vibrating on them**, is not an alternative: doctrine
declines it (below).

---

## 2. Risks

**R: robustness**

- **R1.** F1's fix has to re-read on `data-signature` and on `prefers-contrast` changes. Otherwise the
  first toggle leaves the streets in the old palette (VERIFIED pattern: `GridMap.svelte:1507-1511`
  needed exactly this).
- **R2.** A `k`-scaled label needs the radar's rendered width. On first paint before layout, `k` is
  wrong for one frame. Size it from `getBoundingClientRect()` in the same task (LIKELY).
- **R3.** If an accessible name changes every 5 s, TalkBack may re-read the focused node on each
  change (LIKELY; Chrome fires a name-changed event on the focused node). Minute-resolution age (1c.5)
  bounds it to once a minute.
- **R4.** Casing doubles the drawn strokes on the streets: one more circle layer under `blip` and
  under `alarm`. It is cheap on MapLibre, but it needs measuring on the floor device (§4).

**E: error handling and reporting**

- **E1.** The twin must never depend on the engine. It works today while the streets are blank
  (LC7, LF9), because the list renders from `blips` (`+page.svelte:456`). A test should hold that.
- **E2.** The text is only as true as S2's dating. "Heard 0 seconds ago" for a replayed presence
  (LF11), or for a slow sender's clock (LF12), is spoken as confidently as it is drawn. **The
  accessible layer cannot correct a wrong age; S2's dating fixes are a prerequisite, not a
  parallel.**
- **E3.** "A place on record" for a Distress (LF5) and "0s ago" for a lost fix (LC3) are false
  sentences. **For a screen-reader user a false sentence is worse than a low-contrast mark**, because
  no picture sits beside it.

**X: edge cases**

- **X1.** Coincident coarse positions (F6): several people at one point. The radar offsets nothing.
  The list's stable order is the only way through, so the map label at that point could read "Raven
  + 2" (cartography's call). Its accessible name names them all.
- **X2.** A precision ring larger than the radar: today it is capped to fill the whole radar (F5). In
  the proposal it is drawn as a ring at the outer edge, labelled "within 2 km", and is not a target.
- **X3.** Right-to-left and emoji callsigns, both in the sweep's seed (`ui-sweep.spec.ts:44-45`).
  - The accessible name puts the callsign in its own bidi run. Use `<bdi>` in the list.
  - In the SVG, use a `unicode-bidi: isolate` span.
- **X4.** A stale Distress (F4) and an overdue-and-stale peer. The proposal draws the state badge and
  the alarm ring independently of the freshness outline, so neither state is lost. Today, stale
  erases overdue entirely (`Radar.svelte:109` against `:114`).
- **X5.** `prefers-contrast: more` makes `signature.ts:75` choose document mode. Under it the map
  should also thicken casings to 2 px.
- **X6.** Forced colours on a Windows laptop holding the watch: SVG `fill` is not forced, but
  backgrounds are (LIKELY). The radar may draw on a system background. Set
  `forced-color-adjust: none` on the radar only, and check it once.
- **X7.** Somebody with no self position and sharing off is the Alone default. The list's self row
  must read **neutral** "Not sharing", never a warning (CLAUDE.md: *the default is Alone, and it is
  not a degraded state*).

---

## 3. Cost

| Line | Estimate | Basis |
|---|---|---|
| Code bytes | ≈ 2–3 KB gz, all on the `/terminal/map/` route and the streets chunk; **0 on the root's 60 kB** | the name builder (≈ 0.5 KB), the radar's CSS and SVG (< 1 KB), three MapLibre layers as JSON style (≈ 1 KB), the status region (trivial). LIKELY until `npm run verify` reads it |
| Data bytes | 0 | nothing fetched |
| Floor device time | one more circle layer on the streets; radar label resizing on resize only | MapLibre circles are batched; the radar is a handful of SVG nodes (C8). Measure, don't assume (§4) |
| Battery | 0, and slightly less once follow stops re-centring every 5 s | LC9 |
| Hosting | 0 | |
| Android shell | one `uses-permission` line for `VIBRATE`, the Android seat's call | F11 |

---

## 4. The measurement that will prove it

All of it runs against the built artifact, which is the project's rule.

**1. A new e2e spec, `map-states-a11y.spec.ts`, at 360×640.** It runs in both signatures and both
views. It seeds one blip in each row of §1b:
- fresh, aging, stale and last-known;
- position unknown;
- self with no fix and self refused;
- overdue, and overdue and stale;
- Assist;
- Distress, and a stale Distress;
- a 500 m coarse pair at one point.

It asserts:
- **Radar.** For each mark, read the computed `fill`, `stroke` and ancestor `opacity`, composite
  them, and assert ≥ 3:1 against the radar's background. Every label's
  `font-size × getScreenCTM().a` must be ≥ 12 px. Every stroke's rendered width must be ≥ 1.5 px.
- **Streets.** Sample screenshot pixels at each blip's projected point, as `map-legible.spec.ts`
  already does with `inkNear`. Assert that the mark's ring pixel against its casing pixel is
  ≥ 3:1. **In Low signature, assert a fresh blip samples near `--t-station` `#D9932E`. This fails
  today (F1).**
- **Names.** `getByRole('button', { name: /^Raven.*Distress/ })`, and so on for every row: state,
  age and precision words present, and the callsign first.
- **The list.** Distress first. The order is identical before and after `page.clock` advances
  60 s. Position unknown is listed. It still renders with the streets' style request failed.
- **Motion.** `emulateMedia({ reducedMotion: 'reduce' })`, **asserting `matchMedia` is true
  first** (P4's lesson). Then Follow: the camera is not moving one frame after a re-centre, and
  there is no re-centre while the followed blip stays inside the dead zone.
- **Axe** with `target-size` enabled (`withRules`), or `withTags(['wcag22aa'])`. It passes because of
  the list's Equivalent, and fails if somebody removes the list.

**2. A unit test, `map-contrast.test.ts`.** It parses `tokens.css` and asserts that every map-state
token clears 3:1 against `--t-ground` in both signatures, and the casing token likewise. §A's
script is its seed. S6 owns the general version; this seat needs these rows in it.

**3. On the Redmi (device job).**
- With TalkBack on, run `adb shell uiautomator dump` on `/terminal/map/` with a seeded board.
- Assert every blip node's `content-desc` carries the §1b words, and that every list row's bounds are
  ≥ 24 dp.
- Run `dumpsys vibrator_manager` after a press: no vibration today (F11), one once `VIBRATE` lands.
- This is the real-screen-reader check the audit listed as *not covered*.

**4. Frame time** on the streets with casing layers: p95 must stay ≤ 33 ms at 6× CPU (the program's
target, M6).

---

## 5. Doctrine notes

- **Stale is `cold`, never `warn`. This is an owner question, because the panel says `warn` today
  (`+page.svelte:438`).**
  - A stale position is an absence of news, not a statement about the person.
  - Styling silence as a warning edges toward **inferring something from silence**, which invariant 3
    forbids for duress, and toward the overdue nudges the anti-patterns table refuses.
  - The panel's own vocabulary already has the right glyph: a hollow disc, *absent or unresolved*
    (`panel.ts:161-169`).
- **Nothing about a peer's freshness is announced, vibrated or animated.** The reasons:
  - `haptic.ts:10-18` (never on arrival);
  - the *notifications that demand attention* anti-pattern;
  - alarm fatigue (*escalate on a missed check-in*).

  The list carries freshness to be **read when wanted**, and that is the screen-reader equivalent of
  glancing at the map.
- **The overdue badge adds no state. It makes an existing one perceivable** to somebody who cannot
  separate amber from green. It never moves and never sounds (rule 7: overdue rises; it never alarms).
  - Because *nothing marks an operator late or absent* is written against exactly this kind of mark,
    **the owner should confirm** that a shape which repeats the board's existing state for equal
    access is on the right side of that line.
- **A Distress's age climbs and never depletes** (P4, `Elapsed`). Any "ring that empties as the fix
  ages" (the audit's C5 proposal) must not be drawn on a Distress blip. A Distress that appears to
  resolve itself is the silent failure invariant 2 forbids.
- **The alarm channel stays sealed on both maps.** One colour, `--t-alarm`, read from the token, which
  needs F1's fix. It is never dimmed by freshness (F4) and never borrowed for anything else.
- **Invariant 1.** The name builder takes a `Blip` and nothing else, so no accessible text can name or
  locate anybody being served.
- **Invariant 6.** Callsigns are spoken and drawn verbatim.
- **Invariant 7.** *Blank reads unknown:* "position unknown", and never silence. The Alone default
  reads neutral.
- **P5.** Low signature must reach the streets (F1). It is the default for every operator.
- **P7.** In S3, a `tap` pulse belongs only on the press that asks for location. The first fix
  arriving is an arrival and gets none.

---

## 6. Confidence

| Claim | Confidence |
|---|---|
| Contrast numbers (§A) | **High.** Computed from token literals at the cited lines with the WCAG formula. Compositing is in sRGB space as browsers do it. The figures do not include subpixel antialiasing of the 0.5–1.3 px strokes, which only lowers them further |
| F1 (token read) | **High.** The cascade is unambiguous from the cited declarations. A browser would confirm it in one assertion (§4.1) |
| F2–F9 code findings | **High.** Read at file:line |
| TalkBack behaviour (overlapping bounds, name-change chatter, double-tap on the canvas) | **Medium**, LIKELY. Nothing was run on a device; §4.3 is the check |
| Cost | **Medium.** Estimates until the budget script reads them |
| §1b as the right table | **Medium-high** for the channels and the list twin. The exact glyphs (badge placement, dashed against dotted) are for cartography (2) and S6 to settle with the persona instrument |

**Not covered:**
- a real screen reader, any device, iOS VoiceOver, an axe run;
- the colour-vision results are simulations (Machado 2009), not people.

---

## Appendix A. The spike

**Script:** `/private/tmp/claude-501/s/156788833184/scratchpad/audit-10/contrast.mjs`, with its output
beside it in `contrast-out.md`. The scratchpad does not survive a reboot, so the method is recorded
here.

**Method:**
- WCAG 2.2 relative luminance, with the 0.04045 threshold.
- Contrast is `(L1+0.05)/(L2+0.05)`.
- Paints are composited in gamma-encoded sRGB, `a·fg + (1−a)·bg`: the paint's own alpha first, then
  the group's `opacity`.
- Colour-vision deficiency uses the Machado, Oliveira and Fernandes 2009 matrices at severity 1.0, in
  linear RGB.
- ΔE is Euclidean OKLab distance.

**Inputs:**

| Input | Values | Source |
|---|---|---|
| Standard tokens | ground `#0B0E12`, sunk `#05070A`, ink `#F2F5F8`, muted `#9BA5B2`, faint `#78828F`, line-strong `#38424F`, station `#5FBF8F`, oncall `#E9A544`, alarm `#D6604C` | `tokens.css:21-64` |
| Low-signature tokens | ground and sunk `#000000`, ink `#C98A2E`, muted `#A0701F`, faint `#967134`, line-strong `#4A340C`, station `#D9932E`, oncall `#B37C27`, alarm `#DF4232` | `tokens.css:174-205` |
| Streets fallbacks | as F1 | `streets.ts:204-209` |
| Basemap colours | Protomaps basemaps 5.7.2 `namedFlavor('dark')`: water `#31353f`, buildings `#111111`, highway `#474747`, major `#3d3d3d`, minor `#333333`, park `#192a24` | read with `node -e` from `node_modules/@protomaps/basemaps` |

### A1. Radar, against `--t-sunk` (the radar's background, `Radar.svelte:98`)

| State | Standard: best part | Low: best part | 1.4.11 |
|---|---|---|---|
| out, fresh | 8.97 | 8.16 | pass |
| out, aging (group .7) | 4.76 | 4.29 | pass |
| out, stale (muted stroke, group .6) | 3.47 | **2.31** | **Low fails** |
| overdue, fresh | 9.54 | 5.83 | pass. *Hue is the only difference from out: §A4* |
| overdue, stale | 3.47 | **2.31** | **Low fails**, and overdue is erased |
| Distress ring, fresh | 5.41 | 4.96 | pass |
| **Distress ring, stale** | **2.55** | **2.33** | **fails both** |
| Distress mark, stale | 3.47 | **2.31** | **Low fails**, and the fill is lost |
| self | 18.43 | 7.16 | pass |
| place (hollow square) | 18.43 | 7.16 | pass |
| **precision ring stroke** (0.49 px, station at .3) | **1.73** | **1.59** | **fails** |
| precision ring fill | 1.09 | 1.08 | fails, so it must be decorative |
| range ring (0.65 px) | **1.98** | **1.79** | **fails** |
| trail | 4.18 | **2.14** | **Low fails** |

### A2. Streets, against ground, then against the worst basemap feature (the highway)

| State | Standard: ground / highway | Low: ground / highway |
|---|---|---|
| out, fresh | 8.90 / 4.27 | 9.66 / 4.27 |
| out, aging (fill .7) | 4.83 / **2.91** | 4.96 / **2.91** |
| **stale (LF3)** | **1.00** / 1.02 | **1.00** / 1.11 |
| overdue, aging | 4.64 / **2.80** | 4.77 / **2.80** |
| Distress mark | 4.55 / **2.19** | 4.95 / **2.26** |
| **Distress ring (no casing)** | 4.55 / **2.19** | 4.95 / **2.19** |
| precision fill | **1.16** / **1.17** | **1.12** / **1.17** |
| trail | 3.90 / **2.89** | 3.79 / **2.89** |

**Self on the streets in Low is `#e8e8e8` at 17.14:1 on black.** It passes contrast and breaks P5
(F1).

### A3. Radar text at 360 px (1.4.3: 4.5:1)

| Text | Size | Standard: fresh / aging / stale | Low: fresh / aging / stale |
|---|---|---|---|
| callsign (ink) | 7.15 px | 18.43 / 9.01 / 6.77 | 7.16 / **3.84** / **3.05** |
| team initials (muted) | 7.15 px | 8.09 / **4.37** / **3.47** | 4.83 / **2.80** / **2.31** |
| ring distance (faint, not dimmed) | 6.50 px | 5.17 | 4.71 |

### A4. Telling states apart without hue (radar marks)

| Signature | Pair | Luminance ratio | ΔE×100: normal / protan / deutan / tritan |
|---|---|---|---|
| standard | out ↔ overdue | **1.06** | 17.9 / **8.5** / 11.2 / 23.9 |
| standard | out fresh ↔ out aging | 1.89 | 16.4 / 16.9 / 16.1 / 16.3 |
| low | out ↔ overdue | **1.40** | 9.1 / 8.3 / 9.3 / 9.3 |
| low | **out aging ↔ overdue fresh** | **1.36** | **7.6** / 7.4 / 7.7 / 7.6 |
| low | overdue ↔ Distress mark | 1.17 | 14.0 / 9.7 / **1.6** / 13.9 |

**Under deuteranopia in Low, an overdue mark and a Distress mark are the same colour.** Only the
Distress ring separates them, which is why the ring must never be dimmed (F4).

### A5. Proposed encodings against their casing (`--t-ground`)

| Element | Standard | Low |
|---|---|---|
| stale ring, `--t-muted` | 7.75 | 4.83 |
| last-known ring, `--t-faint` | 4.96 | 4.71 |
| precision ring, `--t-faint` | 4.96 | 4.71 |
| overdue, `--t-oncall` | 9.15 | 5.83 |
| Distress ring, `--t-alarm` | 5.19 | 4.96 |
| out, `--t-station` | 8.60 | 8.16 |

**Everything passes in both signatures.** The same rings drawn *without* a casing, on the highway:
- standard last-known is 2.38;
- Low stale is 2.14;
- Low `--t-alarm` is 2.20.

### A6. If S6 paints the streets with the grid's map neutrals (`GridMap.svelte:1858-1870`), and there is no casing

| Signature | Worst against land / line / strong |
|---|---|
| standard | out 2.60, overdue 2.76, Distress **1.57**, stale ring 2.34, last-known 1.50 |
| low | out 2.64, overdue **1.89**, Distress **1.61**, self 2.32, stale ring 1.57, last-known 1.53 |

**The casing is what makes the marks' contrast independent of whatever S6 paints underneath.**

---

## Sources (read 2026-12-22)

- W3C, *Understanding SC 1.4.11 Non-text Contrast* (WCAG 2.2),
  https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html. It says the graphical objects
  meant are those "required for a user to understand what the graphic is conveying". The 3:1
  requirement does not apply where "the information is available in another form", and "text within
  a graphic must meet 1.4.3".
- W3C, *Understanding SC 2.5.8 Target Size (Minimum)*,
  https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html. Exceptions include
  *Equivalent* ("the function can be achieved through a different control on the same page that
  meets this criterion") and *Essential*. On maps: "the position of pins is analogous to the position
  of places shown on the map … the Essential exception applies."
- W3C, *SVG 2*, §16 Interactivity, https://www.w3.org/TR/SVG2/interact.html. Under `visiblePainted`
  the interior is a target when `fill` is not `none`, and "the values of properties opacity,
  fill-opacity, stroke-opacity, fill and stroke do not affect event processing."
- Chromium, `services/device/vibration/android/java/src/org/chromium/device/vibration/VibrationManagerAndroid.java`,
  `main` at `d66ea4aaa5`, via the GitHub mirror. The `VIBRATE` check is at :43-47, and the
  `RINGER_MODE_SILENT` and permission gate in `vibrate()` at :73-74.
- MapLibre GL JS 6.16.0, read in `node_modules/maplibre-gl/src`:
  - `ui/camera.ts:874` and `:1426`;
  - `ui/handler_manager.ts:828`;
  - `ui/map.ts:4189-4191`.
- axe-core 4.13.0, read in `node_modules/axe-core`: the `target-size` rule has `enabled: false`;
  there is no `wcag1411` tag; there is no reference to SVG `fill`.
- Machado, Oliveira and Fernandes, *A Physiologically-based Model for Simulation of Color Vision
  Deficiency*, IEEE TVCG 15(6), 2009: the severity 1.0 matrices used in §A4.
