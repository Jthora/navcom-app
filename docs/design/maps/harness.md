# The harness: instruments M and W

How the map program measures (plan [§2](../map-program-2026-12-22.md), Phase 0 in §6R).

- **M** is deterministic and has no persona. It scores a screen against a scenario's ground truth.
- **W** is a driver that a persona agent calls, one screen at a time.
- **X**, the adversary and absent-party probes, uses W's driver with its own cards.

All three run against the built app, never against the logic. Code is in `web/program/`. None of it
is part of the browser suite or the deploy gate.

| File | What it is |
|---|---|
| `playwright.program.config.ts` | M's own config: one worker, one browser, serial, not under `e2e/` |
| `m.spec.ts`, `measure.ts`, `png.ts` | instrument M and its measurements |
| `drive.mjs` | instrument W's driver, a CLI |
| `scenarios.ts`, `geo.ts` | seeded states and their ground truth, computed without the app's code |
| `profile.ts` | cards, device profiles, CPU and network shaping |
| `variants.ts` | A, AA, B and known-bad, applied by injection |
| `cards.json` | the panel (`personas.md` is the readable form); `cards.stub.json` stands in if it is missing |
| `tsconfig.json` | `npx tsc -p program/tsconfig.json` type-checks the instruments (not part of `npm run check`) |

---

## Before any run: one server, one browser

This machine has 8 GB and is shared. **Run one browser at a time and stop the server when done.**
Never touch the attached Android devices from here; the device job does that.

```sh
# from the repo root, once web/build exists (never vite build here while another process builds)
node web/scripts/serve-build.mjs --port 4791      # leave running; kill it when done
```

M reuses that server if it is this checkout's, and starts one itself otherwise. W only checks that
something answers `/version.json`.

---

## Instrument M

```sh
cd web
PROGRAM_SCENARIOS=watch-distress PROGRAM_CARDS=convert PROGRAM_VARIANTS=A \
PROGRAM_RESULTS=~/relay-work/runs/program \
  npx playwright test -c program/playwright.program.config.ts
```

There is one test per scenario × card × variant. With no filters that is every drivable card on
every scenario (48 today), so always filter.

| Variable | Default | Meaning |
|---|---|---|
| `PROGRAM_SCENARIOS` | all | comma-separated scenario ids |
| `PROGRAM_CARDS` | every card with a device | comma-separated card ids |
| `PROGRAM_VARIANTS` | `A` | `A`, `AA`, `B`, `known-bad` |
| `PROGRAM_RESULTS` | `~/relay-work/runs/program` | where results go: outside the repo, because they hold screenshots |
| `PROGRAM_REPEAT` | 1 | runs per combination. **Judge a timing on the median of 3** |
| `PROGRAM_SHAPER` | `link` | how a throttled network is made (below) |
| `PROGRAM_SIGNATURE` | the app's default | `low` or `document`, set as if the operator had chosen it |
| `PROGRAM_FLAP_S` | 20 | the period of the `flapping` network |
| `PROGRAM_PORT` | 4791 | the server's port |

### What one run does

1. A fresh context at the card's viewport, pixel ratio, touch and user agent.
2. Probes are installed before the app runs:
   - each marker's first appearance, timed;
   - every request for the phone's position, counted;
   - long tasks.
3. The variant is injected and the scenario is prepared. For the `offline` network, the screen is
   first opened online so that the service worker keeps it.
4. The card's CPU and network are applied. **Only then is the screen opened and timed.**
5. The view the screen opens on is examined. On the live map, Radar is then pressed and the radar is
   examined too.

### What it writes

Each run writes `<RESULTS>/m/<scenario>/<card>/<variant>/<stamp>/`:
- `result.json`;
- `open.png`, the screen as it was drawn;
- one PNG per view examined, the exact pixels the colour checks read;
- `requests.json`.

Each run also adds a line to `<RESULTS>/m/index.jsonl`.

### The checks

**A failing check is a finding, and the test still passes.** The test fails only when the harness
could not measure: nothing was drawn, or something crashed. Then a red run always means the harness
broke, and never "the app has M7".

