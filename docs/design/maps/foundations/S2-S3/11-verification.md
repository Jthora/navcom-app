# S2 and S3, perspective 11: test and verification

Seat 11 of the twelve-perspective audit of foundations **S2** (freshness and dating) and **S3** (position),
per [`map-program-2026-12-22.md`](../../../map-program-2026-12-22.md) §3 and §4A. Code read on `relay/integration`
at `0e52c0bf`. **Status:** findings and a test design. No code was edited and nothing was committed.

**The spike** is at `/private/tmp/claude-501/s/156788833184/scratchpad/audit-11/src/freshness.prop.test.ts`. A
reboot clears that folder, so §2 keeps the command and the output. It has six seeded properties against the real
`presence.svelte.ts`, `board.svelte.ts`, `blips.ts`, `position.svelte.ts` and `session.svelte.ts`. **All six fail on
the integration branch.**

---

## 0. In five lines

1. Every one of the seven misses is a test that could not fail. Each sat in one of four places:
   - a state the fixture cannot produce;
   - a field the oracle never read;
   - a join nobody composed;
   - an oracle that assumed what the code assumed.

   None of the seven is a missing test file.
2. The spike reproduces LC3, LC4, LF4, LF5, LF11, LF12 and LF13 against the real modules in 8.7 s. It also found
   three things the audit's table does not have:
   - LF12 has a **dangerous fast-clock direction**;
   - `freshness()` **fails open** on NaN and Infinity;
   - LF13 is worse than flapping: the **share** of readings in each cell gives away the distance to the edge.
3. **Best approach.** One dating kernel and one state table, which the code does not have today. Then four layers:
   - seeded property tests in the deploy gate;
   - a three-clock fixture model shared by unit and browser tests;
   - built-artifact specs that check the same blip in the same state on streets, radar, list and board;
   - a device job that measures the two platform facts S2 cannot decide without (which clock `fix.timestamp` is
     on, and whether a still phone gets callbacks).
4. **Calibrate the instrument** with a kept mutant list. Pin open defects as named witnesses, not skips.
5. **The deploy gate runs no browser test** (`web/package.json:32`). The built-artifact half of this design lives in
   `npm run verify` and in the program's M instrument unless the owner moves it.

---

## 1. Why the existing tests did not catch them

### The classes

