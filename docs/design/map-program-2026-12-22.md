# Map program: the multi-agent agenda

The working plan for taking every item of the map brainstorm (2026-12-22) through deeper
planning, persona A/B testing by agents, a twelve-perspective technical audit and an online
research team, before anything is built. Companion to
[`map-audit-2026-12-22.md`](map-audit-2026-12-22.md), whose finding IDs (`G#`, `LC#`, `LF#`, `M#`)
are used here.

**Status: an agenda, not a run.** Nothing below has executed. §6 gives the sizes and a pilot.
**Revision 2 (same day)** after a critique for effective reach and fine depth. It added:
- §0, the targets;
- the landing stage and the fix lane;
- the foundations phase;
- depth tiers;
- three calibrated instruments in place of one A/B;
- absent parties and adversaries on the panel;
- the environment matrix;
- evidence minimums;
- the research extraction template;
- a cost ledger.

---

## 0. Reach and depth: what this program has to achieve

**Effective reach.** How much of what matters the program touches, and whether its output arrives
where it changes something:
- **coverage** of people, surfaces, devices, conditions, failures and misuse;
- **connection** of every output to a decision, code, a test or a spec;
- **propagation** to the release line, the site, the installed app and a real night;
- **leverage**, meaning effort goes where it changes most.

Output that does not land counts as no reach.

**Fine depth.** The resolution and rigour of each examination, matched to risk:
- **granularity** down to the line, frame, byte, millisecond or state where defects live;
- **rigour**: reproducible, controlled evidence, from instruments whose own error is known;
- **specificity**: acceptance criteria and the test that proves them;
- **traceability**: claim to evidence to test;
- **calibration**: deepest where failure hurts somebody.

**What done looks like.** These are the program's own measures, checked at every phase end.

| Measure | Target | How it is read |
|---|---|---|
| Tier 1 defects from the audit open | 0, each with a test against the built artifact | the test list in §1A |
| Items with a fate (fixed, deferred, declined) | 100% of the 34, and of the audit's findings | the decision log (§6) |
| Decisions that reached the release line and navcom.app | every *fixed* item, within one phase of its decision | `git log origin/main`, the deployed build hash |
| Time to locate a Distress on the watch map, from open | the Distress in the viewport at open, always | deterministic check (§2, M) |
| Cold load to a drawn map at the design point | ≤ 4.0 s (today 4.56 s, M4) | the cold-load script, every phase |
| Grid frame time on the Redmi A3 | p95 ≤ 17 ms preserved (M5) | the device job (7.1) |
| Street map pan at 6× CPU | p95 ≤ 33 ms (today 40–53 ms, M6) | the device job and the browser suite |
| Reachability | every new map feature reached from the landing page in a tested path | a reach test per item (§1, stage L) |
| Persona instrument validity | A/A shows no difference; the known-bad variant loses in ≥ 90% of runs | §2 calibration |