| Check | Where | Pass | How it is read |
|---|---|---|---|
| `distress-in-viewport-at-open` | the view it opens on | the alarm colour is in the visible part of the map | pixels, black box (below) |
| `distress-in-viewport` | radar, after the press | the same | pixels, plus the SVG's own boxes |
| `alarm-drawn-in-token` | canvases | the alarm mark uses `--t-alarm` | appears only when a near colour was drawn in its place |
| `marks-in-palette` | streets | every saturated mark is a terminal token, at an opacity the map uses | a colour census of the canvas |
| `contrast` | radar | non-text at least 3:1 and text at least 4.5:1 against the radar's ground | the SVG's computed fills, at each blip's opacity |
| `contrast` | canvases | each blip token at least 3:1 against the ground the canvas shows | tokens against the sampled ground |
| `tap-targets-44` | every view | no non-inline target under 44 × 44 CSS px | every operable element; canvas marks are not elements |
| `who-is-drawn` | radar | exactly the people who share, and nobody else | SVG blips against the truth |
| `radar-geometry` | radar | bearing within 2° and distance within 5% for every pair | blip positions, scaled by the rings' own labels |
| `pan-p95` | streets, grid | p95 at most 33 ms (streets, M6) or 17 ms (grid, M5) | rAF intervals during a scripted drag; judged at 6× only |
| `time-to-drawn` | the screen | at most 4,000 ms | the drawn marker's first appearance from navigation start; judged at the design point only (0.8 Mbps, 6×) |
| `no-third-party-requests` | the run | no host but the app's | every request, grouped by host |
| `position-not-asked-unasked` | signed out | no position request | the geolocation probe (audit LC6) |

**The Distress check, in detail.**
- **The token.** `--t-alarm` is read where the map is, not where it is declared.
- **The clip.** Only the part of the map inside the viewport is shot. Whatever paints over the map
  but is not the map is masked in magenta: the Distress strip at the foot and the watch's notice
  line. A blip under them counts, correctly, as not seen.
- **Counting.** A pixel counts if it is within 12 on every channel of the token. The token drawn at
  0.7 or 0.6 over the sampled ground also counts, because the map fades an aging position, and a
  faded Distress is still the alarm. The check notes when it was seen only faded.
- **Near misses.** If a colour within 60 of the token was drawn instead, `nearest_other` names it.

**The pan, in detail.**
- It waits until the network has been quiet for 1.5 s, because a pan while tiles arrive is a load,
  not a pan.
- It drags 240 px and back, with 60 mouse moves about 16 ms apart.
- `idle_p50_ms` is the frame interval at rest. Headless Chromium on this Mac paces at 13.3 ms, not a
  phone's 16.7, so compare runs with each other, not with a phone. Absolute frame times come from the
  Redmi device job.

### Network: two shapers, two bounds

The first M run (2026-12-22) found that Chromium's page-level emulation (`cdp`) does not reach the
service worker. On a first visit:
- the page was held to 100 kB/s;
- beside it, the worker precached about 5 MB at about 20 MB/s;
- the worker then answered the page's request for MapLibre's worker script from that precache.

So a cold load measured that way is optimistic. Hence:
- **`link`** (the default) models one shared downlink in the harness, at the card's rate, through
  `context.route`. It covers the page's and the worker's requests alike. Each response waits the
  latency, then shares the rate equally with everything in flight. It does not model HTTP/2
  priorities, the browser's connection limits or loss, so it is an **upper bound**.
- **`cdp`** is Chromium's own emulation, as the audit's M4 and `distress-before-hydration.spec.ts`
  measured. It is a **lower bound**, and it is kept for comparison with M4.

Every result's `requests.throttle_reach` reports the fastest large download by each party against
the card's downlink. A run whose shaping leaked says so itself. **Judge the 4 s target on both
shapers.**

| Network | Down / up | Latency | Notes |
|---|---|---|---|
| `wifi` | not shaped | not shaped | |
| `0.8mbps` | 100 / 50 kB/s | 150 ms | the budget's design point |
| `128kbps` | 16 / 8 kB/s | 400 ms | an EDGE-class cell |
| `offline` | none | none | a returning visit: opened once online first |
| `flapping` | not shaped | not shaped | `setOffline` toggles every `PROGRAM_FLAP_S` seconds, starting online |

---

## Instrument W: the driver

```sh
node web/program/drive.mjs --card <id> --scenario <id> --variant <A|AA|B|known-bad|@token> \
  --actions <file.json> --out <dir> [--pixel-only] [--signature low|document] [--shaper link|cdp] \
  [--judge <dir>] [--base <url>]
```