Each class is named by what made the test unable to fail. All are instances of the three kinds in `verification.md`
(unreachable, uncomposable, unmoored) and of the shapes in `audit-tests.md` ("untested joins", "one machine's clock
used as everyone's").

| Class | What happened | Pattern that stops the next one |
|---|---|---|
| **C1 Unreachable state** | The test drives a unit with an input its upstream never produces | Compose the pipeline in the test (source module → blips → freshness) under a fake clock |
| **C2 Oracle blind to the field** | The test builds the right object and asserts its identity, never its age | A property per *field the invariant is about*, here `at` and the derived state |
| **C3 Fixture monoculture** | Every fixture shares one clock, every fix is fresh and granted, and every relay event is live | A three-clock fixture model (§3.3). Stored and live delivery. A fake geolocation that can fail, go silent and stamp its own time |
| **C4 Oracle encodes the assumption** | The expected value is the implementation's own premise (sender clock = truth) | Oracles written from the S2 table, never from the code. A skew axis in every dating test |
| **C5 One reader fixed of N** | A wire field has two readers; the fix and its test touched one | One dating function used by every reader. An inventory test or branded types so a second reader cannot exist |
| **C6 Sentinel overloading** | `at: null` means both "a place, does not move" and "age unknown" | A discriminated `Blip` union. `svelte-check` rejects a person without a numeric age |
| **C7 Comfortable examples** | A geometric or temporal property is tested at one point far from any boundary | Sequence properties with boundary-biased generators (the X lens: "boundary values") |
| **C8 Unowned constants** | Five modules own thresholds that must hold an order nobody states | One constants-lattice test. Comments and test names checked against the values |

### Per defect

| ID | The nearest test, and what it checked | Why it could not fail | Class | |
|---|---|---|---|---|
| **LC3** self always "0s ago" | `map.test.ts:39-51` builds self through `operatorBlips` and asserts `[kind, label]` only. `position.test.ts:122` fakes `watchPosition` with the success callback alone (`(ok) => …`), so no error is ever delivered. `watch-map.spec.ts:70` uses Playwright's `geolocation` option: always granted, always now | `blips.ts:134` sets `at: now`. `position.svelte.ts:140-152` never clears `unavailable` or `denied` on a good fix. The map page never reads either (`+page.svelte:70`, the only `position.` read). Three gaps: the self state (C2), the error path that cannot be driven (C3), and a mechanism no screen reads (unreachable) | C2, C3, unreachable | VERIFIED |
| **LC4** peer drops at 180 s, stale at 300 s | `map.test.ts:53-58` (named "three minutes") calls `freshness(b, NOW + BLIP_STALE_SECONDS)` on a blip made directly | `presence.out` filters at `HEARTBEAT_SECONDS × 3 = 180` (`presence.svelte.ts:72`), so in the composed page (`+page.svelte:70`) no peer blip exists past 180 s. The test's `stale` is unreachable for a peer. `fix-due.test.ts:25-28` orders `FIX_STILL_SECONDS` against `BLIP_STALE_SECONDS` and `NEAR_FRESH_SECONDS` but not against presence's cutoff. Core `buddyState` has a fourth (`unheardAfterSeconds ?? 180`, `packages/core/src/events/presence.ts:227`). Docs drift: `Radar.svelte:8` and the test name say three minutes, the code says 300 | C1, C8 | VERIFIED (spike P1) |
| **LF4** frozen fix re-sent as fresh | The board half was fixed on this branch with its test (`board.test.ts:1341-1347`: an hour-old `fix.at` reads an hour old) | The peer reader dates by receipt and never reads `payload.position.at` (`blips.ts:147`, `at: p.heard`). The fix and its test reached one of two readers | C5 | VERIFIED (spike P1) |
| **LF5** off-board Distress `at: null` | `map.test.ts:32-35` covers exactly this case and asserts `[label, state]` | `blips.ts:101` gives `at: null`. `freshness()` maps null to `fresh` (`blips.ts:53`). The page labels it "a place on record" (`+page.svelte:437`). The test looked at who, not how old | C2, C6 | VERIFIED (spike P4) |
| **LF11** relay replay read as just heard | `presence.test.ts:31-37`'s pool mock hands the test a live `onevent`. Nothing is ever delivered before end-of-stored-events | `subscribe.ts:56-61` passes `{ stored }` and says why (strfry keeps ephemeral events five minutes). The board honours it (`board.svelte.ts:1154, 1193`). Presence's handler is `(event: Event) =>` (`presence.svelte.ts:109`) and stamps `heard = Date.now()` (`:129`). The e2e stub does deliver seeded `relayEvents` as stored (`e2e/device.ts:273-277`), but no spec asserts a peer's age. `grep data-fresh e2e/` finds 0 hits | C3, C5 | VERIFIED (spike P1) |
| **LF12** board dates a fix by the sender's clock | `board.test.ts:1298-1304`, "takes a shared fix at sign-on, **with when it was heard**", asserts `position_at === created_at`. `:1331-1338` does the same | `said = min(created_at, now)` (`board.svelte.ts:1489`) and `fixAt = min(fix.at, pressed)` (`:1504`). Every board fixture stamps events with the test's own `NOW()`, so skew is structurally zero. The title says "heard" and the value is the sender's stamp | C3, C4 | VERIFIED (spike P3) |
| **LF13** coarse cell flaps | `position.test.ts:68-75` "rounds to a grid rather than jittering": two points 11 m apart, both deep inside one cell | `coarsen()` is stateless rounding (`position.svelte.ts:71-91`). The test's own premise ("several readings of a stationary person average back to the true point. A grid does not") is false at an edge: there the grid **is** jitter (§2, measurement 2). It is a property of a sequence, tested at one point | C7 | VERIFIED (spike P5 and table) |

**Seven of seven are present on the branch.** The same five habits run through all of them:
- the oracle reads the wrong field;
- fixtures carry one clock;
- geolocation never fails;
- relays never replay;
- one point stands in for a boundary.

The pattern list in §3 attacks the habits, not the instances.

---

## 2. The spike: one property suite, failing on `relay/integration`

**How it ran.**
- `npx vitest run <absolute path>` does not accept a file outside `web/src`. It reported `No test files found`,
  because `vite.config.ts` includes `src/**/*.test.ts`.
- `--dir` finds the file but Vite refuses to load it: `Failed to load url …`, from `server.fs.allow: ['..']`.
- A scratch-only config merges the web config and allows the one folder:
  `/private/tmp/claude-501/s/156788833184/scratchpad/audit-11/vitest.config.mts`. It is not in the repo.

```
cd ~/relay-work/wt/program/web
npx vitest run --config /private/tmp/claude-501/s/156788833184/scratchpad/audit-11/vitest.config.mts
```

**Method.**
- The relay is a stand-in: stored events, then end-of-stored-events, then live. It is the pattern of
  `board.test.ts:60-128` and `presence.test.ts`.
- `Date` is faked (`vi.useFakeTimers({ toFake: ['Date'] })`) and timers stay real. This is the same choice
  `e2e/clock.spec.ts:19-20` makes.
- A mulberry32 generator seeded `20261222 + run` gives 300 runs per property, with no dependency.
- The oracle is the S2 table from audit C5 and program §4A:
  - fresh under 60 s;
  - aging under 300 s;
  - stale (hollow) at 300 s or more;
  - a person's last fix stays drawn (last-known) for the 1,800 s horizon used here, which S2 must set;
  - no fix is ever shown younger than the evidence proves.
- "The evidence" is skew-free: `created_at − fix.at` is a duration on the sender's clock, and `now − receipt` is
  one on ours.

**Output.** Trimmed from `run-final.txt`; 6 failed of 6, duration 8.72 s with tests at 6.73 s, load average 5–11.

```
× P1 a paired peer: never gone before hollow, never younger than the evidence, a replay is not "just heard"
  LC4 the last fix disappears before it is drawn hollow / last-known — 202/300 runs (seed 20261222)
    smallest: run 156: {"skew":0,"frozen":0,"replayed":0,"elapsed":194,"truth":194,"should":"aging","reads":"not drawn"}
  LF11 a relay replay read as just heard — 5/300 runs
    largest:  run 220: {"frozen":0,"replayed":273,"elapsed":88,"shown":88,"truth":361,"reads":"aging","should":"stale"}
  LF4 younger than the evidence (frozen fix re-sent reads current) — 10/300 runs
    smallest: run 21: {"skew":0,"frozen":161,"replayed":0,"elapsed":156,"shown":156,"provable":317,"reads":"aging","should":"stale"}
× P2 your own blip ages with your own fix
  LC3 self always reads fresh — 298/300 runs
    largest:  run 178: {"age":3591,"reads":"fresh","should":"stale"}
× P3 the watch dates a live fix by evidence, not by the sender's clock (both directions)
  LF12+ fast sender clock: an old fix reads YOUNGER than it is (the dangerous direction) — 86/300 runs
    largest:  run 210: {"skew":864,"frozen":918,"elapsed":17,"shown":71,"truth":935,"reads":"aging","should":"stale"}
  LF12 slow sender clock: a fresh fix reads old (hollow, and invisible on the streets, LF3) — 140/300 runs
    largest:  run 229: {"skew":-832,"frozen":0,"elapsed":14,"shown":846,"truth":14,"reads":"stale","should":"fresh"}
× P4 a person on the watch map always carries an age
  LF5 a person drawn with at: null — 156/300 runs;  smallest: {"n":0,"distressOff":true,"ids":["z"]}
× P6 an unreadable time is never fresh
  X: a NaN or infinite time reads fresh (fails open) — 156/300 runs;  {"at":"Infinity","reads":"fresh"}
× P5 a stationary phone with urban GPS wander changes its 500 m cell at most once in ten minutes
  LF13 the coarse cell flaps — 158/300 runs
    largest:  run 276: {"fromEdge":14,"sigma":20,"changes":28,"sends":29,"stillWouldSend":3}
```

**Measurement 1 (LF13).** Mean cell changes in ten minutes standing still: 40 fixes, 50 seeded tracks per cell of
the table.

| | σ 5 m | σ 10 m | σ 20 m |
|---|---|---|---|
| 0 m from the edge | 19.1 | 19.2 | 19.6 |
| 10 m | 2.2 | 11.2 | 16.6 |
| 25 m | 0 | 0.5 | 6.8 |
| 50 m | 0 | 0 | 0.6 |

Each change is also a send (`fixDue`). One track sent 29 times where a still phone sends 3.

**Measurement 2: the averaging leak, LF13's deeper half.** The share of 400 readings (σ 10 m) landing in the
northern cell, by true distance north of the edge:

| −20 m | −10 m | −5 m | 0 m | +5 m | +10 m | +20 m |
|---|---|---|---|---|---|---|
| 0.02 | 0.15 | 0.30 | 0.45 | 0.64 | 0.83 | 0.97 |

The share is Φ(d/σ). Anybody who receives the heartbeats can invert it. A still person within about 2σ of an edge is
therefore located to roughly σ along one axis, against the "neighbourhood rather than a doorway" promise of
`position.svelte.ts:28-33`. This is the Locator card's probe (program §2), measured. **VERIFIED.**

**New beside the audit.**
- **N1. LF12 has a dangerous fast direction (VERIFIED, P3).** Take a fix stamped on a sender's system clock that runs
  14 minutes fast. A 15-minute-old fix reads as 71 s old on the watch. The audit names only the slow direction.
  - strfry's defaults refuse events more than 900 s new and ephemeral events more than 60 s old (`strfry.conf`,
    `rejectEventsNewerThanSeconds = 900`, `rejectEphemeralEventsOlderThanSeconds = 60`, read 2026-12-22).
  - So on strfry relays the reachable range is the fast side, up to +15 min, and the slow side only to −60 s.
  - Past −60 s nothing arrives at all: see N6.