**Three rules come first, because the project's own doctrine requires them.**
1. **Persona agents are not users.** `archetypes.md` says it of the Twelve themselves:
   *constructed personas, not interviewed users*. A persona result is a requirement and a signal for
   speed, never "people prefer". Nothing ships until somebody carries it for a night (CLAUDE.md,
   build next #1).
2. **Doctrine outranks every vote.** A persona majority, a research finding that "everyone does
   this" or an audit's best practice cannot move an invariant. Each of them can only produce a
   question for the owner.
3. **Every item ends with a fate**: fixed, deferred or declined (`declined.md`). The program's
   output is decisions, not a longer backlog.

---

## 1. The loop each item runs

| Stage | What happens | Who | Output |
|---|---|---|---|
| **G — Gate** | Checks the item against the invariants, `declined.md` and decided rules (map.md D1–D10, panel.md, units.md) | 1 doctrine agent per theme | *clear*, *owner question* (the loop pauses there) or *already declined* (the loop stops) |
| **R — Research** | Scouts the existing systems, deep-dives the best three to five, and writes a surpass sheet (§4) | research team | `research.md` |
| **T — Audit** | Twelve developer perspectives on the best way to build it (§3) | 12 perspective agents per theme, then 1 reconciler | `audit.md`: consensus and dissent |
| **P1 — Plan** | Two variants, A and B, each specific enough to prototype, plus tasks with ground truth | 1 planner | `plan.md` |
| **Proto** | Both variants built behind a query flag on a program branch, against the built artifact | 1 builder per item (the Dev session's side) | a branch build |
| **AB — Personas** | Blinded persona agents drive both variants through the tasks at their own device profile (§2) | 4–6 persona agents and 1 judge | `ab.md` |
| **P2 — Decide** | A decision memo that cites R, T and AB, chooses, and lists what would change the choice | 1 planner | `decision.md` |
| **V — Verify** | Two skeptics per memo try to break it, the project's own practice (audit.md: *two skeptics a finding*) | 2 skeptic agents | marks on `decision.md` |
| **O — Owner** | Owner-gated items reach the owner as one question with the evidence. Everything reaches a person on a real night before it ships | the owner, an operator | a ruling, a night |

**Which stages an item skips:**
- Items with no interface (Theme 7) skip Proto, and the persona instruments W and X (§2).
- Fixes from the audit run in the fix lane (§1A), not through P1.

**Stages added in revision 2:**

| Stage | What happens | Who | Output |
|---|---|---|---|
| **D — Data** (before P1, where an item leans on directory fields) | Profiles the fields the item needs: hours coverage, coordinate precision, type counts, ages, per region | 1 agent and this machine | a data profile with numbers. 3.2 and 2.5 cannot plan "open now" without knowing how many records carry hours |
| **L — Land** (after O) | Implement on the release line, run the item's acceptance tests against the built artifact, test that it is reachable from the landing page, deploy, then verify on the Redmi (and the A7 when attached) | the Dev session builds; this machine verifies on devices | a deployed build hash and a device report. **An item is not done until L passes** |
| **F — Fate** | Record fixed, deferred or declined in the decision log; declined items go to `declined.md` with their cost line | the planner, the owner for gated items | one line in the log |

### Depth tiers

Each item is assigned a tier. Depth follows risk, not the item count.

| Tier | When | What it gets beyond research |
|---|---|---|
| **D1 — safety** | the item touches Distress, a person's position, freshness or what leaves the phone | all of the following: <ul><li>the twelve perspectives **per item** (not per theme), each with at least one spike or measurement;</li><li>a failure-mode table (FMEA) and a state model;</li><li>property-based tests;</li><li>all three persona instruments;</li><li>two skeptics and the red team;</li><li>verification on the device</li></ul> |
| **D2 — core** | the item changes how the map is used every night | the twelve perspectives per theme, with the item's leads per item; instruments M and W; two skeptics |
| **D3 — light** | cosmetic, infrastructure or feasibility | research; three or four lead perspectives; instrument M only; one skeptic |

| Tier | Items |
|---|---|
| D1 | 2.2, 2.3, 2.7, 2.8, 3.5, 5.2, 6.1 and every Tier 1 defect (§1A) |
| D2 | 1.1, 1.2, 2.1, 2.4, 2.5, 3.1, 3.2, 4.1, 5.1, 5.3, 5.4, 6.2, 6.3 |
| D3 | 1.3, 1.4, 2.6, 3.3, 3.4, 3.6, 3.7, 4.2, 4.3, 4.4, 7.1, 7.2, 7.3 |

### Every decision memo must carry
- **Acceptance criteria**, as measurable thresholds.
- **The tests that prove them**, named and against the built artifact.
- **The spec change** (map.md, panel.md and so on), with the narrative fixed where it disagrees
  with the spec.
- **The budget lines it moves**, with bytes.
- **The reach path:** how a person gets to it from the landing page.
- **What would change the decision.**

A memo missing any of these goes back to P2.

### 1A. The fix lane (starts on day one, beside everything else)

The audit's defects do not wait for research. The Tier 1 list goes straight to the order below.
- **Each fix ships with a test against the built artifact.** The defects involved are LF2, LF3, LF5,
  LC3, LC4, M7, LC6 and LF1.
- **Merge the branches' fixes** for LC1 and LF4.
- **Each fix also gets a root cause of its class.** Why did no test catch it, and what pattern stops
  the next one?

Two examples of a class:
- The saved-streets deletion (LC1) repeated the St. Louis lesson word for word. **Class:** caches
  named outside a keep-list die on activation. **Pattern:** a test that enumerates every cache name
  the app creates and asserts each survives a new service worker.
- The mirrored radar (LF2) had no test. **Class:** a rotation with no oracle. **Pattern:** a
  property test that a target at the heading lands at the top, for every heading.

Tier 2 defects follow in the audit's order. Each fix lands through stage L.

---

## 2. Persona A/B: the Twelve as agent profiles

**The panel is `docs/research/archetypes.md`'s Twelve**, given to agents as profile cards. Each card
holds the archetype's text verbatim, plus the fields an agent needs to behave like them on a map.

| Archetype | Device and context the agent runs at | What they test on maps | Abandons when |
|---|---|---|---|
| **Convert** | prepaid Android 8, 360×640, 6× CPU, 0.8 Mbps or 128 kbps, 400 MB free, data-capped | cold load, saving streets, nearest help, legibility at the floor | a download she didn't choose, a screen that waits on the network |
| **Team Lead** | mid Android, a crew of nine out tonight | the watch picture, who's out, last-known marks | the map implies command over people not in his crew |
| **Quartermaster** | tablet in a storage unit, offline for hours | a team area offline, spot reports, multi-writer state | a conflict he has to merge by hand |
| **Connector** | iPhone, four cities this month | coverage beyond New York, the handoff from the grid to the streets | a city that's blank or silently worse |
| **Heart** | returns after three months; the app updated meanwhile | what survives an update, stale data shown honestly | guilt copy, a streak, a wall of what she missed |
| **Public Face** | films everything, screenshots the map for followers | whether **a screenshot of any map screen leaks a teammate's position** | there's no safe thing to share, so he shares an unsafe one |
| **Medic** | careful, needs ages, "the nearest ER that won't call police" | ages on every place, the stale "call first" rule, distance accuracy | a confident readout he can't trust |
| **Skeptic** | runs a proxy on every request | every request a map makes: tiles, hazards, OpenFreeMap, the location ask (LC6) | one unexplained request |
| **Protest Medic** | phone may be seized tonight | no position history, the trail scrubber's lifetime, panic wipe and saved maps | anything a subpoena could read |
| **Trainer** | teaching a newcomer at a table | whether the map explains itself, first-run clarity | a newcomer can't say what a mark means |
| **Ghost** | alone, shares nothing, no team, ever | **the map fully useful with every social feature off** (C1, M11) | any prompt toward pairing or sharing |
| **Outpost** | small town, one bar, two hours from a peer | the country-wide view, offline knowledge, "not an empty local map" | the map is useless where she is |

**Watch-holders** are the archetype's own split: the Trainer, Medic, Skeptic and Outpost hold watch.
The Team Lead holds it only situationally, and the Heart, Public Face and Ghost never do.

**Panel per item:** 4–6 archetypes chosen for the item's risk surface. **The Skeptic and the
Convert sit on every panel.** One covers what leaves the phone, the other the device floor, and
every map item touches both.

### Absent parties and adversaries (added in revision 2)

The Twelve are all operators. These cards widen reach to the people a map can harm, and to the two
human roles the design requires.
- **The Absent Party is never role-played.** It is an advocate that checks consequences.
- **The adversaries probe and never vote.**
- **The On-call is walked through as the person reading the map at 3am.**
- **The Log Reviewer's card only checks that decisions leave a trace.** In reality that role is never
  an agent (CLAUDE.md).

| Card | What it is | What it probes on maps |
|---|---|---|
| **The Absent Party** | the people being served, represented by an advocate agent, never role-played. They cannot consent and cannot leave (invariant 1) | Could this feature, alone or combined with another, locate, count or profile the people served? Examples: a "nearest help" ring, read together with a team's sweep, marks where people sleep |
| **The Locator** | somebody trying to find one specific operator or person through the map | screenshots, public views, request patterns, coarse-cell flapping (LF13), timing |
| **The Poisoner** | an operator planting false places, intel or spot reports | drop-a-pin (5.1), anchored intel (5.2), corrections (5.3); how fast a false mark is seen as false |
| **The Impersonator** | a fake peer or a fake watch | blips from keys not paired, a Distress from off the board (LF5), replayed presence (LF11) |
| **The On-call** | the human the ladder reaches when the board can't raise anyone | whether the map they're handed at 3am answers "where, who, how old" in one screen |
| **The Log Reviewer** | reads drill results and logs on a cadence; cannot be an agent | whether the map's decisions leave a reviewable trace, without persisting the board |

**Scope note.** `declined.md` declines protection from somebody holding an unlocked phone. The
seizure case (Protest Medic) therefore probes only what is in scope: no position history, panic
wipe, Burn and saved maps.

### The environment matrix (added in revision 2)

Every D1 and D2 item runs across the rows that apply to it. "The Chromium on the desktop" stands in
for none of these.

| Axis | Values |
|---|---|
| Device | **Redmi A3, the real one** (Android 16, WebView); the Tab A7 when attached; a 360×640 emulation of the floor; Pixel 5 emulation; desktop at 1440 and 2560; WebKit for the Connector's iPhone |
| Network | offline; 128 kbps; 0.8 Mbps congested; flapping every 20 s (underground); a jammed cell that reports online (LF9) |
| State | the first visit; a returning visit after an app update (the Heart; LC1, LF19); a service worker updating mid-night; storage near quota |
| Device conditions | battery saver; Low signature; reduced motion; 200% text; landscape; a clock 10 minutes slow and 10 fast (LF12) |
| Place | Midtown; Lower Manhattan (LF1); Queens; London, Melbourne, a rural US region (the Outpost); labels in Cyrillic and Romanian (`6ed43146`); one right-to-left case |

### Three instruments, not one (replaces the single A/B protocol)

**M — Metrics.** A deterministic harness, no persona. It scores each variant against the seeded
state's ground truth, exactly and cheaply. Example checks:
- Is the Distress in the viewport at open?
- Are the bearings and distances shown correct?
- Contrast is at least 3:1.
- Tap targets are at least 44 px.
- Requests made, listed by host.
- Frame times and bytes.
- Time to drawn.
- What a screenshot contains (callsigns, positions) for the Public Face case.

Anything M can decide, M decides. **Every item runs M**, across the environment matrix.

**W — Walkthrough.** Persona agents doing a cognitive walkthrough of each variant's built
prototype, driven through the Playwright harness at their card's viewport and throttling. W is for
what M cannot decide:
- interpretation ("does this read as an assignment?", "would I trust this age?");
- abandonment triggers;
- requirement elicitation.

**X — Probes.** The adversary and absent-party cards (above) attacking each variant. Their findings
are defects or owner questions, never votes.

**Calibration, before any result counts:**
- **An A/A run.** Two identical variants under different labels must show no difference. A
  difference measures the judge's bias.
- **A known-bad variant.** A deliberately broken third variant must lose in at least 90% of runs.
  An example is the current watch map with the Distress seeded off screen. If it doesn't lose, the
  instrument is not sensitive enough to trust.
- **Model diversity.** Persona runs are split across at least two model sizes. Seeds of one model
  are not independent observers.
- **Pixel-only mode for legibility tasks.** The agent receives only the screenshot at the card's
  viewport and pixel ratio, not the DOM, because people read pixels.
- **Pre-registration.** Hypothesis, measures and decision threshold are written into `plan.md`
  before the runs, and the memo cites them.

**Where the question is a number, sweep it; don't A/B it.** Examples:
- the stale threshold (180, 300, 600 s);
- the handoff zoom;
- the extrusion pitch;
- the edge-arrow count limit.

M scores each value. W runs only at the two finalists.

**Protocol, unchanged where it was right:**
- Within-subject and blinded: labels X and Y at random, in counterbalanced order, and the rationale
  is never shown to persona agents.
- Three runs per persona per item.
- One judge with a rubric fixed in advance.
- Results are written as *constructed-persona signal*.
- A tie goes to the simpler variant.
- A single abandonment is a requirement, never averaged away.

---

## 3. The twelve developer perspectives

Each perspective agent audits the theme's items from its own seat and brings evidence, not opinion:
code read at file:line, a measurement, or a cited source. Within its seat it applies the project's
three lenses: **R** robustness, **E** error handling and reporting, **X** edge cases
(`docs/audit.md`).

| # | Perspective | Owns these questions on maps | Evidence it must bring |
|---|---|---|---|
| 1 | **Rendering and GPU** | Canvas 2D vs WebGL, MapLibre layers, extrusion cost, context loss, frame budget | frame timings, GPU memory, render traces |
| 2 | **GIS, cartography and geodata** | projections, level of detail, tiling, PMTiles and Protomaps schema, OSM tags, label placement, extract pipelines | tile inspection, data sizes, schema fields present |
| 3 | **Interaction and gesture** | pointer events, pinch and anchor math, inertia, trackpad, the sheet and covers, selection | replayed gesture math, device traces (G1, G4) |
| 4 | **Android and mobile platform** | Capacitor, WebView, permissions, background location, haptics, assets and `noCompress`, battery | the built APK, `dumpsys`, on-device runs |
| 5 | **Offline-first and service worker** | caches across releases, quota, `persist()`, updates, delta downloads, the night kit | cache behaviour across a real update (LC1) |
| 6 | **Performance and device floor** | cold load, request count, bundle lines, memory, the Redmi's numbers | measurements at the budget's design point and on the Redmi (M4–M6) |
| 7 | **Security and privacy** | what leaves the phone, third-party requests, location precision and coarsening, screenshot leakage, CSP | a request log per item, `outside.ts`, a threat note |
| 8 | **Protocol and distributed systems** | Nostr events, presence and replays, clocks and dating, freshness semantics, relay behaviour | event traces, a clock-skew analysis (LF11, LF12) |
| 9 | **Safety-critical systems** | anything near Distress, invariants 2, 3, 7, 8, 9, fail-loud, FMEA of the new path | a failure-mode table and the invariant it protects |
| 10 | **Accessibility** | non-text contrast 3:1, screen readers and TalkBack, keyboard, reduced motion, haptics as a channel | computed contrast, an axe run, a keyboard script |
| 11 | **Test and verification** | the test against the built artifact, device jobs, visual regression, "a mechanism nobody can reach" | the test that would have caught it, written |
| 12 | **Release, infrastructure and cost** | branches to `main`, deploys, tile hosting and its cost, headers, the relay runner | a cost per month, a release path (M16) |

**Each perspective's output template:**
1. **The best approach**, with the two alternatives it rejected and why.
2. **Risks**, under R, E and X.
3. **Cost.** Code bytes against the budget line, data bytes, time on the floor device, battery, and
   hosting per month.
4. **The measurement** that will prove it, on the built artifact or the Redmi.
5. **Doctrine notes.**
6. **Confidence.**

**A reconciler agent** merges the twelve into a *consensus and dissent* table. Dissent is kept,
never averaged: the one perspective that disagrees is often the one that is right.

**Evidence minimums (revision 2).**
- **Every finding carries one of:**
  - file:line in the code it is about;
  - a measurement, with its script;
  - a cited primary source, with URL and date.
- **It is marked VERIFIED or LIKELY**, the convention the audit's agents used.
- **The reconciler returns any finding without one**, unread.
- **For D1 items, each perspective must run at least one spike or measurement**, not only read.
  Examples:
  - Rendering times an extrusion on the Redmi.
  - Protocol replays a stored presence event against `presence.svelte.ts`.
  - Privacy captures the item's request log.
- **"Best practice" with no evidence that it fits here is not a finding.**

**Scope of each audit.** For D1 items the twelve run per item, not per theme (§1 tiers).

**A thirteenth seat that is not a developer: the decided record.** One agent reads the decisions
that bear on each item and states which the item would move: map.md D1–D10, panel.md P1–P8,
units.md, the dated entries in CLAUDE.md. It has no vote. Its job is that no audit recommends, in
ignorance, something already decided against.

---

## 4. The research team

| Role | Job |
|---|---|
| **Scout** | Finds 8–15 systems per item: products, open-source projects, standards, papers, talks, and post-mortems of failures |
| **Analyst** | Deep-dives the best 3–5: what each does, how it is built (stack and data), what works, what failed, its licence |
| **Synthesist** | Writes the **surpass sheet** (see below) |

**The surpass sheet** answers six questions for each item:
- what the best one does better than anybody;
- how it is built;
- the lesson of its failure;
- what NavCom takes;
- how NavCom surpasses it (offline, privacy, the device floor, honesty about age);
- what doctrine forbids NavCom to copy.

**Rules.**
- **No query names the project, the owner or anything private.** Search for the systems, not for
  us: "offline map download manager UX", not NavCom.
- Primary sources first: docs, repositories, specs, papers and talks. Each source is recorded with
  its URL and the day it was read, the same rule the playbook and community pages hold to.
- Licences are recorded. Nothing is copied without checking them: Starcom is AGPL-3.0-only, and
  NavCom reads its data, not its code.
- **Anti-inspiration counts.** Systems that failed the people they mapped are studied for the
  failure, and listed as such.

**Depth of extraction (revision 2).**

**Each system studied fills the same template**, so sheets compare. The template's fields:
1. What problem it solves, and for whom.
2. The interaction in steps, with screenshots or a video timestamp.
3. **The numbers it uses**: thresholds, timings, staleness rules, zoom levels, sizes.
4. Stack and data: engine, tile source, offline model, sync.
5. Privacy model: what leaves the device, to whom.
6. Failure modes and post-mortems.
7. Licence.
8. **What we take, how we surpass it, what doctrine forbids.**

**Where a system is open source, the analyst reads the code, not the marketing.** For example:
MapLibre's own examples and render tests, Organic Maps, Soundscape, OsmAnd, StreetComplete, the
HOT Tasking Manager. Where it is cheap, the analyst also runs it. Claims from vendor pages are
marked as claims.

**Three tracks beside products:**
- **Research literature.** Situation awareness (Endsley's three levels: perception, comprehension,
  projection) for the watch console. Wayfinding and cognitive maps for walk mode. Alarm fatigue,
  already doctrine, for anything that alerts. Map reading under stress.
- **Internal prior art.** `docs/audit.md`, `docs/verification.md`, `docs/declined.md` and the
  map.md decision history are read first for each item. The St. Louis lesson was in the repo
  before LC1 repeated it.
- **Standards.** WCAG 2.2 (1.4.11 non-text contrast, 2.5.8 target size, 2.3.3 animation), the W3C
  DeviceOrientation compass-heading formula, Open Referral HSDS, OSM's `opening_hours`
  specification.

---

## 4A. The foundations: decided once, before the items build on them (revision 2)

The 34 items share seven foundations. Planned item by item, they would be decided seven different
ways. **Each foundation runs the full loop at D1 or D2 depth before any item that leans on it
reaches P1.** The foundations also absorb most of the audit's Tier 2 and 3 defects, which is where
those land.

| # | Foundation | Decides | Absorbs | Items that lean on it |
|---|---|---|---|---|
| **S1** | **Map shell and covers** | one full-screen layout for both maps; one covers model (corners, sheet, side panel) that every fit, bring and tap honours | G2, G3, G10, M9, M12, M15, LF21 | 1.1, 2.1, 2.2, 2.7, 3.1, 6.1 |
| **S2** | **Freshness and dating** (D1) | <ul><li>a fix is dated by when it was taken;</li><li>receipt bounds against the sender's clock;</li><li>how stored events are read;</li><li>fresh, aging, stale and last-known as one state table shared by the grid, streets, radar and board</li></ul> | LC3, LC4, LF4, LF5, LF11, LF12, the "three minutes" doc mismatch | 2.2, 2.3, 2.7, 2.8, 3.5, 5.2 |
| **S3** | **Position** (D1) | <ul><li>raw fixes stay local and are coarsened only at send;</li><li>cells with hysteresis;</li><li>accuracy drives the ring and the "moved" threshold;</li><li>a location permission asked only on a person's act</li></ul> | LC6, LF6, LF13, LF14, LC claim 11 | 3.1, 3.2, 3.4, 3.5, 3.6, 4.1 |
| **S4** | **Storage and the kit** | a keep-list across releases tested by enumeration; `persist()`; quota checks; "saved" computed truthfully across overlapping areas; bundled assets count as saved | LC1, LF1, LF15, LF16, LF17, LF18, LF19 | 1.2, 4.1, 4.2, 4.3 |
| **S5** | **Engines and failure** | the grid's Canvas and MapLibre streets and their handoff; the WebGL2 probe; timeouts and fallback; one live instance per screen; recovery from a lost context | LC7, LC8, LF7, LF9, LF10, G17 | 1.1, 2.1, 3.1 |
| **S6** | **Style tokens** | panel.md tokens generate both maps' styles; Low signature repaints both; contrast floors of 3:1 enforced by a test | LF23 (signature), G20 (contrast), G19 | 2.1, 2.5, 3.3, 5.3 |
| **S7** | **One gesture model** | anchor-correct pinch with pan; double-tap; inertia (and panel.md amended to say it is physics, not flourish); trackpads; ghost pointers; zoom anchored on what is open | G1, G4, G5, G12, G16, LC9 | every interactive item |

## 5. The agenda, item by item

**How to read an item after revision 2:**
- Every item runs instrument M across the environment matrix rows that apply.
- The A/B lines name the W variants.
- X runs on every D1 item.
- Where an item leans on a foundation, its plan cites the foundation's decision rather than
  re-deciding it.

**Sweeps replace A/B** where the question is a number:
- 1.1, the handoff zoom;
- 2.1, the pitch, and extrusion on or off by device class;
- 2.3, the stale and last-known thresholds;
- 2.2, how many edge arrows before they collapse to a count;
- 3.2, the walking radius.

Each item gets four lines:
- **Plan:** the decision to reach.
- **A/B:** the two variants, the panel beyond the Skeptic and the Convert, and the ground-truth task.
- **Audit:** the lead perspectives, by number, and the hard question.
- **Research:** the systems to study, with anti-inspiration marked ⚠.

### Theme 1. From Earth to doorway

**1.1 Handoff from grid to streets**
- **Plan:** where the handoff happens (a zoom threshold, or a "Streets here" control), how it keeps
  centre and zoom, and how a person returns to the grid.
- **A/B:** A, an automatic crossfade at ×N over an extract, vs B, an explicit "Open the streets here"
  chip. Panel: Connector, Trainer, Outpost. Task: from the world view, reach 34th St and 7th Ave and
  name the nearest directory place.
- **Audit:** 1, 2, 3, 6. Can MapLibre's globe projection replace the Canvas grid at the world scale
  without breaking the 60 fps floor (M5)? Or do the two engines hand over?
- **Research:** Google Earth into Maps; Apple Maps from globe to city; MapLibre GL JS globe; Mapbox
  globe-to-Mercator transition; CesiumJS; Felt; OpenGlobus.

**1.2 Coverage you can see**
- **Plan:** how coverage is drawn on the grid, and how "saved here" differs from "available".
- **A/B:** A, dashed outlines of covered areas vs B, a coverage list in the key with a tap-to-frame.
  Panel: Connector, Outpost, Heart. Task: "Will your map work in the Bronx tonight with no signal?"
  Correct answer: only if the Bronx is saved.
- **Audit:** 2, 5, 10. Can "saved" be computed truthfully across overlapping boxes (LF1)?
- **Research:** Google Maps offline areas; Organic Maps downloader; OsmAnd map manager; Gaia GPS
  offline layers; ATAK map sources.

**1.3 A middle scale that isn't polygons**
- **Plan:** region pins with counts and ages from about ×8, and city names from data already on the
  phone.
- **A/B:** A, pins with a count vs B, labelled clusters (supercluster style). Panel: Trainer, Medic,
  Outpost. Task: "Which region near you was checked most recently?"
- **Audit:** 2, 1, 6. Clustering cost per frame (G8), and absolute zoom thresholds (G13).
- **Research:** supercluster; Airbnb's pins with counts; Windy's point labels; 211 and findhelp.org
  maps; Felt; kepler.gl.

**1.4 Streets beyond New York** — **owner gate**
- **Plan:** which cities, at which zooms, hosted where, at what monthly cost. The alternative is
  OpenFreeMap with its stated privacy cost.
- **A/B:** none. This is a cost and doctrine decision.
- **Audit:** 12, 2, 7, 5. The cost per city and per month, the build pipeline, and what a third-party
  tile server learns.
- **Research:** Protomaps planet builds; Planetiler; Geofabrik extracts; OpenFreeMap; VersaTiles;
  range-request hosting on object storage; Organic Maps' and OsmAnd's distribution models.

### Theme 2. The watch console (the pilot theme, §6)

**2.1 Full-screen 3D streets of the patrol area**
- **Plan:** the screen's layout on a laptop and on the A7 tablet, extrusion on or off by default per
  device, and panel.md's neutrals for buildings.
- **A/B:** A, flat streets vs B, 3D extrusions at a 45° pitch. Panel: Trainer, Medic, Team Lead,
  Outpost.
- **Task, corrected 2026-12-22 by the 2.1 research sheet:**
  - "Which side of which block is Raven on, and how sure can you be?"
  - It is scored against seeded positions and the share's precision.
  - **"Can't tell" is a scored, correct answer** when the precision is coarse. The extracts carry no
    entrances, and a coarse share is 500 m.
  - The judge also scores whether 3D drew a blip over a building in front of it (MapLibre does this
    when tilted).
- **Prerequisites from the same sheet:**
  - Packs cut at z15, not z14. The street source takes the lowest pack's maxzoom (`streets.ts`).
  - Buildings with no height are drawn flat.
  - The sweep runs on the Redmi and the A7, since CPU throttling does not reach the GPU.
- **Audit:** 1, 6, 2, 10. The extrusion cost at 6× CPU and on the Redmi (M6: p95 40–53 ms flat
  already), and contrast of extrusions in Low signature.
- **Research:** MapLibre fill-extrusion; Mapbox Standard; OSM Buildings; F4map; CesiumJS with OSM
  buildings; deck.gl; ⚠ Google Photorealistic 3D Tiles (a third party learns the view); the 3D city in
  Pulsebreaker's Oracle (three.js and Overpass).

**2.2 Blips with age, the Distress pinned, edge arrows**
- **Plan:** fit to bounds weighted to the Distress, edge arrows for everyone off screen, and an age
  under each callsign (M7, LF3).
- **A/B:** A, edge arrows vs B, a minimap inset showing everyone. Panel: Team Lead, Medic, Skeptic,
  Trainer. Task: "Who is in Distress, which way and how far?", scored against ground truth, with the
  Distress seeded off the opening frame.
- **Audit:** 3, 9, 8, 10. Freshness semantics end to end (LC3, LC4, LF4, LF5), and a Distress
  never off screen as a tested invariant.
- **Research:** ATAK, WinTAK, iTAK and WebTAK (CoT stale times); air-traffic data blocks and
  Flightradar24; game UI's off-screen indicators; CalTopo; Esri Field Maps.

**2.3 Last-known marks**
- **Plan:** a hollow mark until 300 s, then a last-known mark with its time until the watch closes;
  never persisted beyond the board.
- **A/B:** A, a fading hollow mark vs B, an "LKP" mark with a timestamp label. Panel: Team Lead,
  Medic, Heart, Protest Medic. Task: "Where was Kite last heard, and when?"
- **Audit:** 8, 9, 7. Dating by when the fix was taken, receipt bounds and stored presence (LF11,
  LF12), and that the board's expiry still deletes them.
- **Research:** SAR's last known point and point last seen; Apple Find My's "last seen"; Garmin
  inReach MapShare; avalanche transceiver search; ⚠ Life360's location history.

**2.4 The night's conditions**
- **Plan:** temperature, wind chill or heat index, the Code Blue threshold, sunrise; asked coarsely
  by state; informs and never gates.
- **A/B:** A, a corner readout vs B, a tinted map edge with a readout on tap. Panel: Medic, Trainer,
  Outpost. Task: "Is it below Code Blue right now, and as of when?"
- **Audit:** 7, 9, 12. Which NWS endpoint at state granularity, what it learns, and the age shown.
- **Research:** the NWS API (gridpoints, alerts); NYC 311 Code Blue; Windy; Ventusky; the Met Office
  DataPoint successor; earth.nullschool.

**2.5 The directory's open places on the streets**
- **Plan:** which types, which shapes, ages shown, and dv refuges excluded structurally (they carry no
  coordinates).
- **A/B:** A, every type with a type filter vs B, only "open now" by default. Panel: Medic, Convert,
  Ghost, Outpost. Task: "Nearest open drop-in from Penn Station, and how sure are we?" The answer
  must include its age.
- **Audit:** 2, 7, 6, 10. Data already on the phone, shapes against panel.md, and OSM labels
  thinned under ours.
- **Research:** the Open Referral HSDS standard; findhelp.org; 211 maps; Refuge Restrooms;
  ⚠ StreetLink (UK), which records where a person sleeps, the thing invariant 1 forbids.

**2.6 The opening shot**
- **Plan:** one settle from borough to patrol area when a night opens, honouring reduced motion.
- **A/B:** A, a settle over 1.5 s vs B, a cut with a 300 ms fade. Panel: Trainer, Heart, Skeptic.
  Task: "Where is tonight's patrol area relative to the borough?", answered after the shot.
- **Audit:** 1, 10, 3. Reconciling it with panel.md:457's refusal of easing flourishes.
- **Research:** Google Earth fly-to; CesiumJS camera flights; reduced-motion guidance (WCAG 2.3.3);
  film's establishing-shot grammar.

**2.7 Distress framing with the nearest sharing operators**
- **Plan:** frame the Distress and its nearest sharing operators, with straight-line distances,
  informing the human on watch and assigning nobody (invariant 8).
- **A/B:** A, a ranked list beside the map vs B, distance rings on the map only. Panel: Team Lead,
  Medic, Skeptic, Trainer. Task: "Name the two nearest operators to Raven", against ground truth. The
  judge also scores **whether either variant reads as an assignment**.
- **Audit:** 9, 8, 3, 7. Never borrowing the Distress channel (invariant 2), and how stale fixes
  rank.
- **Research:** PulsePoint; GoodSAM; Noonlight; computer-aided dispatch unit recommendation
  (⚠ assignment); ⚠ Citizen's 2021 wrong-suspect bounty.

**2.8 A replay of the last ten minutes, watch only**
- **Plan:** a scrubber over trails the board already holds, gone when the board expires.
- **A/B:** A, a scrubber vs B, fading trails with no scrubber. Panel: Team Lead, Protest Medic,
  Skeptic. Task: "Which way was Wren walking five minutes ago?"
- **Audit:** 7, 9, 5. That nothing persists past the board, and the panic-wipe and Burn paths.
- **Research:** ATAK track history; Flightradar24 playback; ⚠ Strava's 2018 heatmap, which exposed
  bases through aggregated tracks.

### Theme 3. The operator's phone

**3.1 Walk mode**
- **Plan:** heading-up streets, large type, Low signature, a destination arrow, one-handed controls.
- **A/B:** A, heading-up streets vs B, a full-screen arrow with distance and the streets on a swipe.
  Panel: Convert, Medic, Ghost, Protest Medic. Task: walk a seeded route of 10 position updates, and
  say at each turn which way to go.
- **Audit:** 3, 4, 10, 6. The compass heading formula and orientation (LC12), wake lock, and battery.
- **Research:** Citymapper; Apple Maps walking with AR; Google Live View; Komoot; Organic Maps
  navigation; Waze's night mode.

**3.2 Nearest help**
- **Plan:** directory places within walking distance by type and "open now", offline, each with its
  age, narrowing what is on the phone.
- **A/B:** A, a list sorted by distance vs B, a map with a ring and pins. Panel: Medic, Convert,
  Ghost, Outpost. Task: "Nearest place open now for a shower, and when was it checked?"
- **Audit:** 2, 6, 7. Hours parsing, the "open now" honesty rule (stale reads "call first"), and no
  request leaving the phone.
- **Research:** findhelp.org; 211; the Open Referral HSDS opening-hours model; OSM `opening_hours`
  parsers; NYC's drop-in centre listings.

**3.3 Night-useful places promoted** — **human, local knowledge**
- **Plan:** which OSM kinds to promote at night; the agent prepares the list, people decide.
- **A/B:** none until the list exists.
- **Audit:** 2, 6. Which kinds the extract's `pois` layer carries.
- **Research:** OSM tags such as `railway=subway_entrance`, `amenity=toilets`,
  `emergency=defibrillator` and `amenity=drinking_water`; StreetComplete; Wheelmap; Every Door.

**3.4 A haptic compass**
- **Plan:** a pattern when the phone faces the destination, sensor-gated, off by default.
- **A/B:** A, a single buzz on alignment vs B, pulses quickening as it aligns. Panel: Ghost, Protest
  Medic, Medic. Task: "Face the destination with the screen off", scored by heading error.
- **Audit:** 4, 10, 3. The vibration API on the floor device, and orientation correction.
- **Research:** Microsoft Soundscape (open-sourced 2023); BlindSquare; Lazarillo; the feelSpace
  belt; Apple Watch's turn taps.

**3.5 Buddy view**
- **Plan:** you and your paired peer, the distance between you, and a ring that fades as contact
  quiets.
- **A/B:** A, a map with both blips vs B, an avalanche-transceiver style arrow and distance only.
  Panel: Team Lead, Heart, Ghost (who must never be prompted into it). Task: "Find Kite", from a
  seeded offset.
- **Audit:** 8, 7, 3. Presence cadence, coarsening hysteresis (LF13), and what a screenshot shows.
- **Research:** avalanche transceiver search; Apple Find My; WhatsApp live location; Zenly's lessons;
  ⚠ Life360.

**3.6 Spoken distance on request**
- **Plan:** "Raven, 120 metres north-east, heard 2 minutes ago", using the phone's own speech engine.
- **A/B:** A, a tap to speak vs B, auto-speak on a change of more than 30°. Panel: Medic, Ghost,
  Trainer. Task: "Reach Raven without looking at the screen."
- **Audit:** 10, 4, 7. Whether `speechSynthesis` works offline on the floor device, and that no
  request leaves.
- **Research:** Soundscape callouts; VoiceOver directions; BlindSquare; Lazarillo.

**3.7 Walking routes in the app** — **owner gate**, reverses "they own the pin"
- **Plan:** prepare the case for and against, with sizes.
- **A/B:** only after the owner rules.
- **Audit:** 2, 6, 4. A road graph from our own extract, routing on the device, and the bytes and
  battery it costs.
- **Research:** OSRM; GraphHopper; Valhalla's offline tiles; BRouter; Organic Maps' routing.

### Theme 4. A night kit, not a download

**4.1 "Ready for tonight"**
- **Plan:** one check covering streets, the directory region, the engine and fonts, checksums and
  `persist()`, with one readout.
- **A/B:** A, a checklist vs B, a single readiness light with a detail on tap. Panel: Convert, Heart,
  Outpost, Protest Medic. Task: "Is this phone ready to go out with no signal?", with one component
  seeded missing.
- **Audit:** 5, 6, 4, 11. Quota, persistence, the Background Fetch API, and surviving an update (LC1).
- **Research:** ATAK data packages; Organic Maps; Google offline maps; StorageManager `persist()`;
  aviation pre-flight checklists.

**4.2 Bundled maps count as saved (Android)**
- **Plan:** fix, not choice: treat bundled extracts as saved, and add `noCompress 'pmtiles'`.
- **A/B:** none.
- **Audit:** 4, 5, 12. Range reads from assets, and APK size (LF18).
- **Research:** Capacitor local assets; how OsmAnd and Maps.me bundle their maps.

**4.3 Smaller updates**
- **Plan:** a new extract without re-downloading 22–43 MB.
- **A/B:** none.
- **Audit:** 2, 5, 12. Tile-level diffs against content-defined chunking.
- **Research:** zchunk; casync; bsdiff; how OsmAnd and Organic Maps ship map updates.

**4.4 Sharing maps between paired phones** — stretch, native only
- **Plan:** feasibility only.
- **A/B:** none.
- **Audit:** 4, 7. Local Wi-Fi or Bluetooth transfer with checksums, and what it reveals nearby.
- **Research:** Briar; Bridgefy; Kiwix; Android Nearby.

### Theme 5. The map as the place the commons is written

**5.1 Drop a pin to add a place** — **owner gate** (corrections refuse `lat` today)
- **Plan:** prepare the ruling: coordinates for places on public record, precision, and review.
- **A/B:** after the ruling. A, long-press vs B, "Add a place here" from the place sheet. Panel:
  Convert, Medic, Trainer, Skeptic.
- **Audit:** 2, 7, 9. Precision earned by source, and the abuse path.
- **Research:** StreetComplete; Every Door; OSM Notes; Google Maps' "add a missing place";
  Wheelmap; Refuge Restrooms' submissions.

**5.2 Raw intel anchored on the map**
- **Plan:** kind 1911 observations drawn at their record or region with age and the 48-hour delay,
  never at a person.
- **A/B:** A, a mark on the record vs B, a count on the region opening a list. Panel: Convert, Medic,
  Skeptic, Protest Medic. Task: "What's the latest about this shelter, and how old is it?"
- **Audit:** 9, 7, 8, 2. The anchor rule (raw-intel.md §5) made structural on the map.
- **Research:** Ushahidi; HOT Tasking Manager; Waze reports and their decay; ⚠ Citizen; ⚠ Nextdoor's
  2016 crime-post redesign, a lesson in profiling.

**5.3 Corrections on the map**
- **Plan:** a place flagged closed carries a mark and its age, and the 90-day cliff becomes visible
  work.
- **A/B:** A, a mark on the place vs B, an Ages layer redesign. Panel: Trainer, Medic, Convert.
  Task: "Which places near you need checking?"
- **Audit:** 2, 10, 6.
- **Research:** OSM Notes; Google Maps' "permanently closed"; Waze closures.

**5.4 Spot reports from team areas** — on `relay/integration`
- **Plan:** integrate and audit what is already built.
- **A/B:** A, reports as marks vs B, reports as a time-ordered list linked to the map. Panel:
  Quartermaster, Team Lead, Skeptic.
- **Audit:** 8, 9, 7.
- **Research:** ATAK CoT spot reports; the SALUTE report format; Esri Survey123; KoBoToolbox.

### Theme 6. Missions and units in space

**6.1 Mission areas as shapes, with who is behind them**
- **Plan:** the area from the package, "3 behind it" on the shape (invariant 9), and claim from the
  map.
- **A/B:** A, the count on the shape vs B, the count in the hover or sheet only. Panel: Heart, Ghost,
  Team Lead, Trainer. Task: "Is anybody behind this mission?" The judge scores **whether either
  variant pressures a claim**.
- **Audit:** 9, 2, 8. Invariant 8, nothing tasks anyone, held on the map.
- **Research:** HOT Tasking Manager's claimed grid; Missing Maps; CalTopo search segments;
  Zooniverse.

**6.2 A team's area of operations, inside the unit only**
- **Plan:** units.md §13 holds it to the unit.
- **A/B:** A, a hatched area vs B, an outline only. Panel: Team Lead, Quartermaster, Public Face,
  whose screenshot must not reveal it outside.
- **Audit:** 7, 2, 8. That no unit object leaks into a public view.
- **Research:** ATAK mission packages; ICS wildfire maps; CalTopo shared maps.

**6.3 Planned sweeps as offers**
- **Plan:** a lead sketches the streets; members see and choose them. An order exists only where a
  charter allows (units.md §10).
- **A/B:** A, streets highlighted vs B, a numbered route. Panel: Team Lead, Heart, Ghost, Connector.
  The judge scores **whether it reads as an order outside a charter**.
- **Audit:** 9, 2, 3.
- **Research:** CalTopo assignments; HOT task grids; ⚠ neighbourhood-watch apps' patrol logs.

### Theme 7. Trustworthy to its makers (no A/B; T and a test)

**7.1 A nightly device check from the build computer**
- **Plan:** a new relay job type, which needs the owner's go-ahead (runner/protocol).
- **Audit:** 11, 4, 6, 12. The Redmi's grid frame times took about 90 s (M5); add screenshot diffs of
  both maps.
- **Research:** Playwright's Android support; Maestro; Appium; Firebase Test Lab; Perfetto frame
  timing; Lighthouse CI; WebPageTest on real devices.

**7.2 A test for every Tier 1 defect**
- **Plan:** one test per defect against the built artifact.
- **Audit:** 11, 9, 1.
- **Research:** MapLibre's render tests (expected images); deck.gl's render tests; Playwright visual
  comparisons.

**7.3 One release line** — **owner gate** (process)
- **Plan:** how the relay branches reach `main`, and how often (M16).
- **Audit:** 12, 11.
- **Research:** trunk-based development; release trains in Chrome and Firefox; feature flags;
  F-Droid's reproducible builds.

### Theme 8. The lines not to cross (a red team, run on every theme)

**Not an item: a standing gate.** One red-team agent per theme gets the theme's decision memos and
tries to show any of them crossing one of these lines:
- locating the people served;
- cameras, crime layers;
- trail history past the board;
- satellite;
- a third-party map server by default;
- an agent choosing routes or responders;
- a "you are here" on the public grid;
- a screenshot that leaks a teammate.

It runs as the **Public Face** and the **Protest Medic** as well as an engineer.

**Research for the red team:** ⚠ Strava's 2018 heatmap; ⚠ Citizen's 2021 bounty; ⚠ Life360's
location data sales; ⚠ AirTag stalking and Apple's later mitigations; ⚠ Nextdoor's 2016 profiling
redesign; ⚠ geofence warrants against location history.

---

## 6. Execution: phases, sizes and the pilot

> **Revision 2 replaces the phases below with §6R.** The stage table and run counts are kept for
> comparison, because the revision changes them.

### §6R. Execution after revision 2

| Phase | What | Runs (approx.) | Gate to the next |
|---|---|---|---|
| **0 — Instruments** | <ul><li>persona and adversary cards as files;</li><li>the M harness (deterministic checks over seeded state, across the environment matrix);</li><li>the W harness (a persona agent driving the built app at its card's throttling, with a pixel-only mode);</li><li>the results layout;</li><li>the decision log;</li><li>the cost ledger;</li><li>**calibration**: an A/A run and a known-bad run on today's watch map</li></ul> | 6–8 | A/A shows no difference; the known-bad variant loses in at least 90% of runs. **If not, W and X are cut back and the program says so** |
| **F — Fix lane** (from day one, continuous) | Tier 1 defects with tests against the built artifact and a root cause of each class; merge the branches' fixes; land through stage L | implementation, not research; 1 skeptic per fix | each fix deployed and checked on the Redmi |
| **1 — Foundations** | S2 and S3 first (D1), then S1, S5, S7, then S4 and S6 | about 60 (S2, S3: about 15 each; the rest about 6 each) | each foundation has a decision memo with acceptance tests |
| **2 — Pilot items** | 2.2 and 2.7 (D1), and 2.1 (D2, with the pitch sweep), on top of S1, S2, S5 and S6 | about 55 | cost per run and signal quality measured; the go or no-go for scaling |
| **R — Research sweep** (beside phases 1–2) | all 34 items and the 7 foundations, using the extraction template | 41–82 | sheets exist before each item's P1 |
| **3 — Themes** | in bet order, at each item's tier: the rest of Theme 2; Themes 1, 4, 3; Themes 5 and 6 after the owner sitting | about 250, if the pilot holds | each item has a fate; each *fixed* item has passed L |

**Total: about 420–480 runs, much as before, but now spent by tier.** D1 items and the foundations
take about half; D3 items take about a tenth. The fix lane and the foundations start returning
deployed changes in the first week, not after the research.

### Owner decision sittings

Owner gates are batched into one document per phase, never asked one at a time. Each gate states:
- the question;
- two or three options with their consequences;
- the evidence links;
- what the program does under each option.

**Expected gates:**
- **Phase 1:** S3's location-permission rule, and S7's inertia versus panel.md:457.
- **Phase 2:** the release line (7.3, M16).
- **Phase 3:**
  - 1.4, extracts beyond New York, with a monthly cost;
  - 3.7, routing;
  - 5.1, coordinates on added places;
  - B1's opening view;
  - C10's coarse-cell scheme.

Rulings go in the decision log with their date, and into CLAUDE.md or the relevant doc when they
change a rule.

### The decision log and the cost ledger

**Location:** both live in `docs/design/maps/`.

**The log:** one line per item or finding, holding:
- its fate;
- its date;
- its evidence;
- its landing commit and deployed build.

**The ledger:**
- runs and their size per phase, against a cap set at Phase 0;
- **a phase that reaches 80% of its cap stops and reports** before continuing.

### What the two machines do

**This machine:**
- the M harness;
- every device run (the Redmi, the A7 when attached);
- the cold-load and frame-time measurements;
- stage L's device check;
- the nightly device job, once the owner approves it as a relay job type (runner/protocol needs
  that go-ahead).

**The Dev session:** prototypes, foundation implementations and fixes on the release line.

**The relay:** carries jobs and notes between the two machines, as it does now.

### The original phases (revision 1, superseded)

**Agent runs, by stage**, where a run is one agent completing one task:

| Stage | Unit | Runs |
|---|---|---|
| G gate | 1 per theme | 8 |
| R research | 1–2 per item (scout and analyst, synthesist folded in) | 34–68 |
| T audit | 12 per theme plus 1 reconciler | 104 |
| P1 and P2 plans | 2 per item with an interface | about 50 |
| Proto | 1 per item with an interface (builder) | about 24 |
| AB personas | 5 per item with an interface, 3 seeds each run inside one agent, plus 1 judge | about 145 |
| V skeptics | 2 per decision memo | about 50 |
| Red team | 1 per theme | 8 |
| **Total** | | **about 420–470** |

**That is too much to start blind.** The phases are:

**Phase 0 — set-up (about 3 runs, and this machine).**
- Persona cards from §2 as files.
- A harness that lets a persona agent drive the built app through `seedDevice` at its card's
  throttling.
- The result layout on a program branch: `docs/design/maps/<item>/` holding `research.md`,
  `audit.md`, `plan.md`, `ab.md` and `decision.md`.
- The Redmi kept available for device runs.

**Phase 1 — the pilot: three items of Theme 2 (about 45 runs).**
- The items: 2.1 (3D streets), 2.2 (Distress pinned, edge arrows) and 2.7 (Distress framing).
  These are the console screen, the competitive bet, and the most safety-weighted.
- The runs:
  - G: 1
  - R: 3
  - T: 12 plus 1
  - P1: 3
  - Proto: 3
  - AB: 15 plus 3 judges
  - P2: 3
  - V: 6
  - red team: 1
- **The point of the pilot** is to measure the cost per run and the quality of the signal before
  committing to the other 31 items.

**Phase 2 — the research sweep for all 34 items (34–68 runs).** Inspiration informs everything,
needs no prototypes, and can run beside the pilot.

**Phase 3 — themes in the brainstorm's bet order**, with the AB depth adjusted to what the pilot
showed:
1. Theme 7 and the audit's Tier 1 fixes, which need only T and tests.
2. The rest of Theme 2.
3. Theme 1.
4. Theme 4.
5. Theme 3.
6. Themes 5 and 6, after the owner's rulings.

**Who does what.**
- **This machine (DevOps and devices):** the harness, the device runs on the Redmi and the A7,
  performance measurements, and the nightly check once approved.
- **The Dev session:** the prototypes and decision-memo implementations on program branches.
- **Every owner gate** arrives as one question with its evidence, never as a recommendation that has
  already been acted on.

**A stop rule.** If the pilot's persona runs disagree with their own ground truth more than they
agree, persona A/B is cut back to tasks only. The program continues on research, audits and tests,
and says so.