**One call is one screen.** The browser closes after every call, and there is no session to drift.
Each call:
1. launches one Chromium at the card's profile;
2. injects the variant and prepares the scenario;
3. applies the card's CPU and network;
4. opens the screen;
5. replays the whole action list from its start.

To take another step, a persona appends an action and calls again.

### What the persona gets, in `--out`

| File | What it holds |
|---|---|
| `screen.png` | the viewport, at the card's pixel ratio |
| `snapshot.yaml` | the page's accessibility tree, without link targets. Not written with `--pixel-only` |
| `step.json` | the viewport, the scroll and what each action did, in a person's words |

Example `step.json` entries: "tapped button "Radar"", "nothing on screen matches …", "… is below the
screen; scroll to it first". **A tap reaches only what is on screen.** A target below the fold is
refused, as a finger would be.

### What the persona never gets

The ground truth and the variant's name go to the judge's file instead:
`--judge`, else `PROGRAM_JUDGE`, else `~/relay-work/runs/program/judge`, as
`<scenario>/<card>/<run>.json`. The driver refuses to run when the judge's directory and `--out`
contain one another.

The judge's file holds:
- the truth;
- the resolved variant and whether the build confirmed it;
- the actions and their results;
- the time to drawn;
- page errors.

### Actions

The action file holds a JSON array. Locators find things the way a person does: by words, role or
label.

```json
[
  { "do": "tap", "role": "button", "name": "Radar" },
  { "do": "tap", "label": "Lark, Zone Guardians" },
  { "do": "tap", "text": "Follow", "exact": true },
  { "do": "tap", "x": 180, "y": 320 },
  { "do": "type", "text": "Penn", "label": "Search" },
  { "do": "press", "key": "Enter" },
  { "do": "scroll", "dy": 400 },
  { "do": "scroll", "dy": -300, "at": { "x": 180, "y": 300 } },
  { "do": "wait", "ms": 1500 }
]
```

- A tap is a touchscreen tap on touch cards and a click otherwise.
- `scroll` without `at` scrolls the page. With `at`, it is a wheel over that point, which zooms a
  map.

### Blinding

The persona must not learn the variant from its own command line. So the orchestrator:
1. writes a token map, e.g. `{"x7": "known-bad", "q2": "AA"}`, outside every persona's directory;
2. sets `PROGRAM_BLIND` to it;
3. gives each persona only `--variant @x7`.

The driver prints no variant name and writes none into the page. Blinding is still procedural: a
persona with file access could go and read the map. The persona's brief must therefore name only its
`--out` directory, and the token map belongs under the judge's directory.

---

## Cards

`web/program/cards.json` is an array. Its readable form is [`personas.md`](personas.md).

```
{ id, name, kind: 'operator'|'absent'|'adversary'|'role', quote, requires,
  device: { viewport: {width, height}, dpr, mobile, touch, cpu, network } | null,
  context: string[], tests_on_maps: string[], abandons_when: string[],
  watch_holder: boolean, simulated_as_user: boolean }
```

- `cpu` is Chromium's CPU throttling rate: 1 is this machine and 6 the design point.
- `network` is one of `wifi`, `0.8mbps`, `128kbps`, `offline` or `flapping`.
- `device: null` marks a card that is never driven. The Absent Party is represented by an advocate
  and never role-played. The Log Reviewer cannot be an agent. M and W refuse both by name.

---

## Scenarios

Each scenario is a state somebody can actually be in. It is seeded the way the browser suite seeds
one (`e2e/device.ts` `seedDevice`, with signals signed as `e2e/watch-map.spec.ts` signs them).

Its truth is computed by `geo.ts`, which uses the textbook great-circle formulae and nothing from
`src/`. An answer key built from the app's own geometry would agree with the app when both are wrong.

Keys come from callsigns, so blip ids are the same in every run.