- **N2. `freshness()` fails open (VERIFIED, P6).**
  - `now − NaN` and `now − Infinity` both compare false, so `blips.ts:54-55` returns `fresh`.
  - It is unreachable today because no reader takes `position.at` into a blip. It becomes reachable with the
    obvious LF4 fix, because `isValidPosition` never checks `at` (`packages/core/src/validate.ts:76-89`).
  - `ageOf` clamps a future time to "0s ago" (`+page.svelte:103`).
- **N3. LF13's averaging leak (VERIFIED, measurement 2).** Hysteresis alone does not close it: a still person near an
  edge still yields a biased share whenever wander crosses the hysteresis band. That is S3's decision, measured here
  so the decision can be checked.

**The oracle's limits, stated so nobody over-reads the spike.**
- P1 and P3 put `fix.at` on the sender's system clock, the same clock as `created_at`.
- On Android that is not guaranteed (N4, §5), so the real suite needs the fix-clock axis of §3.3.
- P1 checks LF11 only at zero skew, where `created_at` is trustworthy.
- The 1,800 s last-known horizon is a placeholder for S2's number.

---

## 3. Best approach: the S2/S3 test architecture

### 3.1 Seams the code must offer, so the tests have one thing to test

These are test-driven requirements on S2 and S3's design; seat 11 proposes no rule.
- **One dating kernel**, pure and in core: `dateFix(evidence) → { at, basis }`.
  - Its evidence is receipt time, `created_at`, `fix.at`, stored or live, and the clock basis if known.
  - Every reader goes through it:
    - presence → `operatorBlips` (`blips.ts:147`);
    - self (`:134`);
    - the board's `apply` (`board.svelte.ts:1489-1504`);
    - `watchBlips` for waiting Distress (`blips.ts:101`).
  - This kills C5 structurally.
