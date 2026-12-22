# S2 and S3: perspective 03, interaction and gesture

**Written 2026-12-22.** One of twelve perspectives in the technical audit of foundations S2 (freshness
and dating) and S3 (position) ([`map-program-2026-12-22.md`](../../../map-program-2026-12-22.md) §3, §4A).

**This seat covers how a person reads freshness and position quality, and acts on it:**
- the words and states on every surface: blip, list, panel, Status, the watch's board;
- what a tap on an old or last-known blip says;
- how Follow and selection behave when the followed fix stops coming;
- how the location permission is attached to a person's act: sign-on, "Nearest first", sharing;
- that no wording marks anybody late or absent.

**Ref.** `origin/relay/integration` at `0e52c0bf` (2026-12-18), read-only in `~/relay-work/wt/program`.
Every file:line below is at that ref.

**Not re-reported.** These are being fixed on other branches: LF2, LF3, LF5, LF11, LC3, LC4, LC6, LF1,
LF7 and M7. They appear here only where this model says what their fix should fit into (§8).

**Conventions.**
- Every finding carries file:line, a measurement with its script, or a cited source.
- Each is marked **VERIFIED** or **LIKELY**.
- Nothing was built, run in a browser or run on a device.
- The spike is in `/private/tmp/claude-501/s/156788833184/scratchpad/audit-03/`. Its output is in
  Appendix A and its main script in Appendix B, because that folder will not last.

---

## 0. Three recommendations

1. **One reading, two clocks, one set of words, used by every surface.**
   - A single pure function, `reading(blip, now)`, returns the state and its words. The radar, the
     streets, the list, the panel, Status and the board all render it. None computes an age of its
     own.
   - It keeps **when the fix was taken** apart from **when this phone last heard from them**.
     - Today both are one number under one key, `Heard`.
     - That key means the fix's age on the watch and the receipt time on a peer's phone (I3-1).
     - The board's own "heard" row already disagrees with the map's for the same person (spike B2):
       *heard 20s ago* beside *HEARD 25 MIN AGO*.
   - The words attach to the fix or to this phone's hearing, never to the person: *fix 9 min old*,
     *nothing heard since 21:06*.
2. **Selection and Follow outlive the fix, and say what happened.**
   - A selected blip that leaves keeps its panel, with the cause as a fact: *Stood down 21:04*,
     *Stopped sharing 21:04*, *Nothing heard since 21:06*.
   - Follow on a fix that has stopped coming holds the camera still and says so: *Following · fix
     6 min old*.
   - Follow never moves the radar's hub off you.
   - Today all of this vanishes silently. The follow stays armed out of sight, and the camera snaps
     back when the person reappears (I3-4, I3-5).
3. **Dating fixes honestly needs two companions, or it makes still people look gone.**
   - **The still beat gets a fresh fix before it sends.** W3C lets a watch call back only "for a
     significant change of geographic position". A phone that has stopped calling back then sends
     its last fix every four minutes, dated when it was taken. The spike puts such a sharer hollow
     for **83% of a 30-minute stretch**, from 300 s on (I3-10, LIKELY: it depends on the platform).
   - **Aging is measured against the person's own cadence**, not a fixed 60 s. A still sharer on
     the four-minute beat reads "aging" **74% of the time** under today's line (spike C1). That is
     the visual noise that teaches a watch to ignore aging.

---

## 1. Findings from this seat

These are new: not in the audit, or not at this resolution. The state-by-surface table they rest on
is spike A (Appendix A). All 68 of its probes were found and checked against the code.