| Id | Route | Visit | State | Truth includes |
|---|---|---|---|---|
| `watch-distress` | `/terminal/map/` | cold | The watch in Midtown: Kite (Herald Square), Wren (Bryant Park), Moth (Grand Central), Finch (Times Square), Heron (Columbus Circle) and **Lark (Hudson Yards), in Distress**. Quiet is on the board and shares nothing. Positions heard 60 s before seeding, the Distress 5 s before | every pair's distance and bearing (8 and 16 points); who is in Distress; who must not be drawn; questions with answers ("Which way and how far is Lark from Kite?": W, about 1.3 km) |
| `operator-alone` | `/terminal/map/` | warm | Kite signs on at Penn Station through the sign-on screen, sharing exactly. No peers, no watch | where they are; nobody else; who can see them (nobody) |
| `signed-out` | `/` | cold | A first visit: no storage, no identity | nobody located; no position asked |

The board in `watch-distress` spans about 2 km. The Distress sits on its west edge, because where a
Distress is has nothing to do with where the middle of everybody is (audit M7).

**Ages drift with load time.** A Distress heard 5 s before seeding is about 65 s old when a cold load
at 0.8 Mbps draws, and the map shows it faded. That is what the phone would show. It does mean that
cards which load at different speeds see different freshness, so compare variants within a card.

### Adding a scenario

1. Write a `Scenario` in `scenarios.ts` with these fields:
   - `id`, `title`, `route`;
   - `visit`;
   - `contextExtra`, for a position or a permission;
   - `drawn`: the markers that mean the map is drawn;
   - optionally `empty`: a "nothing to show" marker, which counts only after it has stayed for 5 s;
   - `prepare(page, context, opts)`: seed with `seedDevice`, and do any UI setup;
   - `truth()`.
2. Keep the truth independent:
   - positions are literals;
   - answers come from `geo.ts`;
   - mark the device's own operator with `self: true`, because the app names that blip for the person
     holding it.
3. Add it to `SCENARIOS`.
4. Smoke-test it with the fast card:
   `PROGRAM_SCENARIOS=<id> PROGRAM_CARDS=trainer npx playwright test -c program/playwright.program.config.ts`.
5. Add a row to the table above.

---

## Variants

Variants are applied by injection only, through an init script and a constructed stylesheet. The
app's source is never changed for a calibration variant.

| Id | What it is |
|---|---|
| `A` | the build as it is |
| `AA` | the build as it is, under another label |
| `known-bad` | the radar, held there with the view toggle hidden. The Distress ring, every blip's label and the rings' distance labels are removed. The Distress mark keeps its red fill |
| `B` | the build's own variant, requested as `?variant=B` |

### How a prototype exposes B

A prototype lives on a program branch, and its build:
1. reads `variant` from the page's query, and
2. sets `globalThis.__navcomVariant` to the variant it actually applied, once applied.

The harness records that confirmation in M's result and in the judge's file. **A B run the build never
confirmed is the baseline, and is marked unconfirmed. The judge must not score it as B.** Today's
build ignores the parameter, so B is unconfirmed on it.

Nothing about a variant may be written into the DOM, where a persona's snapshot could carry it.

### Adding an injected variant

Add an entry to `TABLE` in `variants.ts`, with its CSS and/or a script. Then add its confirmation to
`confirmVariant`: what in the page proves that it took effect.

---

## Calibration (Phase 0's gate)

The gate (plan §6R) is: A/A shows no difference, and the known-bad variant loses in at least 90% of
runs. **If it does not hold, W and X are cut back and the program says so.**

1. **Pre-register.** Before any run, write these into the item's `plan.md`:
   - the hypothesis;
   - the cards (the panel; the Convert and the Skeptic always);
   - the tasks, with their truth questions;
   - the rubric the judge will use;
   - the number of runs;
   - the decision thresholds below;
   - the SHA-256 of the blind token map.

   Nothing in this list changes after the first run.
2. **M first.** Run M on A and on AA, three times each (`PROGRAM_REPEAT=3`):
   - every deterministic check must agree exactly between A and AA;
   - each timing's A/AA medians must lie within the spread of the three runs.

   If they do not, the noise is the machine's, and W's timing-based judgements are void.
3. **The A/A run in W.**
   - For each card, three runs, each a blinded pair (A and AA under fresh tokens). The order is
     counterbalanced: half see A first.
   - The judge scores with the pre-registered rubric, blind to which was which.
   - **Pass:** across n pairs, AA is preferred a number of times inside Binomial(n, 0.5)'s central
     95%. For n = 24 (8 cards × 3 runs), that is 7 to 17.