- **Branded clock types.** `SenderSeconds`, `LocalSeconds` and `FixSeconds` are distinct number brands, and only
  `dateFix` turns the first and third into the second.
  - `npm run check` (svelte-check plus tsc) then rejects any `now − created_at`.
  - This is `audit.md`'s "whose clock is this?" (`docs/audit.md:486-494`) written as a type. It costs 0 bytes at
    runtime.
- **A discriminated `Blip`.** `kind: 'operator' | 'self'` requires `at: LocalSeconds`, and only `kind: 'place'` may
  omit it. This kills C6 (LF5) at compile time.
- **One state table.** `blipState(age) → 'fresh' | 'aging' | 'stale' | 'last-known' | 'unknown'`, where a non-finite
  age is `unknown` (N2). The streets paint (`streets.ts:243,250`), the radar CSS (`Radar.svelte:114-115`), the list
  and the board row all read it.
- **Every surface states the state.**
  - Add `data-fresh` to the list rows (`+page.svelte:458`) and the board's floor rows, as the radar already has
    (`Radar.svelte:77`).
  - This is the accessible twin the a11y seat wants anyway (G20), and the cross-surface spec's handle.

### 3.2 Layer A: properties in the deploy gate

These are vitest, seeded and deterministic, under 15 s in total. They run in `npm run test`, which
`verify:deploy` runs (`web/package.json:32`).

| # | Property | Kills |
|---|---|---|
| A1 | The composed peer pipeline (presence → blips → state) follows the table for every skew, frozen age, replay age and elapsed time. It is never absent before the last-known horizon | LC4, LF4, LF11 |
| A2 | Self ages from its own fix and reads `unknown` once the phone reports unavailable. A later good fix clears it | LC3 |
| A3 | The board's dating, under the full clock matrix (§3.3), is never younger than the evidence. It is never older than evidence plus latency for live events | LF12, N1 |
| A4 | Every person-blip has a finite `at`. Every non-finite or garbage `at` on the wire (`"x"`, NaN, ±Infinity, 1e15, −1) reads `unknown` | LF5, N2 |
| A5 | **Silence never escalates** (invariants 3 and 7): elapsed time alone changes `fresh/aging/stale/last-known` and never `state` or `asking` | the next regression |
| A6 | Monotone: a blip's state is non-decreasing in `now` between deliveries, and a newer delivery never makes it older | ordering bugs |
| A7 | **S3 sequences.** For a stationary noisy track (σ 3–25 m, 0–100 m from an edge, 10 min):<ul><li>cell changes ≤ 1;</li><li>sends ≤ still cadence + 1;</li><li>the averaging-leak bound S3 adopts holds, for example the share of off-cell readings is independent of distance to the edge within ε;</li><li>"moved" never fires inside `max(15 m, accuracy)` (LF14)</li></ul> | LF13, LF14, N3 |
| A8 | A **constants lattice**: `FIX_STILL < BLIP_STALE ≤ presence cutoff`, `BLIP_STALE = NEAR_FRESH`, core's `unheardAfter` agrees, and `TRAIL_SECONDS` ≥ stale. It also greps comments and test names for "three minutes" against the value | LC4 doc drift, C8 |
| A9 | **Paint from the table.** For every state, the streets layer's expression evaluated with `@maplibre/maplibre-gl-style-spec` (26.5.1, present transitively) gives the same fill and stroke as the radar's. Every visible state is at least 3:1 against ground (WCAG 1.4.11) | LF3's class |

**Library.** fast-check is the recommended choice: dev-only, zero bytes shipped, MIT.
- `fc.commands` and model-based runs shrink *sequences* (deliver live, deliver stored, advance clock, reconnect,
  stand down). Building that shrinking by hand is the expensive part.