| ID | Finding | Where | Mark |
|---|---|---|---|
| **I3-1** | **Two clocks under one key.** On the watch, the map panel's `Heard` shows the age of the fix, from `position_at`. The board row's "heard" is `last_contact`. On an operator's phone, `Heard` is the receipt of the presence event. Spike B2 shows one person's board row reading *heard 20s ago* while the map panel reads *HEARD 7 MIN AGO*. | `blips.ts:84`, `blips.ts:147`, map `+page.svelte:435-437`, `floor.ts:28` | VERIFIED |
| **I3-2** | **Age is invisible on both map views.** The radar label and its `aria-label` carry the callsign and team only. So does the streets label. "Aging" is drawn only as 0.7 opacity. Age is printed only in the list and in the panel after a tap. | `Radar.svelte:81, 92, 113`; `streets.ts:252, 340`; map `+page.svelte:462` | VERIFIED |
| **I3-3** | **A Distress is not in text on the accessible path.** The list row's button is the callsign alone, and a Distress shows only as a border colour. The radar's `aria-label` omits the state. Streets features on the canvas cannot be focused. So a person not using sight learns who is in Distress only by selecting each name. | map `+page.svelte:458-459, 490`; `Radar.svelte:81` | VERIFIED in code; the TalkBack effect is LIKELY (no screen-reader run) |
| **I3-4** | **Selection and Follow vanish silently when a blip leaves.** The causes are stand-down, stopping sharing, and leaving presence. In each case: <ul><li>`chosen` becomes null, so the panel and its Follow button go;</li><li>`following` stays set, out of sight;</li><li>`centre` falls back to you, or to the middle, so the radar's hub jumps;</li><li>when the person is heard again, the camera snaps back to them.</li></ul> | map `+page.svelte:89, 92, 95, 225-227, 424-453` | VERIFIED |
| **I3-5** | **Follow on the radar moves the hub off you.** `centre` puts `followed` first. The radar then measures its rings, its *go* line and its distance labels from the followed person. A person who follows a teammate sees rings that no longer mean *from me*. | map `+page.svelte:92`; `Radar.svelte:31, 36-44, 57-62` | VERIFIED |
| **I3-6** | **Acts on a fix of any age carry no age in their own words.** Distance, the compass point, and the Directions hand-off to Google, Apple or OSM are offered unqualified for a fix 25 minutes old. Only the separate `Heard` slot says how old it is. | map `+page.svelte:428-433, 449-451` | VERIFIED |
| **I3-7** | **Panel slots appear only sometimes.** Team, Now, Distance and Way render conditionally. A Distress inserts the Now row above Follow and Directions, moving them under the thumb. This breaks panel.md rule 4, which requires fixed slots. | map `+page.svelte:426-434`; `docs/design/panel.md:80-82` | VERIFIED |
| **I3-8** | **One state, three phrasings, four surfaces.** <ul><li>*past their time*: map `+page.svelte:104`, `InternalMission.svelte:261, 338`;</li><li>*is past the time they gave*: Status `+page.svelte:327`;</li><li>*due back 20 min ago* and *check-in due 20 min ago*: `floor.ts:20-21`.</li></ul>The radar and the streets show it by colour only. Only the board holds a test that forbids verdict words. | `Radar.svelte:109`, `streets.ts:247`, `floor.test.ts:26`; spike D | VERIFIED |
| **I3-9** | **Four staleness rules, with different words.** <ul><li>Blips age at 60 s and go hollow at 300 s.</li><li>Presence drops a peer at 180 s.</li><li>"Nearest" counts a fix for 300 s.</li><li>The team panel calls a fix stale after one check-in interval, worded *N min old · stale, call first*.</li></ul> S2 absorbs the 180 against 300 mismatch already. The team-interval rule and its wording are a fifth reading of the same idea. | `blips.ts:48-50`, `presence.svelte.ts:29, 38`, `floor.ts:93`, `last-known.ts:181-186`, `InternalMission.svelte:344` | VERIFIED |
| **I3-10** | **Honest fix dating can hollow out still sharers.** The session re-sends `position.current`, whose `at` is the last time the phone called back. The board dates by `min(fix.at, said)`. W3C lets a watch call back only on a significant change. Where a still phone stops calling back, the watch draws it hollow from 300 s, and for 83% of 30 minutes. Even with a fresh fix on every beat, the fixed 60 s line keeps a four-minute-beat sharer "aging" 74% of the time, coarse sharers today included. | `session.svelte.ts:294, 397-413`, `position.svelte.ts:145-146`, `board.svelte.ts:1504`; spike C1; W3C Geolocation §6.5 | Simulation VERIFIED given its premise; whether a phone stops calling back is LIKELY, and is a device measurement (§5) |
| **I3-11** | **An exact share reads "exact" for any fix up to 500 m wide.** `gridFor('exact', accuracy)` returns 0 for any accuracy up to 500 m. So `within()` prints *exact* and no ring is drawn for a 300 m fix. W3C defines `accuracy` as a 68% (one sigma) radius, so even a true accuracy ring is "about", not "within". | `position.svelte.ts:50-53`, `fix.ts:27`, `Radar.svelte:85`, `streets.ts:355`; spike C3 | VERIFIED |
| **I3-12** | **Hysteresis past 100 m makes "within 500 m" false.** A 500 m cell drawn at its centre with a 500 m ring covers the true point only while the hysteresis margin is 100 m or less. At 125 m the farthest point is 530 m away. | spike C4 (geometry) | VERIFIED |
| **I3-13** | **Sharing can stop mid-patrol but not start.** `setPrecision` is called only at sign-on, at join, and by Stop sharing. "Stop sharing where I am" is one tap on Status. Sharing again needs a stand-down and a fresh sign-on. | `sign-on/+page.svelte:65`, `join/+page.svelte:108`, `session.svelte.ts:1027`, Status `+page.svelte:827` | VERIFIED |
| **I3-14** | **The pre-ask is inconsistent, and blind to permission state.** <ul><li>Join says *your phone will ask… Choose **Allow***, even beside *Join without sharing*.</li><li>Sign-on says nothing about the system dialog that follows the press.</li><li>No code reads the permission state: there is no `navigator.permissions` anywhere in `web/src`.</li><li>`resume()` restarts GPS on any screen's mount, so a phone whose one-time grant lapsed can be prompted on mount with nothing on screen saying why (LIKELY).</li></ul> | `join/+page.svelte:187`, `sign-on/+page.svelte:200-206`, `session.svelte.ts:721`; grep | VERIFIED; the one-time-grant path is LIKELY |
| **I3-15** | **Distance and Way need sharing on.** `me` exists only when `position.current` does, and position runs only when sharing is chosen. An operator who chose *Off* gets no distance and no arrow to their own destination. Privacy costs them navigation, which the landing page's own rule forbids in kind: *picking by hand must not buy less than allowing location*. | map `+page.svelte:88, 98, 428`; `blips.ts:133`; `position.svelte.ts:131-133`; `routes/+page.svelte:269-271` | VERIFIED |
| **I3-16** | **No test renders any freshness state.** There are 0 `data-fresh` assertions in `web/e2e/`. The one unit test is titled "three minutes" and asserts 300 s. | `map.test.ts:53-57`; grep of `e2e/` | VERIFIED |

Spike C2 adds a smaller point (VERIFIED by simulation). A peer heard every 60 s sits on the 60 s
aging line, so 6% of minutes contain a 5 s flicker to "aging". The line is set to the heartbeat
itself.

---

## 2. The best approach

### 2.1 The reading: one state table for the grid, streets, radar and board

**Inputs**, per blip, all on this phone's clock (S2 bounds them):