4. **The known-bad run in W.** Run the same design, with A against known-bad.
   - **Pass:** known-bad loses at least 90% of pairs, e.g. 22 of 24.
   - Run legibility tasks with `--pixel-only`. The snapshot keeps every blip's `aria-label` when its
     drawn label is hidden, so the snapshot channel cannot see what known-bad removes. People read
     pixels.
5. **Model diversity.** Split persona runs across at least two model sizes, and report the result per
   size as well as pooled. Seeds of one model are not independent observers.
6. **Record.** Put the tokens, the judge's scores and the pass or fail in
   `docs/design/maps/results/calibration-<date>.md`, and add a line to `decision-log.md`. Raw outputs
   stay under `PROGRAM_RESULTS`, outside the repo.

### What each call costs, on this machine

| Call | Time |
|---|---|
| one W call, fast card (team-lead: 4×, wifi) | about 15 s |
| one W call, the Convert (6×, 0.8 Mbps, `link`) | about 60–90 s, most of it the cold load |
| one M run, the Convert on `watch-distress` | 30 s (`cdp`) to 2 min (`link`) |

---

## What M cannot see

- **Words drawn on a canvas.** There is no OCR. On the street map and the grid, M knows an
  alarm-coloured mark is in view, not that it is Lark's, and it cannot read a callsign's legibility.
  W in pixel-only mode is the instrument for that.
- **Positions on the street map.** Bearings and distances are checked on the radar only, which is
  SVG.
- **Canvas marks as tap targets.** They are not elements. `distress.mark_box` gives the drawn size
  of the Distress mark as a stand-in.
- **The touch path under a pan.** The pan is mouse events, which both engines take as a pan.
  Pinch is not measured.
- **A phone.** CPU throttling multiplies this Mac. It is not a Redmi's GPU or thermal behaviour, and
  headless frames pace at 13.3 ms. Use relative comparisons here and the device job for absolutes.
- **Relay traffic.** The stubbed socket from `e2e/device.ts` replaces WebSocket, so
  `requests.by_host` never includes a relay. The Skeptic's "every request" is incomplete for
  `wss://` until a scenario runs on `liveDevice` against a local relay.
- **The network as it really is.** `link` and `cdp` bound a real link without being one. There is no
  HTTP/2 priority and no loss, and no jammed cell that reports itself online (LF9).
- **Most of the environment matrix.** Not yet covered:
  - WebKit (the Connector's iPhone);
  - reduced motion, 200% text and landscape;
  - a clock 10 minutes off;
  - storage near quota;
  - a service-worker update mid-night;
  - places beyond Midtown and Penn Station;
  - right-to-left and non-Latin labels.

  Each is a scenario or a context option away. None is built.

---

## The first runs (2026-12-22): what the instrument reproduced

These are evidence that M measures what it says. They are not fixes. Each finding goes to the fix
lane or the decision log.

**Proof runs.** `watch-distress` on the Convert, variant A, once with each shaper:
- `~/relay-work/runs/program/m/watch-distress/convert/A/20261222T190956Z/` — `link`;
- `~/relay-work/runs/program/m/watch-distress/convert/A/20261222T191115Z/` — `cdp`.

| Seen | Audit item |
|---|---|
| The streets open with the Distress out of the viewport (0 alarm pixels). The radar shows it, with every bearing within 0.1° and every distance within 0.1% by the rings' labels | M7 reproduced |
| Pan p95 at network quiet was 40.3 ms (`link`) and 53.3 ms (`cdp`) at 6× | M6 reproduced (40–53 ms) |
| Signed out on `/`, one `getCurrentPosition` with no identity and no tap | LC6 reproduced |
| The streets drew the blips green (`#609264`) on a screen in low signature, where every token is amber. The street layer reads its colours from `document.documentElement` (`streets.ts` `token()`), where the terminal's tokens are not declared, so it falls back to hard-coded hues | new: `marks-in-palette` |
| On a first visit at 0.8 Mbps, the watch's street map was drawn at 10.7 s (`cdp`) and 60.9 s (`link`). Hydration took 6.0 s. The service worker's precache, about 3.5 MB, shares the cell with the map | new: the cold load |
| In low signature, the radar's distance rings are 1.79:1 against the ground. Aging labels are 3.84:1, and a Distress faded by age is 2.83:1 | new: `contrast` |
| Radar blips are 11–19 CSS px tall as targets. The back link is 14 px tall. MapLibre's controls are 29 px wide | new: `tap-targets-44` |