- The spike's hand-rolled harness proves the properties need no dependency. Keep it if the owner declines one.
- LIKELY: its install size is not measured here (`npm pack --dry-run fast-check`).

### 3.3 Layer B: fixtures shared by unit and browser tests

**The three-clock model.** A scenario is the following tuple:

`{ trueNow, senderSkew, receiverSkew, fixClock: 'gnss' | 'sender-system' | 'absent', delivery: 'live' | { storedFor: 0..300 } | 'duplicate' | 'reordered', latency, relay: 'permissive' | 'strfry' }`

From it the helper derives `created_at`, `fix.at`, the receiver's `Date`, and whether a strfry relay refuses the
event at all (60 s and 900 s). That rule is already modelled in `e2e/relay-server.ts:218, 354`.
- **One helper** (`test-clocks.ts`) serves vitest, Playwright (events are signed in Node, as
  `watch-map.spec.ts:18-24` does) and the chaos relay (`NAVCOM_RELAY_CHAOS`).
- **The `gnss` value exists because of N4** (§5). Android's `Location.getTime()` is "the clock in use by the
  satellite constellation" for GPS fixes, and Chromium passes `location.getTime() / 1000.0` as the timestamp.
  Sources:
  - developer.android.com `Location#getTime()`, read 2026-12-22;
  - chromium `LocationProviderAdapter.java`, `onNewLocationAvailable`, read 2026-12-22.

**A fake clock for the built artifact.**
- Use `page.clock.setFixedTime` steps, not `install`/`runFor`, for freshness. `Date` moves under the test's control
  while the app's relay timers (`subscribe.ts`, `SILENT_MS`, backoff) keep real time, so a run of minutes does not
  also fast-forward reconnects into "not answering".
- Precedent: `e2e/clock.spec.ts:19-20`, used today in `landing.spec.ts`, `ages.spec.ts` and `map-legible.spec.ts`.
- `install`/`runFor` stays for the 5 s tick and the 240 s still beat, where timers are the subject
  (precedent `hazards.spec.ts:155-229`).