| Input | What it is |
|---|---|
| `fixAt` | When the phone took the fix, never later than it was said (S2) |
| `heardAt` | When this phone last heard anything from them: <ul><li>on the watch, `last_contact`;</li><li>on a peer's phone, receipt of their presence;</li><li>for a Distress from somebody not on the board, its arrival.</li></ul> |
| `cadence` | Seconds their phone means to wait before its next fix: <ul><li>declared by the sender, if P8 agrees to a small field;</li><li>otherwise observed, as the gap between their last two fixes, clamped to 15–240 s.</li></ul> |
| `accuracy_m` | The fix's own 68% radius (S3); for a coarse share, the cell's. |

**States.** One enum. Thresholds are exported once and imported by every surface.

| State | When | Notes |
|---|---|---|
| `live` | fix age ≤ `cadence` + 30 s | |
| `aging` | from there to 300 s | |
| `old` | fix age ≥ 300 s, and heard within 300 s | The phone is talking, and its fix is not new. |
| `last-known` | fix age ≥ 300 s, and nothing heard for 300 s | <ul><li>**On the watch:** until stand-down or the board drops them.</li><li>**On a peer's phone:** an owner question (§6).</li></ul> |
| `none` | sharing chosen, no fix (self only: refused, or no fix) | Blank reads unknown (invariant 7). |
| `place` | no clock | |

**The single number is 300 s**, which map.md already decided as the time to hollow. The 60 s aging
line goes. With `cadence` taken from the gap between fixes, a still sharer on the four-minute beat
reads `live` throughout; a walker sharing exactly reads `aging` after 45 s of quiet. The spike's
measurements set the slack: C1 for the four-minute sharer, C2 for the heartbeat.

**What it must never do.**
- Change a board row's status.
- Change its order.
- Change the tone of a person's name.
- Page, nudge or sort anyone.

Freshness is a property of the fix and of this phone's hearing (invariant 3). A property test holds
this: `reading()` has no output that the board's ordering reads.

### 2.2 The words, per state and surface (the copy deck)

Readouts are five words or fewer (panel.md rule 2). An age under two hours is relative, from `ago()`.
A `last-known` time is a clock time: it does not tick, and it reads the same to two people.