**A fake geolocation for the built artifact** (new: `e2e/geolocation.ts`. `web/program/geo.ts` is already taken by
the M instrument's ground-truth geometry.)
- The M instrument already counts geolocation calls. `web/program/measure.ts:55-67` is untracked, another session's
  work from today, and wraps `getCurrentPosition` and `watchPosition` while forwarding to the real API.
- Its counters cover F6. Its forwarding means it cannot fail, go silent, or stamp a time, so the shim below extends
  it rather than duplicating it.
- It is an `addInitScript` shim, the same pattern as `ReplayingSocket` in `device.ts:161`.
- It overrides `Navigator.prototype.geolocation` and `permissions.query({ name: 'geolocation' })`, and exposes
  `__navcomGeo`:
  - `fix({ lat, lon, accuracy, timestamp })`, where the timestamp is independent of `Date` (the GNSS case);
  - `error(1 | 2 | 3)`;
  - `silence()`, because the W3C spec leaves "significant change" to the implementation and allows rate limits
    (§6.5, read 2026-12-22);
  - `permission('granted' | 'prompt' | 'denied')`;
  - and counters `asked`, `watching`.
- **Two controls keep the shim honest:**
  - the existing specs on Playwright's real `geolocation` option (`watch-map.spec.ts:70`);
  - one spec on CDP `Emulation.setGeolocationOverride` with no coordinates, which "emulates position unavailable"
    through Chromium's real API (`node_modules/playwright-core/types/protocol.d.ts:7321-7322`; Playwright 1.62.1).
    CDP has no timestamp parameter, which is why the shim exists.

**Replay fixtures.** These exist and only need asserting on. `seedDevice({ relayEvents })` is delivered as stored,
before end-of-stored-events (`device.ts:273-277`), and `__navcomDeliver` is live (`device.ts:305-314`).

### 3.4 Layer C: built-artifact specs

These go in a new `e2e/freshness.spec.ts`, run by `npm run verify` (`test:browser`).

| Spec | What a person would see | Defects |
|---|---|---|
| **F1 One blip, one state, everywhere** | A watch board seeded with four sharing operators at fix ages 10, 120, 400 and 1,500 s (stored and live mixed) and one Distress off the board. Then:<ul><li>the radar `[data-fresh]`, the list `[data-fresh]` and the Watch screen's floor row agree for each id;</li><li>on the streets, select the stale blip, press **Follow**, and when the map is idle probe the canvas centre's pixels: blip against ground at least 3:1, with no test hook in the build;</li><li>`setFixedTime(+200 s)`: every surface moves together</li></ul> | LF3, LF5, LF12, cross-surface |
| **F2 A peer goes hollow, never away** | Operator mode with a paired peer heard now. At +200 s the peer is drawn `aging`; at +320 s `stale`; still drawn at +1,500 s | LC4 |
| **F3 A replay is not just heard** | A presence event stored, created 240 s ago, opens as `aging` | LF11 |
| **F4 A skewed sender** | A sign-on from a sender 50 s slow (inside strfry's 60) and one from 600 s fast with a 900 s-old fix. Both read as the S2 rule says | LF12, N1 |
| **F5 Your own fix ages, and the page says when it stops** | Shim fix at T. `setFixedTime(+120 s)` with no callback: self reads `aging` and its age. `error(2)`: the page shows that no fix is coming. `fix()`: the message clears | LC3, and unreachable `unavailable` |
| **F6 Asked only when somebody asks** | Signed out and signed in, idle on `/`, `/terminal/` and `/terminal/map/`: `__navcomGeo.asked === 0`. After pressing share: 1 | LC6 (S3) |

**The M harness already measures part of this.** The untracked `web/program/m.spec.ts:248` and
`web/program/measure.ts:560` read radar blips' `data-fresh` and measure their colour contrast. F1 should share that
probe rather than write a second one.

### 3.5 Layer D: relay and journeys (M instrument)

- The F-specs rerun through the chaos relay in strfry mode, with shuffles and duplicates. Their order is untested
  everywhere else.
- **A two-phone journey with a phone's clock moved** fits on `playwright.relay.config.ts`. The precedent is
  `journey-silent-member.spec.ts`, which already sets a member's clock back (`docs/verification.md:872-873`).
  - **Assertion:** the holder's streets show the member the whole night, with honest ages, and the slow phone is
    told when strfry refuses it (N6).

### 3.6 Layer E: device (M instrument, Redmi A3 on this machine)

These decide S2 parameters and cannot be faked.

| | Measurement | Why |
|---|---|---|
| **E1** | `fix.timestamp − Date.now()` logged on the device with automatic time off and the system clock moved ±10 min by hand in Settings. Moving it with adb needs root | N4: which clock `position.at` is on (`position.svelte.ts:145`). If GNSS, the naive LC3 fix (`at: self.at`) reads a slow phone's own fix as from the future, so it is fresh for the length of the skew |
| **E2** | `watchPosition` callbacks per minute, still and moving, indoors and out, with `enableHighAccuracy` true and false | N5: once fixes are dated by `fix.at`, a still phone whose callback stops re-sends an aging `at` every 240 s and goes stale on the watch while alive and out. `fix-due.test.ts:25-28` cannot see it, because it compares constants |
| **E3** | A streets screenshot with a stale blip, the contrast probed | LF3 on the real GPU, the floor device |
| **E4** | Cold launch of the app with location ungranted: no system dialog | LC6. The shim cannot see Android's dialog |

### 3.7 Calibrating the instrument

**A kept mutant list** is the test analogue of the program's "known-bad variant must lose". Each mutant must turn at
least one test red. This repeats `audit-tests.md`'s "twenty-one of twenty-one", but as a script that can be rerun:
1. Presence cutoff back to 180.
2. Self `at: now`.
3. Peer `at: p.heard`.
4. Presence drops `how.stored`.
5. `said = created_at`.
6. `fixAt = max(...)`.
7. `freshness` without the non-finite guard.
8. `coarsen` with no hysteresis.
9. The streets stale stroke set to `ground`.
10. Radar `-turn` (LF2, same instrument).

The list takes about ten unit runs, roughly 2 min. It runs in M, never in the gate.

**Open defects as named witnesses, never skips.** `audit-tests.md` reports zero skipped tests, and that should stay
true. Until a fix lands, its property ships as an `it` asserting that the defect *still reproduces*, keyed to its ID:
`it('open LC4: a peer's last fix is still not drawn at 194 s')`.
- It fails loudly if the harness breaks.
- It fails the day somebody fixes the bug without converting it, which links fix to test in the same commit.
- `it.fails` was considered and rejected: it passes on any throw, including a broken harness.

**Shrunk counterexamples become fixed regression cases** in the A suite, with the seed in the name.

### 3.8 Where each piece runs

| Piece | Deploy gate (`verify:deploy`, on Vercel) | `npm run verify` (local, pre-push) | M instrument (this machine and the relay runner) |
|---|---|---|---|
| A1–A9 at fixed seed, 300 runs | **yes** | yes | — |
| Branded clocks, discriminated `Blip` | **yes** (`npm run check`) | yes | — |
| F1–F6 on the built artifact | no: the gate runs no browser (`package.json:32`; `deploy-gate.mjs`, `SITE`) | **yes** | yes, plus WebKit for F1 and F5 (`playwright.webkit.config.ts`) |
| Rotating-seed sweep, 10k runs per property | — | — | **nightly**, seeds logged |
| Full clock matrix × chaos relay × journeys | — | — | **per phase** |
| Mutant list | — | — | **per phase**, and on every S2/S3 change |
| E1–E4 on the device | — | — | **once before S2 decides, then per release** |
| Threshold sweep, 180 / 300 / 600 s (program §2, "sweep it, don't A/B it") | — | — | **once**. Scores the false-stale rate (a living, still operator reads stale) against false-fresh time (a dead phone reads fresh), over a seeded night |

**Owner question (seat 12's lane).** Should the relay runner run `test:browser` on every push to `relay/integration`
and publish a receipt? That would put the built-artifact half before `main` without reopening CI, which was declined
on 2026-08-24 (build order 9.9).

---

## 4. Rejected alternatives

1. **One example test per defect against the built artifact**, which is what §1A literally lists.
   - **Rejected as the primary.** Each of these defects lives in a parameter region (skew, replay age, distance to an
     edge) or at a join. An example pins one witness and the next variant passes.
   - **Evidence:** the spike found LF12's fast direction (N1, 86 of 300 runs), N2 and N3, none of which is in the
     audit's table. Examples survive as the shrunk regression cases of §3.7.
2. **Extend `watch-map.spec.ts` in real time with Playwright's geolocation**, which is how the map is tested today.
   - **Rejected as the primary.** The thresholds sit at 60, 180, 240 and 300 s, so each real-time test is minutes
     long and samples a handful of points.
   - Playwright's geolocation cannot fail, go silent, or stamp `timestamp` on another clock.
   - The deploy gate does not run it.
   - It stays as the **control** that the real geolocation path still works (§3.3).

*Also considered:* pixel-snapshot regression of the streets. It is flaky across GPUs and machines, so it was
replaced by contrast probes at a known point (F1, E3).

---

## 5. Risks, under R, E and X

**R: robustness of the instrument itself.**
- **Model drift.** A reference model written beside the code shares the code's misconceptions. LF12's tests did
  exactly that (C4).
  - *Mitigation:* the S2 table lives in the spec, the doctrine seat reviews it, and the model cites its row.
  - A doc-sync test, like the A8 comment check, fails when the two disagree.
  - LIKELY sufficient.
- **Fake time leaking into timers.** `install`/`runFor` accelerates `subscribe.ts`'s silence and backoff timers and
  manufactures "not answering" states. This is the harness-faults lesson of `audit.md` 3.E.
  - *Mitigation:* use `setFixedTime` for freshness (§3.3).
  - VERIFIED as a precedent in `e2e/clock.spec.ts:19-20`.
- **Module state across runs.** `presence` and `board` are module-level `$state`; the spike accumulates peers.
  - *Mitigation:* `vi.resetModules()` per property, the `board.test.ts:205-219` pattern.
- **Load.** The spike took 8.98 s at load average 16 and 8.72 s at about 11. That is inside the 60 s budget
  `vite.config.ts` sets for a busy machine.
- **N6, outside S2/S3's test scope.** strfry's defaults refuse ephemeral events more than 60 s old (VERIFIED,
  `strfry.conf`, and already modelled in `relay-server.ts:218`).
  - A phone whose system clock is more than 60 s slow therefore has every heartbeat, fix and Distress (kinds
    20910, 20911, 20913) refused on strfry relays.
  - `clock.ts` proves only "behind the build stamp" (days).
  - LIKELY an operational risk. Routed to seats 8 and 9. Here it is only the `relay: 'strfry'` axis.

**E: errors and reporting.**
- **A failed property must say which defect and how to reproduce it.** The spike prints the class, the count, the
  seed, the run index, and the smallest and largest witness. A bare "expected [] to equal" is not enough.
- **The shim can hide the real permission flow.** F6 proves the app does not call the API; Android's dialog at
  launch is E4's alone. Saying "LC6 tested" off the shim would be an unmoored claim.
- **Device-only facts.** N4 (which clock) and N5 (silent still phones) are LIKELY until E1 and E2 run. S2 must not
  set its dating rule on the spike's same-clock assumption.

**X: edge cases the generators must bias toward.**
- Ages of exactly 59, 60, 61, 299, 300, 301 and the horizon.
- A skew of exactly ±60 and ±900 (strfry's edges).
- `at` that is non-finite, a string, negative, or 1e15.
- A future `fix.at` (GNSS ahead of a slow system clock).
- Duplicate events from two relays, and out-of-order arrival.
- A reconnect that replays.
- A distance to the edge of 0 and exactly the hysteresis width.
- Latitude near the poles. `coarsen` clamps `cos` at 0.01 (`position.svelte.ts:84`).
- The antimeridian.
- The DST change and a leap second in the clock fixture. A watch's night crosses 02:00.

---

## 6. Cost

| Line | Cost |
|---|---|
| **Code bytes against the budget** | 0 for the tests. Branded types and the discriminated union: 0 at runtime. `data-fresh` on the list and floor rows: tens of bytes. The shim and helpers are test-only. No test hook in the build (F1 probes pixels via Follow) |
| **Gate time** | The A suite is about 10 s. The spike measured 6.7 s of tests for six properties × 300 runs at load average 5–16, against 1,887 tests already in `npm run test` (`docs/verification.md:876`) |
| **Local verify time** | F1–F6, LIKELY 2–4 min at the 6 s budget design point. Not measured |
| **M time** | Nightly sweep about 10 min. Mutant list about 2 min. Matrix and journeys about 40–60 min per phase, the journeys' own scale (`docs/verification.md:876`: 13 tests in 36.1 min) |
| **Floor device** | E1–E4, about 60–90 min of attended time once, mostly the two 10-minute still windows and the clock changes by hand. Battery: an hour of GPS on the Redmi |
| **Hosting** | 0 |
| **Dependencies** | fast-check as a devDependency (optional; size to measure). `@maplibre/maplibre-gl-style-spec` made explicit as a devDependency if A9 uses it |
| **Build effort** | A suite and helpers about 1.5 days. Shim, spec fixtures and F1–F6 about 2 days. Mutant script 0.5 day. Device job 0.5 day plus attended time |

---

## 7. The measurement that proves it

1. **Before and after, per defect.**
   - Each of LC3, LC4, LF4, LF5, LF11, LF12 and LF13 has a named witness that fails on `0e52c0bf` (the spike output
     above is that baseline) and passes on the fix commit.
   - Each also has one F-spec on the built artifact.
   - Logged in the program's decision log with the commit hash. This is §1A's "each fix ships with a test".
2. **Zero failures in 10,000 rotating-seed runs per property**, nightly for a week, seeds logged. Any failure becomes
   a fixed case.
3. **100% of the §3.7 mutant list killed.**
4. **F1 green on Chromium and WebKit**: the same id has the same `data-fresh` on the radar, the list and the floor,
   and the streets centre probe is at least 3:1.
5. **E1–E4 reported from the Redmi.** E1 and E2 are recorded before S2's dating rule is decided.
6. **A8 green**: one threshold table, every comment and test name agreeing with it. Today's three-minute drift fails
   it.

---

## 8. Doctrine notes

- **"Prefer a test against the built artifact."** Layer A tests source modules, not the build.
  - That is deliberate: the state space cannot be reached through a browser at test speed.
  - Every property is paired with a built-artifact witness in Layer C, because LF3 is this project's fourth case of
    "the logic honoured it and the output didn't": `freshness()` says stale, and the paint makes it invisible.
- **"A mechanism nobody can reach is not built."** `position.unavailable` and `position.denied` exist
  (`position.svelte.ts:110-123`) and no map surface reads them. F5 makes "reachable" the assertion.
- **Invariant 7.** "Blank reads unknown": the non-finite rule (A4) and `at: null` (C6) are that sentence as tests.
  "Volatile data shows its age": F1 checks that it shows on every surface, not only the radar.
- **Invariant 3.** A5 makes it a property that elapsed time never changes `state` or `asking`. Freshness is about
  the *data*, never a judgement about the *person*.
- **Invariant 1.** Every fixture is an operator who chose to share. A7's privacy bound protects operators' own
  locations (position.svelte.ts's 500 m promise). No fixture models anyone served.
- **"Write a new rule when you find a gap": don't.** Nothing here adds a rule. The branded clocks write down an
  existing lesson (`audit.md` "Clocks, three passes running").
- **"Turn every gap into work": don't.**
  - N6 is routed, not taken.
  - WebKit runs only F1 and F5.
  - Pixel snapshots are declined in favour of contrast probes.
- **Persona agents.** The M instrument decides everything here. Nothing in freshness correctness needs W or X
  agents, except the Locator reading measurement 2, which is a measured probe and not a vote.

---

## 9. Confidence

- **High:**
  - the classification in §1 (file:line, all VERIFIED);
  - the spike's reproductions, all six run with output;
  - N1, N2, N3.
- **Medium:**
  - the layer design and the split between gate and M. It depends on S2's dating rule, and on whether the owner
    lets the relay runner gate the built-artifact half;
  - F1's pixel probe after Follow on a busy WebGL canvas. LIKELY workable; one flake budget to measure.
- **Low until E1 and E2 run:**
  - N4, the fix clock on Android: mechanism VERIFIED from the Android and Chromium sources, effect on the device
    LIKELY;
  - N5, still phones without callbacks: the W3C spec permits it; whether Chromium on the A3 does it is LIKELY.

**Sources** (read 2026-12-22):
- strfry defaults: `https://raw.githubusercontent.com/hoytech/strfry/master/strfry.conf`
- Android `Location#getTime()`: `https://developer.android.com/reference/android/location/Location#getTime()`
- Chromium Android geolocation:
  `https://raw.githubusercontent.com/chromium/chromium/main/services/device/geolocation/android/java/src/org/chromium/device/geolocation/LocationProviderAdapter.java`
- W3C Geolocation §6.5, §8.2: `https://www.w3.org/TR/geolocation/`
- CDP `Emulation.setGeolocationOverride`, from Playwright 1.62.1's bundled `protocol.d.ts`.