| State | Mark (shape first) | Second label line (radar, streets) | List row | Panel `Fix` | Panel `Heard` |
|---|---|---|---|---|---|
| live | filled | — | `40s` | `40S OLD`, sub *about 30 m* | `20S AGO` |
| aging | filled, thin outer ring | — (mark only, so labels don't pile up) | `fix 3 min old` | `3 MIN OLD` | `20S AGO` |
| old | hollow | `fix 9 min` | `fix 9 min old · heard 20s ago` | `9 MIN OLD`, tone warn, sub *call first* | `20S AGO` |
| last-known | hollow, dashed | `since 21:04` | `last fix 21:04 · nothing heard since 21:06` | `SINCE 21:04`, tone cold | `SINCE 21:06`, tone cold |
| none (self) | none | — | `You · no fix` / `You · refused` | `NO FIX`, sub *weak signal or indoors* / `REFUSED`, sub *this phone's setting* | — |
| place | square | — | name | `PLACE ON RECORD` | — |

- **Distress at any fix age.** The alarm ring, the mark at its fix state, and **the age always
  printed**. Where somebody was nine minutes ago is the most important point on the map.
- **Past the time they gave.** The board's fact form on every surface: *due back 20 min ago*. Two
  versions exist today, the map's *past their time* and Status's *is past the time they gave*.
  Picking one is the owner's (§6); the lexicon test then holds it.
- **Accessible names.** Radar `aria-label`s and list rows carry the same words: `Raven, Midtown
  team, Distress, fix 2 min old`. This is I3-3's fix.
- **The lexicon.** Never *late, overdue, missing, absent, gone, lost, offline, AWOL, no-show,
  inactive, disappeared* or *silent* about a person, and never *stale* except attached to a fix.
  - **Today's state** (spike D): the visible hits are the overdue phrasings in I3-8, plus the
    team panel's *stale, call first*, which is attached to *Last position*. That one is correct.
  - The rest are app-offline strings and identifiers. None marks a person absent today.

### 2.3 What a tap on an old or last-known blip says

**The panel has fixed slots** (I3-7), always in this order, with `—` when a slot does not apply:
**Now · Fix · Heard · Distance · Way · Team**.

| Slot | Example for Raven, fix 12 min old, heard 40 s ago |
|---|---|
| Now | `—`, or `DISTRESS`, or `DUE BACK 20 MIN AGO` |
| Fix | `12 MIN OLD` · *within 500 m · call first* |
| Heard | `40S AGO` |
| Distance | `350 M` · *NE, to where they were* |
| Way | the arrow, with *to where they were* beside it while the fix is `old` or `last-known` |
| Team | `MIDTOWN` |

**The rail** (I3-6):
- *Follow* becomes *Centre on last fix* for `last-known`, since nothing will move.
- Each Directions link reads *Google Maps · last fix* once the fix is `old`. The hand-off itself is
  unchanged: tapped, no referrer, no name.

### 2.4 Selection and Follow when the fix stops coming

**Selection** is a held id that outlives the blip.
- **Ways out:** tap empty map (a click on the streets with no blip under it, or the radar's
  background), Esc, or *Close* on the panel. This folds in LC10's missing deselect.
- **A selected blip that leaves keeps its panel**, frozen at the last reading. `Now` states the
  cause in fact form, from the signal that caused it:
  - *Stood down 21:04*, from the stood-down signal;
  - *Stopped sharing 21:04*, from a restated sign-on with no fix;
  - *Nothing heard since 21:06*, on a peer's phone.
- **The mark leaves the map.** The camera does not move.

**Follow** is the viewer's own act (invariant 8). Nothing auto-follows anybody.
- **While `live` or `aging`**, the camera moves only when the followed fix moved more than
  `max(accuracy_m, 8 px at this zoom)`, and no gesture is in progress. S7 owns the gesture pause and
  its numbers; this seat owns only that a stale fix never moves the camera.
- **While `old`**, the camera holds. The control reads *Following · fix 6 min old*.
  - A newer fix resumes it.
  - If that fix is off screen, an edge arrow says *Raven · 400 m NE* rather than yanking the camera.
- **When the followed blip leaves**, Follow ends with the selection's cause line. The camera stays,
  and is never handed to someone else.
- **The radar.** The hub is always you on an operator's phone. On the watch it is the frame M7's fix
  chooses. Follow draws the selected person's line and does not re-hub (I3-5). A person-centred
  radar, if wanted, is an explicit *Rings from Raven*, labelled on the radar: S1's call.

### 2.5 The location permission, attached to a person's act (S3)

**Acts that may raise the system dialog. Nothing else may.**

| Act | Where | Status |
|---|---|---|
| Sign on with *Roughly* or *Exactly* | `sign-on/+page.svelte:200` | exists; the GPS start is inside the submit, before any await (`session.svelte.ts:672`) |
| Join and share | `join/+page.svelte:189` | exists |
| **Share where I am**, while out, with the same three choices | Status Position slot | **new** (I3-13) |
| Nearest first | `directory/[region]/+page.svelte:596` | exists |
| Which Sector | `LookupScreen.svelte:103` | exists |
| **Which way**, on the live map, for somebody not sharing | map | **new** (I3-15). A fix that stays on this phone, labelled *on this phone only, not shared*. Gives Distance and Way to their destination |
| **Near me**, on the landing page | `routes/+page.svelte` | **new**, one-shot. With LC6's fix, a visitor who never granted needs an act to be placed at all. About 150 B against the console's 1.5 kB of headroom |

**The pre-ask.** One line under the act, shown when the state is `prompt` or unknown: *Your phone
asks for its location next.*
- Never *Choose Allow*. Android's own guidance says people "should not feel pressured to change
  their mind".
- When the state is `denied`, the act stays enabled. Its result slot says once what happened, as
  the directory already does: *No location given, so the order is unchanged.*
- No settings link argues the point. Status's *Refused* sub stays as information.

**Resume.** When `resume()` restarts sharing on a screen's mount and the phone asks, the Position
slot reads *Asking this phone*, sub *you chose to share at sign-on*.

**Reading the state.** Use `navigator.permissions.query({ name: 'geolocation' })` where it exists,
to choose the pre-ask's words, never to skip the act. In the Android WebView it may not reflect the
app's permission; P4 measures that.

### 2.6 Position quality in words (S3)

- **Exact shares carry their accuracy.** `precision_m` for an exact share is the phone's accuracy,
  rounded up to a band: 10, 25, 50, 100 or 250 m. P7 decides whether bands are coarse enough not to
  fingerprint a device.
  - Readers see *about 40 m* and a ring of that radius, never the word *exact* (I3-11).
  - The sign-on choice keeps its name, *Exactly*, which means "not rounded".
- **Coarse cells.** *within 500 m* stays true if the hysteresis margin is at most 100 m (I3-12). A
  wider margin must raise `precision_m` to `√2 · (250 + h)`, rounded up to 50 m.
- **Your own mark** is drawn from the raw fix with its accuracy ring (LF6's direction).
  - **While sharing roughly, a hatched square shows the cell the watch and peers actually have**,
    labelled *what they see*.
  - So the disclosure is on screen while it is happening, which is invariant 9 pointed at oneself.
  - It costs one GeoJSON polygon and draws nothing that is not already sent.

### Rejected: fix the clocks underneath and keep one age per blip

This is the fix lane's natural direction. It fails at I3-1: once fixes are dated honestly, the fix's
age and the time somebody was last heard diverge on every check-in pressed indoors.

One number under `Heard` then lies one way or the other. If it is the fix's age, a person heard a
moment ago looks long unheard, which edges toward marking them absent. If it is the receipt, a
25-minute-old position reads as new. Spike B2 shows the divergence already exists between the
board and the map.

### Rejected: continuous decay (opacity, or a ring that drains as the fix ages)

The audit's C5 suggests *a ring that empties as the fix ages*. Three reasons against:
- **It reads as a deadline on a person.** `Elapsed.svelte:9-12` gives the reason a draining bar is
  banned for a Distress: *a bar that empties says the signal resolves itself*. A fix getting older
  is not a window anybody failed to meet.
- **It fails contrast.** Low opacity cannot hold WCAG 1.4.11's 3:1 non-text contrast, which the
  audit already finds broken (G20).
- **It cannot be read.** Not at a glance, and not by a screen reader.

Discrete shapes (filled, hollow, dashed) with printed ages pass panel.md's motion test, because
they are static and true.

---

## 3. Risks

### R: robustness
- **R1. Honest dating without the still-beat fix hollows still sharers.**
  - Spike C1: 83% hollow from 300 s, where the platform stops calling back.
  - S2 must land dating, re-acquiring the fix, and cadence-relative aging together. Dating alone
    makes still people look gone.
  - Perspective 12 measures a still exact phone in a city sending 240 fixes an hour today. That
    says wander keeps the phone calling back outdoors. The exposed case is indoors, on network
    location, where it is LIKELY that the callbacks stop.
- **R2. One reading function is one point of wrong words.** Mitigated by a table test over every age
  from 0 to 3,600 s in 5 s steps, against every surface adapter, so no surface can drift.
- **R3. Second label lines pile up.** The streets draw labels with `text-allow-overlap: true`
  (`streets.ts:259`), so they overlap. Captions are limited to `old`, `last-known`, Distress and the
  selected blip.
- **R4. A held selection can show a frozen panel for a long time.** Bounded: its `Now` line names
  the cause and the time, and any new selection or deselect replaces it.

### E: error handling and reporting
- **E1. A refusal after the act** is said in the act's own result slot, once. It is never moved to a
  banner and never repeated on the next screen.
- **E2. The Android app may have no location permission in its manifest at all.** The integration
  manifest declares only INTERNET and CAMERA. Then *Refused · check this phone's location permission*
  blames a setting the person cannot change (LIKELY; P4 owns it).
- **E3. A watch that times out** (60 s) reads *No fix* on Status. The map's self row must read the
  same word from the same state, not omit the blip (LC3's model).

### X: edge cases
- **X1. A sender's clock ahead of this one.** Ages clamp at 0, as `ago` already does.
- **X2. A Distress whose fix is old** keeps the alarm ring over a hollow mark, with its age printed.
  The ask list already dates a Distress's fix by `w.before ?? w.at` (watch `+page.svelte:308`).
  LF5's fixer should take the same date, so the two surfaces agree.
- **X3. `last-known` on a peer's phone** keeps "where you were". That rule was bent for the watch's
  trail alone. Owner question, §6.
- **X4. A board narrowed by team** has no effect on freshness. A Distress and anybody past their
  time stay on it (`floor.ts:62-64`).
- **X5. `ago(60…119)`** prints *60s… 119s*. Under 120 s that is fine. A `last-known` time switches
  to a clock time, so a two-hour age never reads *2 h*.
- **X6. The mission-area *Drop a point* uses the map's middle** (`streets.ts:376-378`), not your fix.
  It is unaffected by S3's raw fix. Keep it that way: a dropped point must never carry the raw fix
  by accident.
- **X7. The team panel's interval rule** (I3-9) becomes the same `reading()`, with the team's
  `cadence` as the expected gap. Its words become the deck's.

---

## 4. Cost

| Line | Cost | Mark |
|---|---|---|
| Code, `reading.ts` and its words | About 1.5 kB minified (about 0.6 kB gzipped), in the terminal's chunk. It replaces `ageOf`, `stateWord` and parts of `floor.ts`, so the net is smaller. To be measured by `budget.mjs` on the built artifact | LIKELY |
| Code, map panel slots, selection and follow rules | About 1 kB in the map route, paid on opening the map | LIKELY |
| Code, landing *Near me* | About 150 B against the root console's 1.5 kB headroom (58.5 of 60 kB, CLAUDE.md). It must be measured before it lands | LIKELY |
| Data | Optional: a `cadence` field on position events, about 10 B each. Zero if cadence is observed | VERIFIED (arithmetic) |
| Floor device time | Nothing per frame: the states are computed on the existing 5 s tick | LIKELY |
| Battery | The still beat's `getCurrentPosition` is one extra fix request every 240 s, only when no callback came during the beat. While a high-accuracy watch runs, GPS is already on. P4 measures this on the Redmi | LIKELY |
| Hosting | 0 | VERIFIED |

---

## 5. The measurement that will prove it

1. **`e2e/freshness-words.spec.ts`**, against the built artifact, using the audit's seeded watch
   board:
   - operators with fix ages 20, 90 and 400 s, crossed with heard ages 20 and 400 s;
   - a Distress from somebody not on the board, with a fix 120 s old.
   - **Assert** that for each the same state shows on the radar's `data-fresh` and `aria-label`, the
     streets feature's `fresh` and label, the list row, the panel's `Fix` and `Heard`, and the board
     pin.
   - **Assert** that `document.body.innerText` on `/terminal/map/`, `/terminal/` and
     `/terminal/watch/` matches none of the lexicon.
2. **Follow and selection**, in the same file with `page.clock`:
   - Follow Raven, advance past 300 s, and assert the map's centre is unchanged across six ticks and
     the control reads *Following · fix N min old*.
   - Stand Raven down. Assert the centre is unchanged to within 1 px and the panel's `Now` reads
     *Stood down*.
   - On the radar, assert the hub is self while following.
3. **The permission ask:**
   - An init script wraps `navigator.geolocation` with counters.
   - Visiting `/`, `/terminal/`, `/terminal/map/`, and signing on with *Off*, must make 0 calls.
   - Signing on with *Roughly* must make 1 call, after the click. *Nearest first* likewise.
   - **On the APK:** `adb shell dumpsys package <id>` before and after a cold launch. The location
     permission's flags must gain no `USER_SET`: a launch prompt spends one of the two refusals
     Android allows (cited below).
4. **The still sharer**, as a unit test with a fake geolocation that never calls back while still.
   After 30 minutes, the watch's reading of that operator stays `live` once the still beat
   re-acquires.
   - **On the Redmi** (P4 and P8): count `watchPosition` callbacks a minute for a phone left still
     for ten minutes, outdoors and indoors. This settles I3-10's premise.
5. **Spike A, turned into a guard.**
   - A unit test greps the map, Status and watch surfaces for `ago(` applied to `.at`, `position_at`
     or `heard` outside `reading.ts`. The count must be 0.
   - This is the "one implementation, not a second drifting in a component" rule the board already
     states (`Board.svelte:17-18`).

---

## 6. Doctrine notes

**The invariants.**
- **Invariant 3.** Freshness never feeds escalation, ordering, nudges or the tone of a name. The
  words attach to a fix or to this phone's hearing.
  - *Not heard isn't the same as home* (Status `+page.svelte:1122`) is the model sentence.
  - The board's test forbidding verdict words (`floor.test.ts:26`) is extended to every surface by
    measurement 1.
- **Invariant 7.**
  - The 300 s line keeps its meaning.
  - *Stale reads "call first"* becomes the `old` state's sub-line.
  - Blank reads unknown: your own *No fix* is a row, not an absence.
- **Invariant 8.** Follow and selection are the viewer's acts. M7's frame on open is framing, not
  following, and nothing selects a person for the viewer.
- **Invariant 9.** The pre-ask comes before the dialog, and the *what they see* cell is shown while
  sharing: both are a state visible before and during commitment.
- **Invariant 1.** Nothing here adds anybody. `last-known` on the watch is in page memory, as the
  board is. The team panel's last-known is already Wipeable and sealed.

**Owner questions. Two, each one line with its evidence.**
1. **Peers' last-known positions.** `presence.svelte.ts` holds *a peer holds where you are and never
   where you were*. map.md §9 records the owner bending that **for the watch alone**. The audit
   suggests keeping a peer's last-known mark *until the watch closes*. On an operator's phone that
   is a second bend.
   - **Recommendation:** no. Keep the rule. The mark goes at the end of the presence window, and
     the name stays on Status as *nothing heard since 21:06*.
   - The owner may decide otherwise. A dead phone's last position matters most to a buddy.
2. **One word for past their time.** *Due back 20 min ago*, which is `floor.ts`'s fact form, or *past
   their time*. Board.svelte calls the second a nudge and *overdue* a verdict. Whichever is chosen,
   the lexicon test holds it on every surface.

**The decided record.**
- map.md §9 says *hollow once nothing has been heard for three minutes*. Its own code says 300 s, and
  S2 absorbs that mismatch. This deck uses **300 s** and **fix age**, and §9's sentence is rewritten
  to match.
- map.md D3 (2026-10-18), *places on public record are points, at the precision their source
  earned*, is the same principle that drives I3-11 for people.
- **Panel.md rules:**
  - rule 2 (five words): the deck's readouts all fit;
  - rule 4 (fixed slots): I3-7;
  - rule 7 (overdue is amber and rises, never alarms): kept;
  - rule 9 and the motion test: the reasons continuous decay is rejected.

**Anti-inspiration, cited.** Google Maps' location sharing shows recipients your "Battery status"
and says "shared info may also include where you've recently been". Doctrine forbids both here:
Status `+page.svelte:844-849` explains why a battery level is never published, and position is
"never a track".

---

## 7. Confidence

- **High** on the state-by-surface facts. All 68 probes were found and checked against the code
  (spike A), and the word outputs come from the real functions (spike B).
- **High** that two clocks are needed (I3-1): it is in the code today.
- **Medium** on cadence-relative aging and its 30 s slack. It is a design choice. Instrument M
  should test it against the fixed line with persona agents on the watch.
- **Low to medium** on whether a still phone stops calling back. The spec allows it; only a device
  measurement settles it. The recommendation to re-acquire on the still beat costs little either
  way.
- **Medium** on how the permission API behaves in the Android WebView, which is P4's to measure.

---

## 8. How the fixes in flight fit this model

| Fix | Fits as |
|---|---|
| LF3 (stale invisible on streets) | `old` and `last-known` are hollow and dashed with a stroke of at least 2 px, the shapes in §2.2, not tone alone |
| LC4 (peers drop at 180 s) | The presence window becomes 300 s. `old` shows between; on a peer's phone the mark goes at 300 s unless the owner rules otherwise (§6) |
| LC3 (self always "0s ago") | Self has a `Fix` slot with its real age, and `none` with *No fix* or *Refused*. `Heard` is `—` for self |
| LF5 (off-board Distress `at: null`) | `fixAt` is `w.before ?? w.at`, as the ask list does. `heardAt` is the Distress's arrival. Never `place` |
| LF11 (replayed presence read as fresh) | `heardAt` for a replay is its `created_at`, bounded by receipt, so a replay can never make a fix `live` |
| LC6 (location asked on landing) | Gate on `granted`, plus the *Near me* act of §2.5. Without the act, a never-granted visitor is never placed |
| M7 (Distress off screen) | The frame on open honours `last-known` Distress fixes too, and the radar's hub on the watch is that frame |
| LF2, LF1, LF7 | No interaction with this model |

---

## Sources

| Source | What it supports | Read |
|---|---|---|
| W3C, *Geolocation* (CRD, 22 Dec 2026), https://www.w3.org/TR/geolocation/: §6.5 *"Wait for a significant change of geographic position"* and *"What constitutes a significant change … is left to the implementation"*; §8.2 `timestamp` *"the time when the geographic position of the device was acquired"*; §6.6 `accuracy` *"the 68% confidence level in meters (1 standard deviation)"* | I3-10, I3-11 | 2026-12-22 |
| Android Developers, *Request runtime permissions*, https://developer.android.com/training/permissions/requesting: *"Ask for a permission in context, when the user starts to interact with the feature that requires it"*; *"if the user taps Deny … more than once … considered a permanent denial. It is very important to only prompt users for permissions when they need access to a specific feature"*; *"they should not feel pressured to change their mind"* | §2.5, measurement 3, I3-14 | 2026-12-22 |
| PyTAK documentation, *Examples*, https://pytak.readthedocs.io/en/stable/examples/: Cursor on Target events set `stale` by the sender, e.g. `stale=pytak.cot_time(60)`, *"time difference in seconds from 'start' when stale initiates"* | Precedent for the sender declaring its cadence (`cadence`, §2.1). A secondary source; MITRE's primary PDF refused the fetch (403) | 2026-12-22 |
| Google Maps Help, *Share your real-time location with others*, https://support.google.com/maps/answer/7326816: *"Battery status"*, *"Shared info may also include where you've recently been"* | Anti-inspiration (§6) | 2026-12-22 |

---

## Appendix A: spike output (`state-table.md`)

Run from the spike folder:

```
NAVCOM_ROOT=~/relay-work/wt/program node --no-warnings --experimental-strip-types --import ./register.mjs state-table.mjs
```

It runs on Node 22.23, reads the branch only, and builds nothing.

### A. Where each state is shown today, and its exact words (68 probes, 0 missing, all VERIFIED)

| state | surface | where | words / rule on that line |
|---|---|---|---|
| fresh | radar mark | `Radar.svelte:89` | `<circle class="mark" r={b.kind === 'self' ? 2.6 : 3.4} />` |
| aging | radar mark | `Radar.svelte:113` | `opacity: 0.7` |
| stale | radar mark | `Radar.svelte:114`, `:115` | `fill: var(--t-ground)`; `opacity: 0.6` |
| any | radar aria-label | `Radar.svelte:81` | `${b.label}${b.team ? …}` (no age, no state) |
| any | radar label text | `Radar.svelte:92` | `{b.label}` + team initials |
| aging | streets paint | `streets.ts:252` | `'circle-opacity': … 'aging'], 0.7` |
| stale | streets paint | `streets.ts:243` | `'stale'], ground` |
| any | streets label | `streets.ts:340` | `` text: `${b.label}${teams(b.team)}` `` (no age) |
| any | map list row | map `+page.svelte:459`, `:462` | `{b.label}` button; `{ageOf(b)}` → *40s ago* |
| any | map list state | map `+page.svelte:458`, `:490` | `data-state`; Distress only by `border-color` |
| fresh/aging/stale | map panel | map `+page.svelte:435-439` | key `Heard`; value `ageOf(chosen) ?? 'a place on record'`; tone warn at stale; sub `within ${distance(precision_m)}` |
| overdue | map panel Now | map `+page.svelte:104` | *past their time* |
| any | Distance, Directions, Follow | map `+page.svelte:429`, `:450`, `:445` | unqualified by age; *Follow* / *Stop following* |
| gone | selection, follow, centre | map `+page.svelte:95`, `:89`, `:92`, `:226` | `?? null`; `followed ?? me ?? middle(blips) ?? areaMiddle`; `streets.centre(followed)` |
| none | map empty | map `+page.svelte:341` | *Nobody to show* |
| self / peer / watch / off-board Distress | blip clock | `blips.ts:134`, `:147`, `:84`, `:101` | `at: now`; `at: p.heard`; `at: e.position_at`; `at: null` |
| thresholds | | `blips.ts:48`, `:50`; `presence.svelte.ts:38`; `floor.ts:93`; `last-known.ts:186`; `Radar.svelte:8` | 300; 60; 3 × 60 s; 300; one check-in interval; doc *three minutes* |
| peer out / unheard | Status peers | Status `+page.svelte:327`, `:334`, `:344`, `:1122` | *is past the time they gave* / *is out*; *Map · within 500 m · 2 min ago*; *nothing heard*; *Not heard isn't the same as home.* |
| self | Status Position | Status `+page.svelte:819-823`, `:831`, `:835` | *Sharing · about 500m · watch and peers only* (or *exactly*); *Refused · check this phone's location permission*; *No fix · weak signal or indoors — not a permission problem* |
| out | watch floor | `floor.ts:20`, `:21`, `:28`, `:34` | *due back 20 min ago*; *check-in due 20 min ago*; *heard 20s ago*; *Map · exact · 7 min ago* |
| ask | watch ask list | watch `+page.svelte:968`, `:308` | `coords · within · fixAge`; dated `w.before ?? w.at` |
| team | team panel | `InternalMission.svelte:334`, `:338`, `:342`, `:344` | *Not heard on this laptop*; *past their time (due 21:04)*; *Last position: unknown.*; *Last position: 9 min old, … · stale, call first* |
| precision | words | `fix.ts:27`; `position.svelte.ts:51`; sign-on `:203-204` | *within N m* or *exact*; exact grid 0 up to 500 m; *Roughly — about 500m*, *Exactly* |
| ask | location | sign-on `:206`; `session.svelte.ts:571`; landing `:445`, `:822`; directory `:597`, `:600`; lookup `:103`, `:105` | *Only your watch and paired peers see it.*; `position.start()`; `locateOnce()` on mount; *Pick a region*; *Nearest first*; *No location given, so the order is unchanged.*; *Asking this phone · rounded to 500 m, and never sent*; *Not known* |

### B. A peer heard N seconds ago, on an operator's phone (real functions)

The presence window is 180 s, `BLIP_AGING_SECONDS` 60 and `BLIP_STALE_SECONDS` 300.

| heard N s ago | on the map? | state | list | panel Heard | Status peers row |
|---|---|---|---|---|---|
| 0 | yes | fresh | 0s ago | 0S AGO | is out · Map · within 500 m · 0s ago |
| 59 | yes | fresh | 59s ago | 59S AGO | is out · … · 59s ago |
| 60 | yes | aging | 60s ago | 60S AGO | is out · … · 60s ago |
| 180 | yes | aging | 3 min ago | 3 MIN AGO | is out · … · 3 min ago |
| 181 | **no (dropped)** | — | — | — | unknown · nothing heard |
| 300 to 1800 | no | — | — | — | unknown · nothing heard |

So on an operator's phone the `stale` state is unreachable today.

### B2. The watch: one person heard 20 s ago, whose last fix is N s old

| fix age | board row detail | board pin | map panel `Heard` | map state |
|---|---|---|---|---|
| 20 s | heard 20s ago | Map · exact · 20s ago | 20S AGO | fresh |
| 90 s | heard 20s ago | Map · exact · 90s ago | 90S AGO | aging |
| 400 s | heard 20s ago | Map · exact · 7 min ago | **7 MIN AGO** | stale |
| 1500 s | heard 20s ago | Map · exact · 25 min ago | **25 MIN AGO** | stale |

### B3. Inputs to the model (known defects LC3 and LF5)
- An own fix taken 900 s ago reads *0s ago*, in state `fresh`.
- A Distress from somebody not on the board has `at = null`, reads *a place on record*, in state
  `fresh`.

### C1. A still sharer with fixes dated by when they were taken

The constants: `FIX_STILL_SECONDS` 240, `FIX_MOVING_SECONDS` 15, `FIX_EVERY_SECONDS` 60. Each row
covers 30 minutes.

| case | fresh | aging | stale (hollow) | first hollow |
|---|---|---|---|---|
| the phone calls back only on change (no re-acquire) | 3% | 13% | **83%** | 300 s |
| the still beat re-acquires a fix before it sends | 26% | **74%** | 0% | never |

### C2. Peers on the aging line

2,000 simulated runs of 10 minutes each: heartbeats every 60 s plus 0–1.5 s of drift, delivery in
0.2–3 s, a 5 s tick. **0.5% of ticks** draw a peer heard every minute as aging, and **6% of
minutes** contain at least one such tick.

### C3. The words a fix of a given accuracy gets today

| accuracy (1σ) | choice | `precision_m` sent | words | ring |
|---|---|---|---|---|
| 5, 20, 65, 150, 300 or 499 m | exact | **0** | **exact** | none |
| the same | coarse | 500 | within 500 m | 500 m |
| 501 m or 1,800 m | either | 2,000 | within 2000 m | 2,000 m |
| 12,000 m | either | 20,000 | within 20000 m | 20,000 m |

### C4. A 500 m cell drawn at its centre with a 500 m ring, under a hysteresis margin h

| h | farthest true point | inside the ring? |
|---|---|---|
| 0 m | 354 m | yes |
| 50 m | 424 m | yes |
| 100 m | 495 m | yes |
| 125 m | 530 m | **no** |
| 175 m | 601 m | **no** |
| 250 m | 707 m | **no** |

### D. Visible strings that could mark a person (lexicon scan, comments stripped)

| Hits | Classification |
|---|---|
| map `+page.svelte:104` *past their time*; Status `+page.svelte:327` *is past the time they gave*; `InternalMission.svelte:261` *Marked past their time after*, `:338` *past their time (due …)* | **The overdue phrasings (I3-8)** |
| `InternalMission.svelte:344` *stale, call first* | Attached to *Last position*: correct |
| Status `+page.svelte:13, 26, 326, 869, 900, 906` (an import, the `offline` store, a data value, and the app's own offline cache) | Not about a person |

---

## Appendix B: the spike's script

Its three helpers, in the same folder:
- `hooks.mjs`, a Node resolve hook: `@navcom/core` maps to a stub; `$lib/` and extensionless
  relative imports resolve to `.ts` files.
- `core-stub.mjs`, which re-exports `isValidPosition`, `sameTeam` and `buddyState` from core's own
  source on the branch.
- `register.mjs`, which registers the hook.

The parts of `state-table.mjs` that carry the measurements:

```js
// B: the real modules on the branch, loaded with type stripping.
const { ago } = await import(W('lib/terminal/heard-copy.ts'));
const blips = await import(W('lib/map/blips.ts'));
const floor = await import(W('lib/terminal/floor.ts'));
const fix = await import(W('lib/terminal/fix.ts'));
// presence window read from the source: HEARTBEAT_SECONDS × MISSES_BEFORE_UNKNOWN
// a peer is on the map while heard >= now - window (presence.out's own cutoff)

// C1: a still sharer. The board dates a fix by min(fix.at, said), as board.svelte.ts:1504 does.
function timeline(reacquire) {
  let fixAt = 0, sentAt = 0, boardFixAt = 0; const tally = { fresh: 0, aging: 0, stale: 0 }; let firstStale = null;
  for (let t = 0; t <= 1800; t++) {
    if (t - sentAt >= STILL) { sentAt = t; if (reacquire) fixAt = t; }   // fixDue: still, 240 s since the last send
    if (t === sentAt + 2) boardFixAt = Math.min(fixAt, sentAt);         // delivered after 2 s
    const s = blips.freshness({ at: boardFixAt }, t);
    tally[s]++; if (s === 'stale' && firstStale === null) firstStale = t;
  }
  return tally;
}

// C3: gridFor extracted verbatim from position.svelte.ts (from `export type Precision` to the line
// before `/** Off by default`), written to a temporary .ts file and imported, so the real function runs.
for (const acc of [5, 20, 65, 150, 300, 499, 501, 1800, 12000])
  for (const choice of ['exact', 'coarse']) {
    const p = g.gridFor(choice, acc);
    row(acc, choice, p, fix.within({ lat: 0, lon: 0, precision_m: p }));
  }

// C4: the farthest point of a 500 m square cell, kept until the fix is h past its edge.
const far = Math.SQRT2 * (250 + h);

// D: comments stripped (/* */, <!-- -->, //), then every match per line of
// /\b(late|overdue|missing|absent|gone|lost|offline|AWOL|no-show|inactive|disappeared|silent|stale|past their time|past the time)\b/gi,
// kept only inside quotes, templates or markup text, and not when the text before it is a
// comparison (=== '), an event name (EventListener('), a type union (| '), a paint
// expression (['get', '…'], ') or a data- attribute.
```

Part A is a list of 68 `[state, surface, file, pattern, words]` probes. For each, the script finds
the first line matching the pattern and checks that the words occur on it. If the pattern is gone it
prints MISSING; if the words have changed it prints *line found, words differ*. So the table fails
loudly if the code changes under it.
