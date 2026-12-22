# S2 decision: freshness and dating of positions

**Revision 2, 2026-12-22**, after stage V's two skeptics. Revision 1 was written the same day by the S2 planner
(stage P2, program [`map-program-2026-12-22.md`](../../../map-program-2026-12-22.md) §1, §4A). **Tier D1.** This
revision goes to the red team, then the Phase 1 sitting.

**What it rests on.**
- The reconciliation: [`reconciliation.md`](reconciliation.md). Its consensus (`C#`), dissent (`D#`), defects
  (`RC#`), owner questions (`Q#`) and device measurements (`DM#`) are cited, not restated.
- The twelve audits beside it, cited as `08 §2.2`.
- **The two reviews of revision 1**, cited as `Adv F#` and `Eng B#/F#/S#/W#/C#/M#/A#`:
  - [`S2-skeptic-adversary.md`](S2-skeptic-adversary.md), with its spike
    `/private/tmp/claude-501/s/156788833184/scratchpad/skeptic-s2/sim.mjs` and `sim-output.txt` (cited
    `sim §A`–`§K`; the scratchpad does not survive a reboot);
  - [`S2-skeptic-engineering.md`](S2-skeptic-engineering.md).
- Research: [`S2-freshness.md`](../../research/S2-freshness.md) (`S2r F#`, *Take*, *Forbids*) and
  [`2.2-edge-arrows.md`](../../research/2.2-edge-arrows.md) (`2.2 E#`).
- Device facts: [`decision-log.md`](../../decision-log.md), the DEVICE rows.
- Code, read-only, **re-pinned for revision 2** (Eng C1, Adv F12):
  - `maps/fix-lane` at **`e7add04d`** (`~/relay-work/wt/fix-a`). RC4 (`d72ac390`) and RC42 (`27934bef`) have
    landed there; fix-f's batch is no longer separate.
  - `maps/fix-distress-clock` at **`67754c5e`** (`~/relay-work/wt/fix-e`), based on `e5122ec4`, clean, **being
    revised**. Since revision 1 it stamps every ephemeral kind on the measured clock (`9f2171c8`), re-reads the
    clock once a measurement is dropped (`f96bb511`), and names the clock only on the site's time or two relays'
    word (`67754c5e`). Re-pin when it lands.
  - `main` at `273b3cc4`, deployed at navcom.app.

**Marks.** **VERIFIED** means read at file:line, or measured (the adversary's spike counts as measured
arithmetic: **VERIFIED (simulated)**). **LIKELY** means reasoned from sources or code and not measured. *This
memo's own* marks reasoning that no audit or review made.

**Nothing was built, run, committed or measured for this revision.** The memo itself is the only file written.

---

## Revision 2: what changed, and which finding each change answers

Both reviews said *accept with changes*, and neither reverses §1: intervals added to a local anchor, one
function, a state table that never touches the board or the ladder. Revision 1 was not buildable as written.

### The five changes of substance

1. **The box keeps its window.** Revision 1 stopped the box dropping live events for their stamp. That re-opened
   the replay hole its window exists to close, could not reach the ladder, and had no input to tell stored from
   live. Revision 2 changes no acceptance rule on either process. The daemon answers a Distress only inside the
   executor's window. The box dates deadlines by intervals (§2.5).
2. **A fix with no age is never fresh.** main, the deployed site, sends no `at`. Revision 1 drew its frozen fixes
   as fresh, Distress included. A missing `at` now reads **stale, *fix age unknown***, the same as a garbage one
   (invariant 7). AC12 can pass.
3. **One clock inside an event (S-6), a precondition on fix-e.** Since `9f2171c8`, fix-e stamps `created_at` on
   the measured clock and leaves every time sealed inside the payload on the phone's own clock. Every reader that
   compares them is then off by the correction, in both directions. **That commit must not reach main without
   S-6** (§1.4).
4. **The transit cap is a constant 75 s, on every relay.** It no longer reads a per-relay window. An unknown
   window was not *exact* or *safe*: it removed the replay bound (Adv F6). The window table goes, and so does
   S2-Q8.
5. **R1 and AC1 are restated** to what the rule actually guarantees: `min(delay, max(skew, 0) + 75)`. The bound is
   about 108 s while the sender is measured and up to 975 s when it is not, which includes the first stamp after
   each sleep on fix-e. AC1 now has a bound in each direction and kills both of the memo's own unkillable mutants.

### Every finding, and where it ends

*Applied* means applied as the review proposed. *Differently* means the problem is answered another way, and the
line says why. *Declined* means not applied, and the line says why.

| Finding | Disposition | Where |
|---|---|---|
| **Adv F1** box replay hole; executor drops on the raw stamp; no stored flag | **Differently.** Acceptance unchanged on both processes. Revision 1's rule and the adversary's "window on the anchor" both remove the future bound, so the 660 s memory no longer covers an event's acceptable span. The daemon's Distress window sits inside the executor's | §2.5 B-1, B-2; AC11 |
| **Adv F2** main's missing `at` drawn fresh | **Applied, stronger.** The adversary's stored floor (aging until `S0`) is not enough: main re-sends every 240 s, under `S0`, so a frozen fix would read aging for ever. No `at` reads stale | §1.3; §2.2; AC12 |
| **Adv F3** last-known flips younger on resubscribe | **Applied.** The stored grace counts only a stored copy newer by `created_at` than any held, and anchored after `liveAt`. Property J is in the gate | §2.2; AC4 |
| **Adv F4** R1 mis-stated; P1b false; "cap removed" unkillable; "stored at receipt" unkillable | **Applied.** R0 and R1 restated, P1b restated, P1c added, a stored-copy case added to AC2, mutant list extended | §1.5; AC1; AC2; §3.1 |
| **Adv F5** R1 holds only while measured; bake-off after DM9; a fourth arm; 05's `m` misdescribed | **Applied.** R1 is split into measured and unmeasured. S-7 is recommended to fix-e. The bake-off runs both monotonic premises, with the older-only arm, and DM9 picks which applies. 05's `m` is corrected | §1.1; §1.4; §1.5; §3.4 |
| **Adv F6** unknown window means no replay bound | **Differently.** The cap is 75 s on every relay. What a lax relay leaves is false-older for slow senders (R5) | §1.3; §1.5 |
| **Adv F7** stored copies print the wrong time; the nudge is late | **Applied.** Stored anchor is `min(recv, s, s + d_last + 15)`, older-only. With no sample and the stamp ahead of receipt, the words carry no clock time | §1.3; §2.2 |
| **Adv F8** stand-down lost across a stamp step | **Applied.** Inside the tie, `created_at` decides only when it agrees with the anchors. AC3 has a payload-order case | §2.3; AC3 |
| **Adv F9** `1e15` reads fresh | **Applied.** An interval below −120 s is unknown | §1.3; AC6 |
| **Adv F10** `max(wall, mono)` undercounts when both do | **Differently.** The third term is **stamp-clock elapsed**, used when both ends were measured. `Date.now() − fix.timestamp` would read every fix from an unmeasured fast phone as stale. The GNSS term waits on DM9. R7 named | §1.4; §1.5 |
| **Adv F11** a delayed beat stretches `A` | **Applied.** `gap` comes from the sender's stamps when no step lies between the fixes | §2.1 |
| **Adv F12** pins; RC42 landed; `peerFixTime` garbage reads fresh | **Applied** | Header; §4.1; §8 |
| **Adv §6.11** bake-off scores R1 exposure | **Applied** | §3.4 |
| **Adv sim §H** a wrong `self` removes the cap | **Applied** as R4b. Receipt still bounds | §1.5 |
| **Eng B1** removing the window removes the replay defence | **Applied.** Window kept, and not widened (B-1 says why not even the future side) | §2.5 |
| **Eng B2** the box cannot tell stored from live | **Answered: it need not.** The box dates every event by the stored rule, which is today's `min(stamp, receipt)`. `relay-listener.ts` is unchanged, and no relay-controlled flag decides anything on the box | §2.5 B-3 |
| **Eng B3** the executor is a second drop | **Named, unchanged**, with reasons. RC10 is closed at the source and accepted on the box | §2.5 B-1; §4.3 |
| **Eng B4** `checkedInAt` mixes frames (`:662`); does the box date a fix? | **Applied.** Interval rule at `:662`, `:707` and `board.ts:139-140`. The box dates no fix | §2.5 B-3; AC10 |
| **Eng B5** `10910` unchanged | Stands | §2.4 |
| **Eng F1** P1b vs the bound; `age0` carries skew | **Applied.** P1b carries `a0`, the path's `maximumAge` (R6) | AC1; §1.5 |
| **Eng F2** AC12 contradicts R3 | **Applied.** AC12 asserts each writer's own residual. R3 is listed as accepted | AC12; §4.3 |
| **Eng F3** P1 is a tautology | **Applied.** Labelled a regression guard, not evidence | AC1 |
| **Eng F4** AC3's oracle unwritten | **Applied** | AC3 |
| **Eng F5** AC5 vs AC11 | **Resolved.** S2 edits nothing under `escalation/` | §2.5; AC5; AC11 |
| **Eng F6** AC7's guard undefined | **Applied.** An AST scan with a written allow-list | AC7 |
| **Eng F7** AC20's thresholds not in the row | **Applied.** Moved, and the simulator named | AC20 |
| **Eng A2** seven rows name no file; nothing built-artifact in the gate | **Applied.** Every gate row names its file. AC1 also runs on `packages/core/dist/dating.js`, and AC13's chunk graph reads `web/build` | §3.1 |
| **Eng M2** native screen-off cadence vs an undeclared `every` | **Applied.** Matrix row, a swept default, and `SharingSchedule.java` read before L | §2.1; AC12; §3.4 |
| **Eng S1** last-known has no end on a watch | **Applied** as a lean in S2-Q3 | §7 |
| **Eng S2** `every = 900` holds `L` at 2,700 s | **Accepted, named.** `S0` hollows the mark at 300 s and its words carry the heard age | §2.1 |
| **Eng S3** AC9 and overdue | **Applied.** Overdue excluded until Q10 | AC9 |
| **Eng S4** a stored copy overwrites a live fix | **Applied.** F7's older-only anchor closes it; T5 is rewritten | §2.3; AC3 |
| **Eng S5** the tie orders by a stepped stamp | **Applied**, with Adv F8 | §2.3 |
| **Eng W1** *stopped sharing* blames someone who had no fix | **Applied.** *no position since 21:04* unless their own sign-on said they stopped | §2.2 |
| **Eng W2** *their clock* is a device fingerprint | **Applied.** Panel only, never the list | §2.2 |
| **Eng W3** Distress never softened | Stands | — |
| **Eng §3.2** `age0` and `checked_in_at` on another clock | **Applied, and now VERIFIED on fix-e** (`9f2171c8`). This is S-6 | §1.4 |
| **Eng §3.2** `cardFix` compares raw times | **Applied.** It compares `LocalInstant`s. AC7 allows no raw comparison there | AC7 |
| **Eng §3.1** cites `presence.svelte.ts:49`, `board.svelte.ts:1222` | **Corrected.** Presence orders at `:145`. `board.svelte.ts:1231-1233` (`newer`) is the `10910` claim order, which S2 does not touch | §2.3 |
| **Eng C2** which release carries the deletions; does the daemon call `buddyState`? | **Applied.** They ride with the reader. The daemon does not call it (VERIFIED: only `presence.svelte.ts`) | §4.1 |
| **Eng C3** where `self` and `window` are read | **Applied.** `self` comes from `measured-clock.ts` `offset()`; the box passes `null`. `window` is gone | §1.2 |
| **Eng C4** AC1's size | **Applied** | AC1 |
| **Eng §1** budget bytes; Distress with no position not reached | **Applied** | §5.2; AC17 |
| **Eng §5** questions evidence can settle | **Applied.** S2-Q2 and S2-Q8 removed; Q4, Q6 and Q7 narrowed; Q1 folded | §7 |
| *This memo's own:* `max_event_age_seconds` may exceed the executor's window today, so the agent can acknowledge a Distress the executor ignores | **Closed** by B-2 | §2.5 |
| *This memo's own:* two non-time paths acknowledge with no page | **Named, not S2's.** Neither is opened nor widened | §2.5 B-2 |

---

## 0. The decision

1. **Ages travel as intervals, and every reader adds them to one anchor on its own clock.**
   - The sender writes every time sealed in an event on the clock its `created_at` is stamped on, as
     `created_at` minus an interval measured on this phone (S-2, S-6). This is the research's *send ages, not
     timestamps* (S2r F4), carried on fields that already exist. **No wire change is required.**
   - The reader dates each event by an anchor:
     - **live:** receipt, never later than the stamp plus 75 s;
     - **stored:** the stamp, never later than receipt, and never later than this sender's last live sample
       allows. It is marked *about*, and is never fresh.
   - The fix is the anchor less the interval (08 §2.2). **A fix with no interval has no age and is never
     fresh.**
   - **No per-sender learned offset makes anything younger.** One per-sender number, the last live sample, may make
     a stored copy older (Adv F7). §1.1 gives the reason: the measured clock steps senders' stamps by design
     (fix-e), and a learned envelope carries a step's bias for the rest of the session.
2. **One function and one table, in core.** `packages/core/src/dating.ts` holds `dateEvent()` and `reading()`.
   - Every phone surface reads them: the streets, the radar, the list, the panel, Status, the board, the Distress
     card and the edge arrows.
   - The box's deadline intake reads `dateEvent()` too.
   - **The root never imports them.**
   - **Nothing under `escalation/` imports them.**
3. **Two axes per person, five states, one overlay.**
   - **The fix axis** is position validity. Its hollow line is absolute: 300 s, as decided in map.md. Its aging
     line is cadence-relative: the sender's own recent update gap plus a grace.
   - **The heard axis** is stream liveness, and it is cadence-relative. Silence past K × the sender's own beat is
     last-known, with K = 3 as the prior (research: 3–6×).
   - **The states** are fresh, aging, stale, last-known and position-unknown.
   - **The Distress is an overlay** at full strength that no state touches. It is always dated, and never removed
     by silence.
4. **Nothing about freshness ever moves a board state, an order, `last_contact`, a deadline or the escalation
   ladder** (invariant 3; C20; A5). **The box's acceptance window is unchanged**, and the agent never answers a
   Distress the executor's window would refuse (§2.5).
5. **The numbers are swept, not argued.** §2.1 gives the priors. §3.4 pre-registers the sweep, and a bake-off
   that can add the older-only arm or reverse §1.

---

## 1. The dating model

### 1.1 The dissent (D5), resolved

| Criterion | **05 / 09: per-sender learned offset** (09: lower envelope of live `recv − created_at` over the session, capped at C = 120 s; 05: the minimum over the last 8 live events) | **08: interval plus anchor** (live: `min(recv, stamp + 75)`; stored: `min(recv, stamp, stamp + d_last + 15)`, *about*) |
|---|---|---|
| A live event, normalised sender | Shown younger by at most the smallest transit, once two live samples exist. Unchecked before that (09 §3: worst 5 s while checked) | Shown younger by at most `min(delay, max(skew, 0) + 75)`: R0, R1 below. About 108 s while the sender is measured; up to 975 s when it is not |
| A stored copy | Offset capped at ≤ 0. *Unchecked*, and can draw fresh | **Never fresh.** *About.* Older-only by the last live sample (Adv F7) |
| State per sender | `dmin` and a count, in memory | The latest event, and the last live sample `d_last` |
| **The sender's stamp clock steps** | **09:** a backward step of X biases every later fix X older for the rest of the session, and a forward step re-dates every held fix X older, because `dmin` only falls (09 T5). **05:** the same bias, healing after 8 beats: 8 min on a peer, 32 min at 240 s (Adv F5). Older is the safe direction, but it is a persistent false-stale on exactly the phones the correction helps | Each event is judged alone, so a step carries no bias. The adversary's spike dates all 61 beats across a +600 step and back at receipt (sim §B, `check.mjs`: 0 off) |
| The receiver's own skew, unmeasured | Absorbed into each offset | The cap compares the sender's stamp with this clock. A receiver more than 75 s fast reads everything older, which is safe, and is told so (§2.7) |
| A relay that accepts stamps more than 60 s old (`relay.snort.social`, memlay; S2r §1.12) | A slow sender is capped at C and reads older by skew − C | The cap is 75 s on every relay. A slow sender there reads older by its slowness past 75 (R5). The replay bound holds |
| Fit with the fix lane | Presence uses one skew sample (RC9) | Peers already read `heard − interval` (`blips.ts:240-243`) |
| Evidence | 142,296-case enumeration, 0 cases shown younger than the phone said (09 §3) | 13 timelines (08 §2.3); the adversary's spike over 67 cases and 7 attacks (sim §A–§K). **Not yet run through 09's enumeration** |

**Why sender steps decide it.**
- fix-e stamps on a measured offset only at 30 s or more (`signing-clock.ts` `CLOCK_APPLY_FROM_SECONDS`).
- It drops the offset once wall and monotonic time drift more than 2 s apart (`measured-clock.ts`
  `MOVED_AFTER_MS`, `offsetOf`). That happens on every clock set, including the one the Distress screen asks
  for (*turn on automatic time*). It also happens on every sleep **if** monotonic time stops in sleep (LIKELY,
  09 §2a; DM9 measures it).
- Since `f96bb511` it reads the clock again as soon as something is about to be signed, but does not wait for the
  answer.
- So a corrected phone's stamps step by the correction at least once per clock set, and once per wake under the
  LIKELY premise. Under an envelope those steps become lasting offsets.

**The premise the argument rests on, said plainly** (Adv F5). If DM9 finds that monotonic time counts through
sleep, steps come only from clock sets and re-measures. Then R1's unmeasured case becomes the larger risk, and an
envelope's advantage there (sim §D2: 975 s dated as 975 against a true 976) matters more. The bake-off (§3.4)
therefore runs under both premises, and DM9 picks which result applies.

**The verdict.** 08's rule is the reader. Its cost is R1, which the measured clock shrinks while it holds.
**It is decided on reasoning that is VERIFIED by arithmetic and simulation, and LIKELY in effect.** The bake-off
is owed. It can add the older-only arm (Adv K) or reverse §1.1.

**What is taken from the seats that lost, and what is declined.**

| From | Taken | Declined |
|---|---|---|
| 09 | <ul><li>Sender normalisation (§1.4);</li><li>`max(wall, mono)` for every age (D6);</li><li>the qualifier words;</li><li>the enumeration as the gate's property suite (§3);</li><li>*a Distress enters at whatever band its fix earns* (09 T1)</li></ul> | The clock book; *clock not yet checked* as a state; C = 120 |
| 05 | <ul><li>The measured clock (now fix-e);</li><li>*deaf* as a screen-level qualifier (05 §1.2, RC30);</li><li>Live state cleared on wipe</li></ul> | <ul><li>Persisting the offset as a `device` field (05 §1.1). It stays in memory (C21), and a reload re-measures;</li><li>the per-sender `m` as a dating input. Its last-sample idea survives only older-only (Adv F7), and as the bake-off's fourth arm</li></ul> |
| 11 | Branded clock types, a non-finite time read as unknown, `data-fresh` on every row (11 §3.1), and A3's *never older than evidence* half (AC1 P1c) | — |
| 08 R-5 | — | **The fleet bound is deferred.** It works in the spike but has a constructible fool (08 R4). It triggers if field nights show unmeasured fast holders (§6) |
| 08 R-7 | — | **One window for the box and the phone board is declined both ways.** The box keeps its window (§2.5). The phone board drops nothing: the cap dates a replay old, so it fails loud as *raised about 2 h ago* (09 D10) |
| 09 §4b | — | **The two-way time exchange is deferred** (same trigger) |

### 1.2 Whose clock each time is on

The types are branded, so `npm run check` rejects `now − created_at`. They cost 0 bytes at runtime (11 §3.1).

| Value | Clock | Type |
|---|---|---|
| `created_at` | The sender's **stamp clock**: its wall clock, plus its measured correction where S2-Q1 applies one | `SenderSeconds` |
| `position.at`, `checked_in_at`, `expected_until`, presence `until`, from a writer with S-6 | The stamp clock. `created_at − at` is the fix's age as the phone measured it | `SenderSeconds` |
| The same fields from an older writer | `position.at`: the provider's clock, GNSS or system, unknowable (S2r §1.13; 08 F13). The rest: the phone's wall clock, **which since fix-e `9f2171c8` is not the clock `created_at` is on** (§1.4 S-6) | `SenderSeconds`, untrusted |
| `created_at − at` and other differences inside one event | One clock under S-6, so skew cancels | `Interval` |
| Receipt | This device: `{wall: Date.now()/1000, mono: performance.now()/1000}`, read together | `LocalInstant` |
| Anchor, fix time, heard time, deadlines | This device, derived from receipt | `LocalInstant` |
| `self` | This device's offset from navcom.app's `Date`. Read in one place: `web/src/lib/terminal/measured-clock.ts` `offset()`, passed by each web caller; `current()` on show and resume, so a read starts. **The box passes `null`** (Eng C3) | `number \| null` |
| `d_last` | `recv − s` of this sender's latest live event on this screen, in memory, cleared with presence (C21) | `number \| null` |

**Removed:** `window`, the per-relay acceptance bound kept in core `relays.ts`. The cap is a constant (§1.3).

### 1.3 The single dating function

This lives in core `dating.ts`. It is pure, and it imports types only.

```ts
const CAP = 75;          // strfry's 60 s acceptance plus 15 s transit (08 R-1), on every relay
const BACK = -120;       // the most negative interval read as a real age (Adv F9)
const FLOOR = 86_400;    // the longest interval read as a real age (08 R-2)

interface Evidence {
  created_at: SenderSeconds;
  received: LocalInstant;      // the first receipt across relays (08 X4)
  stored: boolean;             // before a real EOSE on its subscription (subscribe.ts:57-61); the box passes true
  self: number | null;         // this device's measured offset, s (positive: this device is behind)
  d_last: number | null;       // recv − s of this sender's latest live event here
  fixAt?: unknown;             // position.at as received; validated here
  deadlines?: { until?: unknown; expected_until?: unknown; checked_in_at?: unknown };
}
interface Dated {
  sent: LocalInstant; sentBasis: 'live' | 'about' | 'about-untimed';
  fix: LocalInstant | null; fixBasis: 'taken' | 'unknown';
  until?: LocalInstant; expected_until?: LocalInstant; pressed?: LocalInstant;
}
function dateEvent(e: Evidence): Dated;
function age(t: LocalInstant, now: LocalInstant): number; // max(wall elapsed, mono elapsed), ≥ 0 (D6)
```

**The rules.**
- **The stamp in this device's frame.** `s = created_at − (self ?? 0)`.
- **The anchor.**
  - Live: `sent.wall = min(recv.wall, s + CAP)`, `sentBasis = 'live'`.
  - Stored: `sent.wall = min(recv.wall, s, d_last === null ? ∞ : s + d_last + 15)`, `sentBasis = 'about'`. When
    `d_last` is null and `s > recv.wall`, `sentBasis = 'about-untimed'`: the words carry no clock time (Adv F7).
  - Mono follows: `sent.mono = recv.mono − (recv.wall − sent.wall)`.
- **The fix** (08 R-2, revised):
  - With no `fixAt`, a `fixAt` that is not a finite number, or an interval `i = created_at − fixAt` above
    `FLOOR` or below `BACK`: `fix = null` and `fixBasis = 'unknown'`, worded ***fix age unknown***. This covers
    main's writer, which sends no `at` (Adv F2), garbage (RC42), and a far-future `at` (Adv F9). *Time sent, not
    taken* is withdrawn: nothing a reader holds bounds the age of a fix that came without one.
  - Otherwise `fix = sent − clamp(i, 0, FLOOR)`, `fixBasis = 'taken'`.
- **Deadlines are what was left** (08 R-3; closes RC37):
  - `until = sent + (until − created_at)`, and the same for `expected_until`;
  - `pressed = sent − clamp(created_at − checked_in_at, 0, FLOOR)`.
  - Each is right only if the sender kept both times on one clock (S-6).

**Four properties hold by construction.** Each is a gate test (§3).
- **The anchor is never later than receipt**, so a wrong `self`, a sender's clock or a relay can only make a
  reading older or leave it alone **against receipt**. A `self` that wrongly says *this device is fast* lifts the
  cap by its error (R4b).
- **An interval read as an age is never negative.** A fix is never dated after its own message.
- **A stored copy is never live.**
- **An event with no readable fix time is never fresh.**

### 1.4 The sender

- **S-1. `created_at` is the moment of signing, on the stamp clock.** The scope of the correction is S2-Q1.
- **S-2. `position.at` is normalised** (09 §2a). At the fix callback the sender keeps `wall0`, `mono0`,
  `stamp0 = wall0 + stampOffset(at the callback)`, and `age0 = clamp(wall0 − fix.timestamp, 0, maximumAge)`. At
  each send:
  - `age = age0 + max(Date.now() − wall0, performance.now() − mono0, stampNow − stamp0)`. The third term is used
    only when both the callback and the send were measured (Adv F10, *differently*: see below);
  - `at = created_at − ⌈age⌉`.

  A re-sent fix recomputes `at` from the same callback, so a frozen fix carries its true age by construction
  (LF4).
  - **Why stamp-clock elapsed, not `Date.now() − fix.timestamp`.** The adversary's case: a phone sleeps with
    monotonic time stopped, its wall clock steps back, and both elapsed terms undercount. Stamp-clock elapsed is
    true elapsed whenever both ends were measured, whatever the wall did. `Date.now() − fix.timestamp` is the
    true age only if `fix.timestamp` is GNSS time and `Date.now()` is right. On an unmeasured fast phone it adds
    the whole skew to every fix, which hollows every fix it sends. DM9 decides the GNSS question. Until then the
    case with no measurement at the callback stays as R7.
  - `age0` carries the provider clock's error, clamped to `maximumAge`: 30 s on the share path
    (`position.svelte.ts:184`). That is R6, and AC1's allowance `a0` (Eng F1).
- **S-6. One clock inside an event** (*this memo's own*, extending Eng §3.2; **VERIFIED in code** on fix-e
  `67754c5e`).
  - **The rule.** Every absolute time sealed in a payload is written on the clock its `created_at` is stamped on,
    as `created_at` plus or minus an interval this phone measured:
    - `position.at` by S-2;
    - `checked_in_at` (`session.svelte.ts:403-406` `asPressed`, `:547` `onStationPayload`);
    - `expected_until` (`:549`);
    - presence `until` (core `presence.ts:52`);
    - any sealed time added later.
  - **How.** Read the offset once per event. Stamp `created_at` with it, and write each sealed time `t` as
    `t + stampOffset(that same read)`: fix-e's `measuredClock.stamp(t)`, with one `current()` per event. Where
    the phone also holds the monotonic time, write `created_at − max(wall elapsed, mono elapsed)` instead. A held
    check-in kept over a reload has only wall elapsed.
  - **Why it is needed now.** `9f2171c8` stamps `created_at` on the measured clock for every ephemeral kind. Its
    own message says *"A held check-in still says when it was pressed, on the phone's own clock."* So every
    reader that subtracts or `min`s the two is off by the correction:
    - **A phone measured 600 s slow.** Before `9f2171c8` its 20910s were refused (RC8). Now they arrive, but:
      - the press reads 600 s early on the box (`watchtower.ts:662`, `:707` through core `pressedAt`) and on
        the phone board (`board.svelte.ts:1581` on fix-e). `routine_due` takes the later of its old value and
        the press plus the interval (`board.ts:212-214`), so a check-in can fail to move it. The operator is
        nudged as overdue after checking in;
      - its restated `expected_until` reads 600 s early (`board.ts:139-140`);
      - a buddy reads it `overdue` 600 s early (core `presence.ts:249`).
    - **A phone measured 600 s fast.** Its buddy nudge comes 600 s late. Before `9f2171c8`, `skewOf` cancelled
      this because both stamps were on one clock. If `fix.timestamp` is system time, a peer reads its fix up to
      600 s **younger** (`blips.ts:240-243`; the reader's clamp does the same for an interval between −120 and
      0), where before it was exact. If `fix.timestamp` is GNSS time, the commit turns a 600 s false-older into
      exact. DM9 decides which.
  - **So `9f2171c8` must not reach main without S-6**, or S2-Q1 falls back to A for every kind that carries a
    sealed time.
  - **fix-e's test.** `web/src/lib/terminal/session-clock.test.ts` and `presence-clock.test.ts`. For a phone
    measured 90 s slow and 600 s fast, every sealed time must differ from `created_at` by the interval the phone
    measured.
  - **Until it lands,** the defect ships as a named witness (11 §3.7): `it('open S2-S6: a check-in from a phone
    measured 600 s slow reads 600 s early')`.
- **S-7. A timer's beat waits for the clock** (*this memo's own*, answering Adv F5; **recommended to fix-e, not a
  gate**).
  - **The rule.** A beat sent by a timer may be signed while no measurement holds. That covers the presence
    heartbeat, the position beat and a restated sign-on. Such a beat waits for the read that
    `measuredClock.current()` starts, up to its 5 s timeout (`READ_TIMEOUT_MS`), then signs on what it has.
  - **Never waits:** a person's press, and every attempt of a Distress.
  - **Why.** Since `f96bb511` the first stamp after each dropped measurement goes uncorrected. That is R1's 975 s
    case (§1.5).
  - **What it leaves:** phones that cannot measure at all, and a Distress's first attempt after a drop.
- **This supersedes fix-e's rule** that *a Distress's fix moves with the stamp only when the stamp moves earlier*.
  That rule is the safe interim: it reads older by the correction. Once ages are measured it is not needed.
- **S-3. The native path** (field-native) sends `at = stampNow − elapsedRealtimeAge`, from
  `getElapsedRealtimeNanos` (API 17, §3.6 correction of 12 X5).
  - It never compares `Location.getTime()` with `currentTimeMillis` (RC28).
  - Every native fix carries a time. None falls back to now (`internal/api.ts:46`; 08 S-4).
  - If field-native's background signing does not read the measured offset, its beats are unmeasured, and R1's
    975 s applies to them. That is field-native's own release (12 X5).
- **S-4. Refusals for time are classified and re-signed on the ladder**, never silently (C5; fix-e
  `clockRefusalOf`; `67754c5e` names the phone's clock only on the site's time or two relays' word). The ladder's
  bound is 08 S-3: +120, +300, +600, +840. *No relay took it* stays the last word (invariant 2).
- **S-5. `every`**, the longest this phone lets its fix go unrefreshed while sharing, is written into `Position`.
  It is additive and sealed, and it ships one release after its reader (§4.3). Today it is 240 s for every browser
  writer (`FIX_STILL_SECONDS`, `session.svelte.ts:294`). Screen-off native writers use their schedule (12 X5).

### 1.5 Named residuals, and their bounds

Each residual is **under**, meaning younger than the truth (the dangerous direction), unless it says *older*.
`skew` is the sender's stamp minus true time, so positive means fast.

| # | What stays unknowable | Bound | Said as |
|---|---|---|---|
| R0 | A **correct** clock's live event, delayed by a relay | Under by at most `min(delay, 75)`. Adv sim §D: delayed 90 s, under by 75 | Nothing. The same bytes as news |
| R1 | A **fast** sender's live event, delayed | Under by at most **`min(delay, max(skew, 0) + 75)`** (Adv F4, Eng F1). **While measured** (fix-e, S2-Q1 B): the residual skew is under about 33 s, so at most about **108 s**. **Unmeasured:** skew is at most the relay's future limit, 900 s on strfry, so at most **975 s**. That covers a main-build phone, a shell with no reachable source, and, on fix-e, the first stamp after each dropped measurement, which is every wake if monotonic time stops. A hostile relay that holds a dead phone's last such beat makes it read fresh, and its last-known comes up to 975 s late (sim §D2). S-7 shrinks the third case; the bake-off's older-only arm closes it for any sender heard live before | Nothing (09 §3, *the same bytes*). *Their clock is ahead* needs `s − recv > 60` and a measured `self` |
| R2 | A **stored** copy | Never fresh; *about*. With a live sample, at most the previous live delay plus 15 s. With none, under by at most `min(time held, max(skew, 0))`, and the words carry no clock time | *heard before you opened, about …*, or *heard before you opened, time unknown* |
| R3 | An older writer's `position.at` on the GNSS clock, with the phone's system clock slow by `d` | Under by at most `min(delay + d, 75)` on any relay, because of the cap. An interval below −120 s is unknown | Nothing, until S-2 ships everywhere |
| R4 | This device more than 75 s fast and unmeasured | *Older*: every reading by skew − 75. After a wake, a fast watch phone reads older until its re-read lands (at most 5 s; sim §H) | Status: *this phone's clock looks about N min ahead; ages here read older* (§2.7) |
| R4b | This device's `self` wrong toward *this device is fast*, for example a bad `Date` | The cap is lifted by the error (at most 900 s, fix-e's own cap). Receipt still bounds | Nothing. HTTPS only, a 5 s trip, fix-e's own guards |
| R5 | A relay that accepts stamps more than 60 s old | *Older*: a sender slower than 75 s reads older by the excess. Measured senders are within 33 s | Nothing |
| R6 | The provider clock under `age0` (Eng F1) | Under by at most `a0`, the path's `maximumAge`: 30 s on the browser share path. About 5 s if DM9 shows re-stamping and `maximumAge` drops. 0 on the native path (S-3) | Nothing |
| R7 | A phone that was unmeasured when it took the fix, slept with monotonic time stopped, and had its wall clock set back | Under by at most the step, which is at most 900 s (Adv F10) | Nothing. DM9 may close it with a GNSS term |

---

## 2. The state table

### 2.1 Inputs and constants

**Per person, all held in memory and cleared at stand-down, close, wipe and burn (C21):**
- `fix` and `fixBasis`, from `dateEvent`;
- `prevFix`, the previous distinct dated fix, with its stamp;
- `liveAt`, the latest live anchor, and `d_last`;
- `aboutAt` and `aboutCreated`: the latest stored anchor and its `created_at`. With them, `aboutNew`: when a stored
  copy last moved them forward;
- `every`, declared, or null;
- `asking`, the overlay;
- `cause`, for position-unknown.

**Per screen:** `open`, when this subscription first had a relay answering (`subscribe.ts` `onlisten` and
`listening()`). It is reset on resubscribe and on reload.

| Constant | Prior | Sweep (M) | Source |
|---|---|---|---|
| `S0`, the hollow line on the fix axis | **300 s** | 180, 300, 600. Moving it changes map.md's decided *five* (S2-Q4) | map.md §9; D8 |
| `G`, the grace for transit, acquisition and timer jitter | 30 s | 15, 30, 60 | 03 §2.1 |
| `e`, the fix ceiling | `every`, clamped to [15, 900]; else `e_u` | the cap: 600, 900 | S2r F5; 12 X5 |
| `e_u`, the ceiling for a writer that declares no `every` | 240 | 240, and the largest still-cadence any writer in the fleet uses: field-native's screen-off schedule, **read from `SharingSchedule.java:67-68` before stage L** (Eng M2) | 12 X5 |
| `A`, the aging line | `min(clamp(gap, 15, e) + G, S0)`. `gap` is the difference of the two fixes' `at` stamps when no step lies between them, meaning their events' `created_at − anchor` agree within 75 s; otherwise the difference of the dated fixes; `e` with no `prevFix` (Adv F11) | **Control arm:** A = 60 fixed. Third arm: A = e + G | S2r F5; 03 C1; D8 |
| `b`, the beat on this channel | Peer's phone: 60 (`HEARTBEAT_SECONDS`). Watch: `e` | — | 08 R-4 |
| `K`, silence multiples | 3 | **watch:** 3, 4, 6. **Peers:** none. L stays core presence's own unknown cutoff (3 × 60 = 180 s), so Status and the map agree and the buddy's rule is not reopened | S2r §2 (3–6×); `presence.svelte.ts:30,39` |
| `L`, the silence line | K × b: **180 s on a peer's phone, 720 s on the watch** at e = 240. A declared `every = 900` holds it at 2,700 s. That is **accepted** (Eng S2): `S0` still hollows the fix at 300 s, and the stale words carry the heard age | follows K | — |
| The transit cap | **75 s**, on every relay | — | 08 R-1; strfry 60 s (C4) |
| Interval range read as an age | −120 to 86,400 s | — | 08 R-2; Adv F9 |

**The constants lattice** (11 A8) is a gate test:
- `FIX_STILL_SECONDS + REFIX_TIMEOUT + REFIX_MAX_AGE + 5 ≤ e_default + G ≤ S0`, which is
  240 + 10 + 5 + 5 = 260 ≤ 270 ≤ 300 (`session.svelte.ts:294`; `position.svelte.ts:110-112`);
- every comment, test name and spec sentence that states a number agrees with the table.

**Why the hollow line stays absolute while aging and silence are cadence-relative.**
- *Hollow* means *call first*: the position may not be where they are (invariant 7). A 10-minute-old fix is
  10 minutes old whatever the sender promised.
- The systems the research measured at 3–6× age by **receipt** only (S2r F1, §2). What they call stale or lost is
  silence, which is this table's heard axis, not position validity.
- So the research's ratio lands on last-known. Aging lands on *older than this person's own recent updates*: a
  walker at about 45 s, a still sharer at 270 s. That removes the 74% aging noise (03 C1). *This memo's own*
  mapping. D8 left it open.

### 2.2 The states

The rules are evaluated top-down. The first that holds is the state.

| State | Condition | Drawn | Words: list row and accessible name (map label in brackets) |
|---|---|---|---|
| **removed** | Stood down; this phone's stand-down, wipe or burn; the board closed (T7) | Nothing. A selected panel keeps its cause line (03 §2.4) | *Stood down 21:04* (panel only) |
| **position-unknown** | No valid position: not shared, refused, no fix yet, no position in their latest word, or a Distress with none | No mark. A list row, and for a Distress an edge row (RC5) | *position unknown · not shared*, *· refused*, *· no fix*, *· no position since 21:04*. *stopped sharing 21:04* only where their own sign-on said `share_position: false` (Eng W1). Distress: *Distress · position unknown · last area: X* |
| **last-known** | (`liveAt` absent, or `now − liveAt ≥ L`) **and** (`aboutNew` absent, or `aboutNew < open`, or `now ≥ open + b + G`) | Hollow, dashed, at the last fix. No heading, no trail head (S2r F7) | *last fix 21:04 · nothing heard since 21:06* (*since 21:04*) |
| **stale** | `fixBasis = 'unknown'`, or `age(fix) ≥ S0` | Hollow, a stroke of at least 2 px, at least 3:1, cold (S2-Q4) | *fix 9 min old · heard 20 s ago · call first* (*fix 9 min*). With no readable time: ***fix age unknown** · heard 20 s ago · call first* (*fix age unknown*) |
| **aging** | `age(fix) ≥ A`, or nothing live from them since `open` (the stored floor) | Filled, with a thin outer ring. **Never opacity** (C8, D13) | *fix 3 min old* (no label: D12) |
| **fresh** | otherwise | Filled | *fix 40 s old* (no label) |

**The last-known clause, revised (Adv F3).** `aboutNew` moves only when a stored copy is newer by `created_at`
than every stored copy held for that person, **and** is anchored later than `liveAt`.
- A resubscribe re-delivers the same copies. They move nothing, so `open` moving alone can never make anyone
  younger.
- Property J (AC4): *no state moves to a younger band without an event new to this screen*. The adversary's spike
  finds 5 such moves under revision 1 and 0 under this clause (sim §J).

**Qualifiers are said and never change the state:**
- *about*, from a stored copy, with a clock time only where §1.3 allows one;
- *fix age unknown*;
- *their clock is about N min ahead*, from the latest live event when `s − recv > 60` and `self` is measured. It
  appears **in the selected panel only**, never in the list or the accessible name of a row (Eng W2);
- *next fix by 21:15*, when `every` was declared;
- precision (S3);
- for self: *refused*, *no fix*, *no new fix since 23:41* (fe3fa31d).

**The overlays** never change the state, and no state changes them: Distress (§2.8), Assist, and overdue, which is
the board's own and gets its shape per Q10.

**Self:** `liveAt = now` always, so it is never last-known. The fix comes from `position.current` through the same
`dateEvent` with `stored = false`, and `e` is its own ceiling.

**Ages printed** (D12):
- the map label from stale on, rounded **up**;
- the Distress and the selected blip always;
- the list and the accessible name always;
- last-known as a clock time;
- `ago()` never reads a fresher band, and never more than 59 s younger (closes RC39).

### 2.3 Transitions, exactly

| # | From | Event | To |
|---|---|---|---|
| T1 | position-unknown | A valid fix, dated F, or an undated one | `state()` at once. **It may enter any state.** A Distress carrying an hour-old fix enters stale; one with no readable time enters stale |
| T2 | any drawn state | Time reaches `F + A`, `F + S0`, `liveAt + L`, or `open + b + G` with no live event since `open` | The next state. Lower bounds are inclusive. **The next instant is computed** (`nextChange()`), so drawing is scheduled at it (D11) |
| T3 | any | A live event whose fix is later than the held one by the order below | Replaced. Re-evaluated, so it may go younger. An undated fix is placed by its message's anchor |
| T4 | any | A fix at or before the held one, or a repeat id from another relay | Fix unchanged. `liveAt` and `d_last` move only for a new live id, and only forward (08 X4) |
| T5 | any | A stored copy | Replaces the fix only if its dated fix, on the older-only stored anchor, is later. A held live fix means a live sample exists, so a fast sender's stored copy cannot overtake it on receipt alone (closes Eng S4). Sets `aboutAt` when newer by `created_at`. **Never sets `liveAt`** (C3) |
| T6 | any | Their own sign-on restated with `share_position: false` | position-unknown, *stopped sharing 21:04*: their own act withdrew it (D9) |
| T6b | any | Presence or a position beat with no position | position-unknown, *no position since 21:04*. No act is attributed (Eng W1) |
| T7 | any | Stood down; this phone's stand-down, wipe or burn; the board closed | removed. **Never on silence** (invariant 3) |
| T8 | — | This phone hears nothing: `listening()` is empty | States continue honestly. One screen line, *No relay answering here since 02:10; what's shown is from before* (05 deaf, RC30). On reconnect, `open` resets |
| T9 | — | `visibilitychange`, `pageshow`, resume or `online` | Every state is re-derived before the first frame with the `self` on hand (C7). `measuredClock.current()` starts a read, and states are re-derived again when it lands (R4) |

**Ordering within one sender** (*this memo's own*; S2r F11; revised for Adv F8 and Eng S5):
- **A stamp is not an order once the stamp clock can step** (§1.1). Live events are ordered by their anchors.
- Two live events whose anchors fall within 75 s of each other are ordered by `created_at` **only when their
  `created_at` difference and their anchor difference agree within 75 s**, meaning no step lies between them.
  Otherwise they are ordered by anchor, which is arrival. A stand-down signed 30 s after a back step of 600 s is
  then newer (sim §B3).
- Stored copies are ordered among themselves by `created_at`. A stored copy overtakes a live one only by T5.
- **This replaces:**
  - presence's `existing.at >= read.at` (`presence.svelte.ts:145`);
  - the board's newest-fix choice (`fixAt`, `board.svelte.ts:1514`; on fix-e, `fixAt >= open.position_at` in
    the Distress join);
  - fix-e's `cardFix` `shared.at > own.at` (`distress-card.ts:46`), which becomes a comparison of two
    `LocalInstant`s.
- **It does not touch** `newer()` (`board.svelte.ts:1231-1233`). That is the `10910` claim order under NIP-01's
  newest-wins, and the watch state is unchanged (§2.4). Revision 1 cited `:1222` for it by mistake (Eng §3.1).

### 2.4 Stored and replayed events, on a phone

| Case | Read as | Source |
|---|---|---|
| Before EOSE (strfry keeps ephemeral kinds for 300 s, by stamp) | The anchor is `min(recv, s, s + d_last + 15)`, *about*. Never fresh, never `liveAt`, never a clock qualifier, never contact | S2r §1.12; C3; 08 F1, F8; Adv F7 |
| A reload | A new subscription, so every copy is stored again: *about* (08 F16). No `d_last` survives a reload | — |
| A resubscribe or reconnect | Repeats are dropped by id inside a subscription (`subscribe.ts:168-177`). Copies re-delivered to a new one move nothing (§2.2's clause) | 08 F16; Adv F3 |
| A live copy forwarded late (a syncing or hostile relay) | The anchor is at most `s + 75`. The residual is R0 or R1 | 08 S8 |
| An old Distress replayed live on a phone-held watch (09 D10) | Dated by the cap: the card reads *raised about 2 h ago* at full alarm. Fails loud, as before | 09 D10 |
| A Distress stored before the watch opened | Dated *about*, and its card reads *raised about 4 min ago*. **The overlay is full strength regardless** | — |
| The watch state `10910` (replaceable) | Unchanged. `watch-state.spec.md:46-55` already reads stale or future copies as Dark | Eng B5 |

### 2.5 The box: the watchtower daemon and its executor

Revision 1 said *a live event is never dropped for its stamp* and dated the box's intake with `dateEvent`. Both
reviews traced why that cannot stand:
- it re-opens F12, because the id memory is sized to the stamp window;
- it cannot reach the ladder, because the executor drops on the raw stamp;
- it has no input, because the box's listener carries no stored flag.

Adv F1 and Eng B1–B4 give the detail. Revision 2 replaces it with three rules.

**B-1. Acceptance is unchanged on both processes, for every kind, in both directions.**
- **The daemon** (`daemon/watchtower.ts:934-941`, `onEvent`) keeps dropping, and logging, any event with
  `|now − created_at| > max_event_age_seconds`. The default and floor are 300 s (`config.ts:129, 199-202`). It is
  measured on the raw stamp.
  - Its id memory stays `2 × window + 60`, which is 660 s at the default: the `Handled` set (`:180`), persisted
    across restarts (`handled.ts`), and the listener's `seenRetentionSeconds` (`:995`).
  - The invariant its comment states holds again: *an event cannot outlive its own memory and come back inside
    it* (`:925-928`).
- **The executor** (`escalation/executor.ts:1518-1524`, `onEvent`) keeps dropping any 20911 or signal with
  `|age| > ageWindowSeconds`, where `ageWindowSeconds = max(paging_window_seconds, STALE_AFTER_SECONDS)`
  (`:134-136`). Its seen memory stays `2 × window + 60` (`:1563`). **S2 makes no edit under `escalation/`.**
- **Why not even the future side** (the reviewers offered widening it to strfry's 900 s; *this memo's own*
  judgement):
  1. **A phone more than 300 s off already reads the watch as Dark** (`watch-state.spec.md:51-55`, and the
     executor's own reasoning at `executor.ts:125-133`). So when the box refuses it, nothing has told it the
     watch was there. Widening the daemon alone would have the agent answer a phone that reads the watch Dark.
     Widening both would need the `10910` tolerance to move with them, and 08 E2 keeps it.
  2. **fix-e's measured stamps** (`9f2171c8`, with S-6) bring a measured phone within about 33 s. What is left is
     phones that cannot measure.
  3. **Widening the executor is a safety-critical edit that weakens its replay defence.** A captured event's
     acceptable span would grow from 600 s to 1,200 s. Both memories would have to grow with it. The executor
     would also need a persisted memory it does not have: its only restart defence is `since` (`:1559`), and a
     relay keeps a fast stamp past it. That cost is not worth the population left after point 2.
- **So RC10 is closed at the source, not on the box.** A measured phone's stamps are corrected. An unmeasured
  phone more than 300 s off is refused by both processes and reads the watch Dark. Named as accepted (§4.3).
  §6 says what would reopen it.

**B-2. The agent never acknowledges a Distress the executor might refuse.**
- **The rule.** For kind 20911 only, the daemon's window is `STALE_AFTER_SECONDS − 30` = **270 s either way**,
  whatever `max_event_age_seconds` says.
  - The executor's window is never under 300 s. So every 20911 the agent acknowledges lies inside it, with 30 s
    for the two processes' receipts to differ.
  - Between 270 and 300 s, the executor pages and the agent stays silent. That is a human with no agent
    acknowledgement, which is the safe side.
  - Each drop is logged, as `[signal] dropped: … outside the agent's Distress window (270s)`.
- **A path that exists today, and this closes it** (*this memo's own*; VERIFIED in code). `max_event_age_seconds`
  and `paging_window_seconds` are separate settings in separate files (`daemon/config.ts:199`;
  `escalation/config.ts:349`). With the first at 600 and the second at 300, the agent acknowledges a Distress
  stamped 450 s off, which the executor ignores. The phone then reads `agent-holding`, *the signal is getting
  through* (`transport.ts:706-713`), while no one is paged.
- **What is left, named.** The property is exact for the window. It is broken only by an executor that receives
  a 20911 more than 30 s after the daemon does, within 30 s of the edge. The next attempt, 20–80 s later with a
  fresh stamp, closes that gap.
- **Two non-time paths exist today in which the agent acknowledges and nobody may be paged.** S2 neither opens nor
  widens them. They are the box's own, and are listed here for its audit:
  - a Distress heard only on a relay the executor does not hear (`watchtower.ts:858-884` logs it);
  - an executor that is down while a phone's copy of the watch state is still fresh.

  Both end at the phone's `nobody-answering` at 600 s (`transport.ts:960`). Only a person closes a Distress
  (`transport.ts:1117`), so invariant 2 holds.

**B-3. The box dates deadlines by intervals, and treats every event as stored.**
- **The call.** The box has no `self` and no screen. It calls `dateEvent` with `stored: true`, `self: null` and
  `d_last: null` for every event. So its anchor is `min(receipt, created_at)`. That is exactly today's
  `Math.min(saidAt, now())` (`:658`) and `Math.min(event.created_at, heard)` (`:704-705`).
- **Why stored for every event** (answers Eng B2; *this memo's own*):
  - The live anchor can be up to 75 s later than the stamp for a correct clock a relay delayed (R0). On a
    deadline, later means due later, which is the under-alarm direction.
  - The stored anchor errs early by at most a slow sender's slowness: 60 s unmeasured on strfry, 33 s measured.
    That is an overdue nudge that comes early, as it does today.
  - The box needs no flag that a relay controls, since EOSE timing is the relay's to choose. **`relay-listener.ts`
    is unchanged**: it passes no stored flag (`:121`, `:414`), and none is added.
- **What changes** (Eng B4):
  - `checkedInAt` (`:662`) becomes `anchor − clamp(created_at − checked_in_at, 0, 86,400)`. Today it is
    `min(checked_in_at, saidAt)`, which mixes the sender's frame into the box's: a sender at +250 gets its press
    up to 250 s late, and `routine_due` with it.
  - The routine path's `pressedAt(told, said)` (`:707`; core `signal.ts:110`) takes the same interval rule.
    `pressedAt` keeps its *null for no time* contract, so a check-in with none is still dated by its message.
  - The restated sign-on's `expected_until` is read as `anchor + (expected_until − created_at)` before
    `min(told, left)` (`board.ts:139-140`).
- **The box dates no fix.** A `position` signal is read and left (`:798-802`), and a sign-on's position is held
  with no time (`board.ts:17`).
- **Each interval is only as good as the sender's clocks inside one event** (S-6).

### 2.6 Sweep, bake-off and the pre-registered decision

These are in §3.4.

### 2.7 Clock skew, both ways

| Who is off | Today, on the fix lane | Under this memo | Bound |
|---|---|---|---|
| Sender slow, up to 60 s (strfry accepts it) | The board hollows a fresh fix (LF12) | Intervals cancel; the anchor is receipt | Transit |
| Sender slow, more than 60 s | **Refused outright**, Distress included (C4, RC8) | Corrected stamps (S2-Q1, with S-6) or the refusal ladder (S-4). Dating unaffected | Ladder: at most 4 extra attempts (08 S-3) |
| Sender slow by more than 75 s, on a relay that accepts it | Read stale | *Older* by the excess (R5). It is no longer called *exact* or *safe* (Adv F6) | R5 |
| Sender fast, up to 900 s | The board understates a frozen fix by the skew (RC7). A stored heartbeat reads *just heard* (RC9) | Live: exact when prompt, R1 when delayed. Stored: R2. **The box refuses beyond 300 s** (B-1), and that phone reads the watch Dark | R1, R2 |
| This device slow | Board fine; peers fine | Anchor is receipt | — |
| This device fast, measured | The whole board hollow (08 S7a) | `s` is shifted by `self`; exact | — |
| This device fast, unmeasured | The whole board hollow | Older, and said on Status when live events from **two or more** senders all arrive with `recv − s > 75`, which strfry makes impossible unless this clock is fast. **Detected, not corrected** (R-5 deferred) | R4 |
| This device's clock steps | Ages jump (09 D9) | `max(wall, mono)` elapsed. A step back never makes anything younger. `self` is dropped and read again (T9) | R4 |
| A wrong `Date` (a captive portal) | — | HTTPS only, under a 5 s trip, cap 900, dropped on *created_at too late* (fix-e) | R4b |

### 2.8 Distress precedence

- **The alarm is an overlay**: the ring in `--t-alarm` plus the word DISTRESS.
  - Its computed opacity is 1, and its contrast at least 3:1 against the ground, in every state, in both
    signatures, on the radar and on the streets (C9; closes RC4, landed `d72ac390`).
  - The mark under it takes its state's glyph. A Distress whose fix is old, or has no readable time, is a full
    alarm around a hollow mark (09 §2b). A main-build Distress reads *DISTRESS · Kite · fix age unknown*.
- **It is always dated** (S2r F10). Its age, or *fix age unknown*, is printed on:
  - the card;
  - the map label;
  - the list;
  - the panel;
  - the arrow: *DISTRESS · Kite · 1.2 km from the middle · fix 40 s* (2.2 Take 1).
- **One fix, one age, everywhere.** It is the newest dated fix among the Distress's own and the position beats
  since, labelled *from their phone since* (RC3). A dated beat outranks an undated Distress fix. Retries join one
  card (RC2, fix-e `attempts`). The card's age is the map's.
- **It is never removed by silence.** Silence moves its mark to last-known, and the alarm stays until the existing
  answer and close rules end it.
- **It is never collapsed, merged or hidden by a clutter rule** (2.2 E4, E8).
- **With no position it is listed first**, with an edge row (RC5).
- **Order is Distress first, then `boardOrder`.** Freshness never orders (C20).
- **Nothing in S2 reads from or writes to the ladder.** `escalation/` imports nothing from `dating.ts`, and S2
  edits no file there (09 D11; §2.5).

### 2.9 Encodings and drawing

- **The copy deck is 03 §2.2**, re-cut to this table:
  - *old* is **stale**;
  - *live* is **fresh**;
  - *none* is **position-unknown**;
  - the lexicon list holds as written (no *late, missing, absent, lost, offline, dead, no signal* about a person;
    S2r *Forbids*). *Fix age unknown* and *no position since* describe a reading, not a person.
- **The glyphs are S6's**, inside these constraints:
  - shape and words, never opacity (C8);
  - no draining;
  - overdue and Assist carry a shape (C10).
- **Drawing is scheduled at `nextChange()`.** A 5 s re-derive-and-diff tick sends nothing when nothing changed
  (D11). A state change reaches the streets as one `updateData` by id (C22).
- **Panel slots and Follow are 03 §2.3–2.4.** Follow holds the camera on a stale fix, and says so. Edge arrows
  carry `reading()` (2.2 E5).

---

## 3. Acceptance criteria, and the tests that prove them

**Where each runs.**
- **Gate**: the deploy gate (`web/scripts/deploy-gate.mjs`). It runs core `verify` (check, build, test),
  watchtower `verify` (typecheck, test) and web `verify:deploy`. Web's runs `npm run check`, then `build`, then
  `test`, then `budget`, so a web test can read `web/build` (`web/package.json:32`).
- **Verify**: `npm run verify`, which adds `test:browser`. It runs pre-push only unless S2-Q6.
- **M**: this machine, the program's instrument.
- **Device**: the Redmi.

### 3.1 Criteria

Every gate row names its file (Eng A2). Files marked *new* do not exist yet.

| # | Criterion (threshold) | Test file | Runs in |
|---|---|---|---|
| AC1 | **The reader's error is bounded in both directions.**<br>**Corpus:** 09 §3's axes; 11 §3.3's fix-clock axis; sender stamp steps of ±30–900 s mid-session; **measurement lapses** (the first stamp after each drop is unmeasured); live delays of 0, 5, 30, 74, 76, 90, 240, 975 and 3,600 s; skews −900 to +900; `self` null or right; `age0` error 0 or `−a0`.<br>**Three properties**, 0 violations each:<ul><li>**S2-P1, a regression guard, not evidence** (Eng F3): shown age ≥ (`created_at − at`) + (now − receipt). It holds by construction;</li><li>**S2-P1b, the dangerous direction:** on every live path, shown age ≥ true age − `min(delay, max(skew, 0) + 75)` − `a0` − 1 s. It kills *the anchor without its cap*: a correct clock delayed 90 s is under by 90 (Adv sim §I: 5 kills);</li><li>**S2-P1c, the other direction** (11 A3's dropped half): on every live path with `self` right, shown age ≤ true age + `max(0, −skew − 75)` + 1 s. It kills *a per-sender envelope under stamp steps*. If §3.4 adopts the older-only arm, P1c gains one allowance: the size of the step since the sender's previous live event, for one event.</li></ul>**Size:** about 1.2 M evaluations of a pure function, under 5 s here (LIKELY; Eng C4).<br>**Built artifact:** the same file also runs the corpus against `packages/core/dist/dating.js`, which core's `verify` builds before its tests | `packages/core/test/dating.enumeration.test.ts` *new* | **Gate** |
| AC2 | **Stored is never fresh, never live, never contact.** 0 stored-only copies drawn fresh; 0 stored copies setting `liveAt` or `last_contact`; last-known by `open + b + G + 1 s` for a person new to the screen. **A stored copy from a sender with a live sample is dated no later than `s + d_last + 15`. With none, and the stamp ahead of receipt, its words carry no clock time.** That kills *stored dated at receipt, still marked about* (Adv F4) | `packages/core/test/dating.state.test.ts` *new* (gate); `web/e2e/freshness.spec.ts` F3 *new* (Verify) | **Gate**; Verify |
| AC3 | **Monotone, with a written oracle** (Eng F4). Each of 18 messages from one sender carries a true taken-at, a true sign time, a skew that may step between messages, live or stored, and a delivery time. Over every delivery order of length ≤ 3 (18 + 18² + 18³ = 6,174 sequences), after each delivery:<ul><li>no id's dated fix ever moves later;</li><li>the held fix is never older, in true sign time, than the newest delivered live message by more than 75 s. A stored message holds only by T5;</li><li>**payload order:** a stand-down signed after a beat is applied after it, including 30 s after a back step of 600 s (Adv F8);</li><li>a fast sender's stored copy never displaces a live fix on receipt alone (Eng S4).</li></ul>0 violations | `packages/core/test/dating.order.test.ts` *new* | **Gate** |
| AC4 | **Nobody leaves before last-known, or on silence. Nobody gets younger without news.** Absent before L: 0. Removed other than by T7: 0. **Property J:** no state moves to a younger band without an event new to this screen; resubscribe and reconnect re-deliver the same copies (Adv F3). The watch's L is K × e, never a fixed 180 | `packages/core/test/dating.state.test.ts` | **Gate** |
| AC5 | **Silence never escalates.** Elapsed time alone changes only `reading()`. It never changes board `state`, `asking`, order, `last_contact`, `routine_due` or `expected_until`. **Nothing under `escalation/` imports `dating.ts`** | `packages/core/test/dating.state.test.ts` (A5); `packages/watchtower/test/separation.test.ts`, extended (the import rule) | **Gate** |
| AC6 | **An unreadable time is unknown.** 11 values give `fixBasis = 'unknown'`, stale, *fix age unknown*: `"x"`, NaN, ±Infinity, `1e15`, −1, null, `{}`, a missing `at`, an interval over 86,400 s, and an interval below −120 s (Adv F9). 0 fresh | `packages/core/test/dating.state.test.ts` | **Gate** |
| AC7 | **One function** (Eng F6). An AST scan, using TypeScript's compiler API, over `packages/*/src` and `web/src`. It finds no subtraction or comparison with an operand that reads `created_at`, a payload's `at`, `position_at`, `checked_in_at`, `expected_until`, `until` or `heard`, outside `packages/core/src/dating.ts`. The allow-list sits in the test, one reason per entry:<ul><li>the daemon's and the executor's stamp windows (`watchtower.ts` and `executor.ts` `onEvent`), which are acceptance and not dating;</li><li>`watch-state.ts` (the `10910` tolerance, unchanged);</li><li>`measured-clock.ts` and `signing-clock.ts` (the clock itself);</li><li>`board.svelte.ts` `newer` (the `10910` claim order).</li></ul>`distress-card.ts` `cardFix` is **not** on it. The branded types reject `now − created_at` | `web/src/lib/map/one-reading.test.ts` *new*; `npm run check` | **Gate** |
| AC8 | **Constants and prose agree.** The §2.1 lattice holds, and *three minutes* and *fades from a minute* are gone from comments, test names and docs. The map.md sentence waits on S2-Q4 | `packages/core/test/dating.constants.test.ts` *new*; `web/src/lib/map/map.test.ts`, extending LC4's doc-sync case (`44f60e59`) | **Gate** |
| AC9 | **Paint follows the table.** For every state, the streets expression (MapLibre's style-spec evaluator) and the radar give the same shape. Every visible state is at least 3:1. The alarm's opacity is 1 in every state, in both signatures. **Overdue is excluded until Q10 gives it a shape** (Eng S3) | `web/src/lib/map/blip-layers.test.ts` *new* | **Gate** |
| AC10 | **Deadlines are frame-free, on the box and on the phone board.** A sign-on and a check-in held 10 min are due back at their true time ± 5 s. The senders:<ul><li>uncorrected at −250, 0 and +250 s;</li><li>measured at a true −900 and +900 s, with S-6's sealed times.</li></ul>The phone board also takes an uncorrected +900 s, since it has no window. The box's `:662` and `:707` and `board.ts:139-140` are covered. fix-e as it stands is the named witness `open S2-S6` until S-6 lands | `packages/watchtower/test/intake-dating.test.ts` *new*; `web/src/lib/terminal/board-dating.test.ts` *new* | **Gate** |
| AC11 | **The box keeps its window, and the agent never acknowledges outside the executor's** (Adv F1, Eng B1–B3). Over stamp offsets of −1,000 to +1,000 s, and the daemon's and executor's receipts up to 30 s apart: **the daemon acting on a 20911 implies the executor acting on it**, for every `max_event_age_seconds` and `paging_window_seconds` the configs accept. Named cases:<ul><li>a live 20911 at +600 is refused by both, and logged;</li><li>at +285 the executor pages and the agent stays silent;</li><li>a captured 20911 or 20910 re-served 661 s after first receipt is refused by its stamp;</li><li>a 20910 replayed after a restart is refused by `Handled`.</li></ul>S2's change touches neither `relay-listener.ts` nor any file under `escalation/`. That is checked at review; AC5 holds the import half | `packages/watchtower/test/window-agreement.test.ts` *new*; `packages/watchtower/test/handled.test.ts` and `slow-clock.test.ts` (existing) | **Gate** |
| AC12 | **Mixed fleet, each writer held to its own residual** (Adv F2, Eng F2, M2).<br>**Writers:**<ul><li>main `273b3cc4`: no `at`, re-sending a frozen fix every 240 s;</li><li>field-native `827a58f`: `created_at = at`, and at its slowest screen-off schedule;</li><li>fix-lane `e7add04d`: `at` on the provider clock;</li><li>fix-e `67754c5e`: measured `created_at`, sealed times on the wall clock;</li><li>the candidate: S-2 and S-6.</li></ul>**Readers:** main's board `apply` and validator; the candidate's board, presence, blips and daemon.<br>**Assertions for new readers:**<ul><li>no `at`: never fresh, always *fix age unknown*;</li><li>field-native: under by at most 75 s;</li><li>`at` on the provider clock: R3, at most 75 s;</li><li>the candidate: R0 or R1 plus `a0`;</li><li>a living field-native phone at its slowest schedule never reads last-known on a new watch.</li></ul>**Expected failures:** fix-e as it stands fails AC10's interval cases (S-6). Old-reader cells assert their named, accepted values (RC11–RC13), not the bound.<br>**How it runs offline:** events are generated once from each writer's commit by a script outside the gate. They are checked in as `web/scripts/fixtures/compat/*.json`, and the gate reads those fixtures | `web/scripts/compat-matrix.test.mjs` *new* | **Gate** |
| AC13 | **Budget.** Terminal +3,000 B gzipped at most, net. **Root +0 B**: no first-paint chunk contains `dating`. The chunk graph is read from `web/build`, the built artifact | `web/scripts/budget.mjs`; `web/scripts/chunk-graph.test.mjs` *new* | **Gate** |
| AC14 | **One blip, one state, everywhere**, on the built artifact. A seeded watch: fix ages of 10, 120, 400 and 1,500 s, each heard live, stored or lapsed; an off-board Distress with a 30-minute fix; a Distress with none; a main-build peer with no `at`. The radar `data-fresh`, the list's `data-fresh` and words, the panel's `Fix` and `Heard`, the floor row, the Distress card and the streets (a pixel probe after Follow) agree for **100% of ids**. After `setFixedTime(+200 s)` they move together | `web/e2e/freshness.spec.ts` F1, with 03's `freshness-words` and 09 T11 folded in | Verify; WebKit F1 |
| AC15 | **Distress precedence on the built artifact.** The card reads 30 min for a 30-minute fix, and still does after three retries. A newer fix wins, labelled. Off-board: no *place on record*. With no fix: the edge row. With no `at`: *fix age unknown* under a full alarm. The alarm's computed opacity is 1 in every state | `web/e2e/freshness.spec.ts` (09 T1–T5) | Verify |
| AC16 | **Peers and self.** A peer goes hollow and never away (F2). A replay is not *just heard* (F3, 12 §5.4). Skewed senders both ways (F4). Your own fix ages, and the page says when it stops (F5). A frozen fix on a peer reads stale (09 T8). GPS loss on self (09 T9) | `web/e2e/freshness.spec.ts` F2–F5, T8, T9 | Verify; WebKit F5 |
| AC17 | **Reach.** From `/` through the Field Terminal link to `/terminal/`, then Map: each of the five states is reachable and rendered. The same from the Watch screen, **including a Distress with no position, as its edge row and first in the list** (Eng §1) | `web/e2e/freshness.spec.ts` F0 | Verify |
| AC18 | **Wake.** Hidden 6 min, then shown: states are re-derived before the first frame, and again when the clock read lands | `web/e2e/freshness.spec.ts`, with 06 §3's hidden-page spec | Verify |
| AC19 | **Clocks on a relay with strfry's rules.** A Distress from a page at −90 s reaches the seeded watch: 100%, in 3 s or less when measured, within the ladder otherwise, and the cause is named. A holder at +600 s: fresh when measured; told when not | `web/e2e/freshness-relay.spec.ts` *new* (`playwright.relay.config.ts`, 08 §5's six chaos-relay journeys); M-05a | Verify; M |
| AC20 | **Living operators do not read gone; dead phones do not read fresh** (Eng F7). Thresholds, for every candidate parameter set:<ul><li>a living still sharer with at most one lost beat reads stale in **≤ 2% of minutes** and last-known in **0%**;</li><li>a living field-native phone at its slowest schedule reads last-known in **0%**;</li><li>a dead phone reads hollow by `S0 + 5 s` and last-known by `L + 5 s`;</li><li>a dead walker reads fresh for at most `gap + G + 5 s`;</li><li>a living still sharer changes state **at most 2 times an hour**.</li></ul>**The simulator:** M's seeded-night scenario (harness.md `watch-stale-mix`, extended by §3.4). Its oracle is the scenario's own beat schedule, so its 2% and today's 6% (03 C2) are model numbers until DM10 | M's sweep, results under `results/S2-sweep/` | M |
| AC21 | **The instrument bites.** 100% of 11 §3.7's mutants, plus S2's (below), are killed, each by a named gate or Verify test | 11 §3.7's mutant script, with S2's added | M, per phase and on every S2 change |
| AC22 | **The device.** After 20 minutes in a basement, the card reads 20 min ± 1 (DM19). At −90 s the refusal names the clock (DM18). After airplane mode, the deaf line, and replays with their own ages (DM20). A stale blip is at least 3:1 on the real GPU (DM22) | the device job | Device, after L |

**S2's mutants**, beside 11 §3.7's ten, each with the test that must kill it:

| Mutant | Killed by |
|---|---|
| The anchor without its cap | AC1 P1b |
| Stored copies set `liveAt` | AC2 |
| Stored copies dated at receipt, still marked *about* (Adv F4) | AC2 |
| A per-sender envelope under stamp steps | AC1 P1c |
| The alarm inside the state's opacity | AC9 |
| K × b replaced by a fixed 180 on the watch | AC4 |
| Order by `created_at` across a step | AC3 (payload order) |
| A missing `at` dated as sent (Adv F2) | AC6, AC12 |
| `open` moving makes someone younger (Adv F3) | AC4 (property J) |
| The daemon accepting a 20911 the executor refuses | AC11 |
| A sealed time on the wall clock while `created_at` is corrected | AC10 |

### 3.2 M's checks, changed and added

**Changed.** `distress-in-viewport` and `-at-open` stop counting the alarm drawn at 0.7 or 0.6 as seen
(harness.md, *The Distress check*). Under §2.8 a faded alarm is a finding, so it becomes `alarm-full-strength`.

**Added.**
- **`freshness-consistent`**: the radar and list `data-fresh` agree per id with the scenario's truth.
- **`age-printed`**: the Distress's age, or *fix age unknown*, is in the DOM on the card, the list and the arrow.
- **Scenario `watch-clock-skew`**: a holder at +600, measured and not; senders at −50 and +600. This is the
  environment matrix's *a clock 10 minutes off* (harness.md, *What M cannot see*).
- **Scenario `watch-stale-mix`**: AC14's seed, plus a main-build peer and a field-native phone at its slowest
  schedule, so that W can run on it.
- **Scenario `hostile-hold`**: a relay that holds a dying phone's last beat and delivers it live 240, 900 and
  975 s later, with the sender measured, lapsed and unmeasured (sim §D2).

**Nightly:** 10,000 rotating-seed runs per property for 7 nights, with seeds logged (11 §7.2).

### 3.3 W and X (the D1 tier requires all three instruments)

- **W** runs at the sweep's two finalists only, with the Team Lead and Skeptic cards in pixel-only mode. The
  questions:
  - *Does hollow read as "call first"?*
  - *Does dashed read as "silent", and never "in trouble"?*
  - *Would you trust this age?*
  - *Does "fix age unknown" read as "call first", and never as "they're fine"?*
- **X** runs the adversary and absent-party cards:
  - a relay replaying stored copies, and holding a last beat (`hostile-hold`);
  - a peer declaring `every = 900` to stay live (the cap and S0 hold);
  - the lexicon scan.

  Their findings are defects or owner questions, never votes.

### 3.4 Pre-registered: the sweep and the bake-off

**The seeded night (M).**
- **Who:** 20 operators for 8 hours: still, walking, indoors (refix fails), screen-off and dead at random times.
  The mix includes main-build peers with no `at`, and field-native phones at their slowest screen-off schedule.
- **Clocks:** senders at −50 to +900, measured and unmeasured, with measurement lapses at every wake under the
  stopped-monotonic premise. One holder at +600, measured and not.
- **Relays and screens:** strfry's 300 s store; reloads; one `hostile-hold` relay.

**Pass thresholds:** AC20's, for every candidate parameter set in §2.1, including `e_u`.

**Choosing.** Among the sets that pass, the simplest wins: fixed constants beat cadence-relative ones, and a tie
goes to the simpler (program §2). If none passes, the result goes to the owner sitting with the curves.

**The bake-off** (revised for Adv F5 and §6.11).
- **Arms:**
  1. the anchor, §1.3, with the cap at 75 s;
  2. the anchor made **older-only** by the last live sample: `fix = min(anchor, s + d_last + 15) − i` (sim §K);
  3. 09's envelope at C = 60;
  4. 05's `m`, the minimum over the last 8 live events.
- **Corpus:** AC1's enumeration with steps and lapses; 08's 13 timelines; 11's A1–A6; the seeded night;
  `hostile-hold`.
- **Premises:** each arm runs twice, once with monotonic time stopping in sleep (steps at every wake) and once with
  it counting through sleep (steps only at clock sets and re-measures). **DM9 picks which result applies.** If DM9
  has not run, both must agree for a change to be adopted.
- **Scores:**
  - **(a)** any case younger than the sender's own phone said. Every arm passes by construction, so a failure is
    a bug;
  - **(b) R1 exposure:** the total seconds shown younger than the truth over the delayed and replayed live
    corpus;
  - **(c) false-older:** the seconds shown older than the truth, and false-stale minutes on the seeded night;
  - **(d)** state changes per living still sharer per hour.
- **Decision, pre-registered:**
  - **Arm 2 is adopted** over arm 1 if it cuts (b) by at least half and adds at most one false-stale state change
    per sender per dropped measurement.
  - **§1.1 reverses** to arm 3 or 4 only if that arm beats the better of arms 1 and 2 on (b) by half and has at
    most 2× its (c).
  - Otherwise arm 1 stands.

---

## 4. Spec changes, the wire, and mixed fleets

### 4.1 Spec and narrative edits

These are on `relay/integration`'s docs. The spec wins, and narrative is fixed to it.

| File | Change |
|---|---|
| `docs/spec/signals.spec.md`, a new section *Dating and freshness (reader rules)* | §1.3's rules and §2's table, written **once**. map.md, watch-state and code comments cite it.<br>**It deletes, in the same commits that wire `dateEvent` into each consumer** (release step 1; Eng C2):<ul><li>`blips.ts`'s `BLIP_*`, `freshness()` and `fixTime`;</li><li>`peerFixTime`'s garbage-to-`heard` path (`blips.ts:240-243`, Adv F12);</li><li>presence's `skewOf` and `buddyState`'s skew. `buddyState` is called only by `presence.svelte.ts`, never by the daemon (VERIFIED);</li><li>the board's `min(fix.at, pressed)` (`board.svelte.ts:1499-1514`);</li><li>fix-e's `distress-card.ts` `taken()` (`:35`);</li><li>the prose number in `Radar.svelte`.</li></ul>field-native's `FRESH_SECONDS = 120` (08 F15) goes with field-native's own release. Net rules: fewer (C1) |
| `signals.spec.md` `Position` (`:276-277`; core `signal.ts:17-27`) | `at` is `created_at` less the fix's age on the stamp clock, and a reader reads the interval, never the instant. A missing `at` means *age unknown*. Add an optional `every` (seconds, clamped [15, 900] by readers) |
| `signals.spec.md`, every sealed absolute time (S-6) | `checked_in_at`, `expected_until`, presence `until` and `position.at` are on the clock `created_at` is stamped on. A reader reads each as an interval from `created_at` |
| `signals.spec.md` *Additive* (`:229`) | One sentence carrying 12 §1.1's four rules: additive and sealed; the reader clamps; readers before writers by one night on navcom.app and every APK; an unknown `t` is ignored by name |
| `signals.spec.md` §20913 *Rules* (`:382`) | *"Relays do not store ephemeral events"* is false on strfry, which keeps them 300 s and replays them before EOSE (S2r §1.12). Replace it with: a stored copy is dated by its stamp, never as heard now, never as contact |
| `signals.spec.md` `position` (`:283`) | Add: the watch keeps **phone heard** apart from `last_contact`, worded *phone last heard*, never *last contact*. Decided by doctrine (§7, formerly S2-Q2; 08 §8) |
| `docs/spec/watch-state.spec.md` (`:185-188`) | `position_at` is dated by the reader rules. Deadlines are read as what was left, by intervals (RC37). **The box's event-age window is unchanged and applies to every event on its raw stamp. Revision 1's *never drops a live event for its stamp* is withdrawn.** The daemon answers a Distress only inside 270 s either way, inside the executor's window (§2.5). The `10910` tolerance is unchanged (08 E2). *"A client SHOULD say which it is"* gains: a phone measured or refused at more than 60 s behind says so beside the watch state (RC8) |
| `docs/design/map.md` §9 (fix lane `:1060-1068`) | Owner-decided text, so S2-Q4. *"fades from a minute, … hollow once nothing has been heard for five"* becomes: aging from the person's own updates, hollow at five minutes of fix age or when its age is unknown, dashed past three of their own beats of silence. Shapes, not fading. Status and the map agree at 180 s for peers |
| `docs/product/data-tiers.md` (05 F11) | Live state is held in memory (presence, heard times, `self`, `d_last`, `prevFix`), and a wipe and a burn end it |
| `docs/product/what-leaves.md` | The `Date` read on the `/version.json` the app already fetches. The shell's cross-origin read, as S2-Q1 decides. `every` is sealed |

### 4.2 The wire

- **Required: none.** `position.at` exists, and normalisation keeps its meaning (*when the phone took the fix*)
  and puts it on the same clock as `created_at`. S-6 changes which clock the sealed times are on, not their
  meaning or their shape.
- **Optional, additive, sealed:** `Position.every`. About 14 B of plaintext, and **0 B on the wire** once NIP-44
  padding absorbs it, as `at` was (12 §4).
- **Not added:**
  - `build` on 20913 (08 X2): deferred until older-NavCom peers' fixes are common. Without it a reader cannot tell
    a normalised `at` from a provider-clock one, which is why R3 stays named (Eng §3.4);
  - `acc_m`: S3's.
- **Declined:**
  - a new kind or a cleartext version (12 §1.4, *Rejected*);
  - non-ephemeral or NIP-40-kept positions, which would mean persisting the board (12; S2r F13).

### 4.3 Mixed fleets (RC11–13, 12)

**The release order:**
1. **The reader rules.** They are one-sided, so they can ship at any time. The §4.1 deletions ride with them.
2. **The sender: S-6 together with S-2, and with or before fix-e's every-kind correction (`9f2171c8`).** No old
   reader is made worse:
   - integration's `min(at, pressed)` sees an `at` that is never after `created_at`;
   - main ignores `at`;
   - every old reader that compares a sealed time with `created_at` sees them on one clock again.
3. **`every`**, one night after its reader is on navcom.app and on every APK.
4. **The corrected stamps for every kind**, per S2-Q1, only together with step 2.

**The compatibility matrix** is AC12, with its writers, readers and fixtures as listed there.

**Accepted until the release line ships, named:**
- **RC11:** main's board reads field-native's kept fix as fresh. It closes only by shipping the reader to main.
- **RC12:** an older board resets an overdue clock on a restate.
- **RC13:** a spot report moves its reporter on an older board.
- **R3:** a writer whose `at` is on the provider clock reads up to 75 s young (Eng F2).
- **main-build operators read hollow, *fix age unknown*, on every new reader** until their phones load the new
  build. That is the truth about their data (invariant 7), and it ends as they reload.
- **RC10 on the box:** an unmeasured phone more than 300 s off is refused by the daemon and the executor alike, and
  reads the watch Dark (§2.5 B-1). It is closed at the source for measured phones.
- **An old box keeps RC10 and the frame-mixed `checkedInAt` until it is updated** (12 R4: its build is unknown).

**Stage L needs M16** (S2-Q5). Three things must agree:
- `version.json`'s commit;
- the APK's `versionName`;
- `origin/main`.

DM6 confirms that today they do not: the site is `273b3cc` and the phone `827a58f`.

---

## 5. Reach path and budget

### 5.1 Where a person sees each state

**The entry:** `/` → the Field Terminal link → `/terminal/` (Status). From there, Map, or Watch → Map. The APK uses
the same routes. AC17 tests it.

| State or signal | Operator's phone | The watch (phone or laptop) |
|---|---|---|
| fresh, aging, stale | Map: the mark, the list row, the panel's `Fix` and `Heard`. Status: peer rows, *fix N min old · heard N s ago*, or *fix age unknown* | Watch: floor rows. Map: mark, list, panel, edge arrow (2.2) |
| last-known | Map: dashed mark (per S2-Q3). Status: *nothing heard since 21:06* | Map: dashed until stand-down, close or wipe. Floor row |
| position-unknown | Status: row with its cause. Map: list row. Self: *Refused*, *No fix* | List row. A Distress: the edge row and first in the list (AC17) |
| Distress | Their own Distress screen: the cause of a refusal, in words (fix-e) | Card age, map alarm, arrow, list first |
| Clock qualifiers | Status, once: *this phone's clock is about 3 min behind*. The Distress screen on a refusal | The selected panel, per person. Status for the holder's own clock |
| Deaf | One line on Status and the map | The same |

The box has no screen. Its log names each drop: the stamp window, and the agent's Distress window (B-2).

### 5.2 Budget lines

| Line | Today | S2 moves it by | Read by |
|---|---|---|---|
| Terminal (gzipped) | 166,742 of 225,280 B (12 §4) | +1,200 to +3,000 B, net of §4.1's deletions. The per-relay window table is gone (0 B). `every` and S-6 add about 0.2 kB to the sender. LIKELY (08 §4: about 1.2 kB core plus 0.6 kB sender; 09 §4d: about 1.5 kB) | `budget.mjs`, gate |
| Root first paint | 60,495 of 61,440 B: **945 B of headroom** (12 §4, D17) | **0 B.** `/` imports nothing of `dating.ts` (VERIFIED: `routes/+page.svelte` imports no blips, presence or freshness) | `budget.mjs` and AC13's chunk assertion |
| `streets` (`scripts/lib/budget.mjs:461`) | — | ≤ +300 B: paint expressions from the table (LIKELY) | `budget.mjs` |
| The watchtower package | — | A few lines in `watchtower.ts` and `board.ts`. Node, so not bundle-budgeted (Eng §1) | — |
| Wire, required | — | 0 B | `event-sizes.mjs` (12) |
| Wire, `every` | — | About 14 B of plaintext, 0 B on the wire | the same |
| Requests, browser | `/version.json` every 5–30 min (`update.svelte.ts`) | fix-e reads on terminal open, show, online, beside a Distress, and after a dropped measurement. At most 1 per 5 min while measured, and 1 per 30 s while not (`READ_AT_MOST_EVERY_MS`, `RETRY_AFTER_MS`). S-7 adds no request: it waits on the read fix-e already starts | M `requests.json` |
| Requests, shell | none for time | +1 cross-origin GET to navcom.app at most every 5 min while measured, **only as S2-Q1 allows** | M, on the device |
| Redraws, an idle watch map | 2,880 `setData` an hour (C22) | About 135–180 an hour on deadlines (06 §1.2; 01 B) | DM22, 01 M-a |
| Storage | — | 0. Nothing persisted (C21) | M-05b |
| Gate time | — | About +10 s of properties (AC1 alone is under 5 s), and under 5 s for the matrix (11 §6, 12 §5) | the gate's receipt |
| Verify time | — | +2–4 min (LIKELY, 11 §6) | — |
| **The holder's download** (12 §4 asks this memo to set it) | About 53 MB/h at the design point: 10 walking, exact, 3 hybrid holders, 3 relays (arithmetic, LIKELY) | **S2 adds 0.** **Budget set here:** at most 28.8 MB/h, 50% of a 128 kbps link, leaving the rest to a Distress. S3 and Q2 meet it, with the base64 KEM saving as the deferred lever (12 §4). *A judgement; 06 measurement H confirms it or moves it* | 12 §5.3's fake-relay count; 06 H |
| Bursts per phone (12 §1.4) | One presence burst to 6 or more peers (RC14) | **Budget:** at most 5 events to one relay in 5 s, and at most 60 position events an hour to one relay from a still phone. The mechanism is S3's (C26) | 12 §5.3 |

---

## 6. What would change the decision, and what must run first

**This memo decides on LIKELY device premises, on purpose.** The model is built so that either outcome of DM9 and
DM10 leaves it standing. They set the parameters, and DM9 picks the bake-off's branch.

| If | Then | Likelihood today |
|---|---|---|
| **The bake-off** (§3.4) meets arm 2's bar | The older-only last sample joins the live anchor; P1c gains its one-step allowance | LIKELY under the stopped-monotonic premise (sim §K: 960 s against a true 976). Not run |
| **The bake-off** finds an envelope arm better by its pre-registered margin | Revert to that arm, keeping §2 | Unlikely under either premise. Not run |
| **DM9:** monotonic time counts through sleep | Steps come only from clock sets and re-measures. The bake-off's counting-premise result applies, and R1's unmeasured case shrinks to phones that cannot measure | Stopping is LIKELY (09 §2a) |
| **DM9:** `fix.timestamp` for a cached fix is re-stamped at delivery, so `age0` reads 0 | On the share path `maximumAge` drops to ≤ 5 s (it is 30 s at `position.svelte.ts:184`), and `a0` with it | GNSS time for GPS fixes is LIKELY, VERIFIED in Chromium's source but not measured. Re-stamping: read the source first (S2-Q7) |
| **DM9:** `fix.timestamp` is GNSS time | Add S-2's GNSS term on the measured stamp clock, which closes R7. S-6's fast-phone regression on fix-e turns out to be the GNSS improvement | LIKELY for GPS fixes, unknown for network ones |
| **DM10:** still phones stop calling back, **and** the 10 s refix fails indoors often | Living still sharers read stale often. That is honest, but the sweep's 2% fails. Candidates: S0 at 600 (S2-Q4) or a longer `REFIX_TIMEOUT` | Callbacks stopping is LIKELY (03 I3-10; W3C allows it) |
| **The sweep:** no set passes | Drop cadence-relative aging for the fixed line, or move S0 (owner) | Unknown |
| **S-6 does not land with fix-e's every-kind correction** | S2-Q1 falls back to A for every kind that carries a sealed time | Owner and fix-e |
| **S2-Q1** is A or C, or the shell gets no source | R1 keeps its unmeasured ceiling. Under A or C, RC8 stays open: a living slow phone's beats are refused, so it reads last-known | Owner |
| **Field nights** show unmeasured phones more than 300 s off | Widen **together** the box's future side, both id memories (with a persisted one in the executor), and the `10910` tolerance. Never the box alone (§2.5 B-1) | Unknown |
| **Field nights** show many *about* readings or unmeasured fast holders | Revisit R-5 or the two-way exchange (§1.1, deferred) | Unknown |
| **Q3 C** (a coarse quantum over 240 s) | Coarse sharers read stale between quanta, by design. S2 reopens S0 for coarse fixes (D8's conditional) | S3's owner question |
| **W:** dashed or hollow reads as *in trouble*, or *fix age unknown* reads as *fine* | The encodings or words change, not the model | Unknown |

**Device measurements.**

| # | Before what | Kind |
|---|---|---|
| **DM9**: the fix's clock (`fix.timestamp − Date.now()`, GPS only and network only, automatic time off at ±5–10 min, a cached fix), **and whether `performance.now()` counts through screen-off sleep** | **Selects the bake-off's branch**; the sender's `maximumAge` | **State-changing: it sets the clock. Needs the owner (S2-Q7).** Its re-stamp half is first read from Chromium's source (agent work, read-only) |
| **DM10**: callbacks per minute, still for 10 min indoors and out, high accuracy on and off, with a walking baseline | **The sweep's priors and `G`** | **State-changing: sharing on, with an identity on the phone. Needs the owner (S2-Q7)** |
| DM18 (a clock at −90 and +600 s, a Distress to a **local** test relay with strfry's rules, never the commons or on-call) | Stage L | State-changing |
| DM19 (20 min in a basement, then a Distress to the test watch) | Stage L | State-changing |
| DM20 (20 min in airplane mode) | Stage L | State-changing |
| DM22 (the contrast of a stale blip on the real GPU) | Stage L | State-changing |

**Code reads owed before stage L, read-only:**
- `SharingSchedule.java:67-68`'s range, which sets `e_u`'s second candidate (Eng M2);
- Chromium's re-stamp path for cached fixes (S2-Q7);
- whether field-native's background signing reads the measured offset (S-3).

Already read, and read-only: DM1, DM3, DM4, DM6 and DM7. None changes S2.

**Nothing is to print a coordinate.**

---

## 7. Owner questions S2 raises

For the Phase 1 sitting, batched with S3's (program §6R). Two of revision 1's questions are gone, and four are
narrower.

**Removed, and what settles each:**
- **S2-Q2 (= Q11), two ages on the watch.** **Settled by doctrine: A.** Option B, fix age only, makes a living,
  still operator indoors read as gone. CLAUDE.md's anti-pattern *nothing marks an operator late or absent* rules
  that out, and program §0 puts doctrine above any vote. The spec edit (§4.1, `position`) goes to the sitting as
  information, not as a question (Eng §5).
- **S2-Q8, probe the commons relays' windows.** **Settled by arithmetic.** The cap is 75 s on every relay
  (§1.3), so no reading depends on a relay's window in the dangerous direction. What a lax relay leaves is
  false-older for slow senders (R5). The outward probe would change no reading, so it is withdrawn. A read-only
  NIP-11 `limitation` read can confirm R5's reach, if anyone wants it (Eng §5).

**S2-Q1 (= Q8): the corrected clock. fix-e has now built B (`9f2171c8`). Does it land?** The letters are the
reconciliation's.
- **A. Distress only.** This was fix-e's state before `9f2171c8`.
  - A Distress gets through.
  - A phone 61–900 s slow still has its presence, positions and check-ins refused. It reads last-known on every
    board, and its check-ins never arrive (RC8).
- **B. Every ephemeral stamp, as built, with S-6, and S-7 if fix-e takes it** *(recommended)*.
  - It closes RC8.
  - It removes a skew fingerprint shared across the throwaway wraps (08 F18).
  - R1 falls to about 108 s while measured.
  - **Without S-6, B mis-dates every sealed time by the correction (§1.4), so S-6 is part of B, not an option.**
  - The cost is a wrong `Date`, which is guarded (R4b).
- **C. Measure and warn, never correct** (04; `declined.md`'s *what is built instead*). The operator fixes the
  setting. Until then a Distress is refused, with the cause named.

**And in the shell** (folded in here; Eng §5). fix-e reads `navcom.app/version.json` from the APK
(`measured-clock.ts` `sourceFor`: `localhost` reads `DEPLOYED_VERSION`), so landing fix-e as built answers *yes*.
The choices are:
- **Yes.** Vercel learns that the app is in use, and from which address, at most every 5 min while measured. The
  shell already reads tiles there when the streets are not saved.
- **Only on a clock refusal.** A request happens only in the case it helps.
- **No** (12's recommendation). An Android 8 phone then has only the ladder, and a fast holder in the shell
  cannot be measured (R4).

**S2-Q3 (= Q7): a peer's last-known mark on an operator's phone.** This is the one genuine product call left on
the heard axis.
- **A. Kept for the tab**, dashed with its time, until reload, wipe, burn or stand-down (the fix lane's
  `44f60e59` with `3fa235e2`). It is a second bend of *never where you were*, and the mark has no end on a watch
  (Eng S1).
- **B. Gone at 180 s.** Status keeps *nothing heard since 21:06*, and a buddy's last place leaves the map.
- **C. Kept until the `until` they gave in their own presence, then gone.** The end is their own act.

*Planner's lean: C.* Its end is the person's own word, it is bounded, and it serves the buddy for exactly the
night they declared. The decision is the owner's.

**S2-Q4 (= Q9): map.md §9's freshness sentence, owner-decided text (2026-11-03). Now one choice, the tone.**
- **Option C, keep fading, is settled by evidence** (Eng §5):
  - opacity cannot meet AC9's 3:1 floor for every visible state (C8; harness.md measured a faded mark at 2.83:1
    in low signature);
  - still sharers age 74% of the time under it (03 C1, simulated).

  The sentence changes as §4.1 says. It is the owner's text, so it is signed off here.
- **A.** Stale in a cold tone (10: silence is not a warning).
- **B.** Stale keeps the warn tone (`+page.svelte:438`).

**S2-Q5 (= Q12): the release line.**
- **A.** Move M16 into Phase 1, and accept RC12 until a named date.
- **B.** Keep it in Phase 2. S2 then cannot pass stage L, and RC11–13 stay live while the Redmi shares.

**S2-Q6 (= Q15): the relay runner runs `test:browser` on every push to integration and publishes a receipt.**
- **Before the sitting** (Eng §5): time `test:browser` once on this machine, so the cost is a measurement and not
  revision 1's LIKELY +2–4 min. That is local, read-only agent work.
- **A.** Yes: AC14–AC19 run before `main`, without reopening CI (9.9).
- **B.** No: they run before a push and in M only.

**S2-Q7: authorise DM9 and DM10 on the Redmi.** Narrowed: DM9's re-stamp half is read from Chromium's source
first, and the bake-off no longer waits on DM9, because it runs both premises.
- **A. Now:** the sweep runs on measured priors, and DM9 picks the bake-off's branch before the kernel lands.
- **B. After L, on the candidate build:** S2 ships on §6's LIKELY premises. A change is adopted only where both
  premises agree.
- **C. Decline:** the premises stay LIKELY. `G` and `maximumAge` stay modelled, and R7 stays open.

---

## 8. Order of work, and what this absorbs

1. **On the fix lane now, with their tests.** These are the interim that this memo's kernel adopts:
   - fix-e: the Distress card by fix time, attempts joined; the clock for every kind. **`9f2171c8` does not reach
     main without S-6 and its test (§1.4).** S-7 is recommended;
   - landed: RC4 (`d72ac390`), RC42 (`27934bef`).

   One caveat stands: fix-e's card dates by the board's `fixAt`, which is in the sender's frame. That is strictly
   better than receipt (09 §4b B), and the kernel replaces it.
2. **Core `dating.ts`**, with AC1–AC9 in the gate. Then wire presence, the board, blips, Status and the card. The
   §4.1 deletions come with each.
3. **The box:** B-2's Distress window and B-3's deadline intervals, with AC10 and AC11. Nothing under
   `escalation/` changes, and `relay-listener.ts` does not change.
4. **The sender:** S-2 normalisation (if it did not ride with S-6), then `every` one night after its reader.
5. **The paint and words** (AC9, AC14–AC18), on S6's glyphs.
6. **M, W, X and the device**, after S2-Q7 and stage L.

| Finding | Where it ends |
|---|---|
| LC3 | Fixed (`fe3fa31d`). Self reads through `reading()` |
| LC4 | Fixed for the tab (`44f60e59`). The heard axis replaces the presence cutoff. S2-Q3 |
| LF4 | Fixed: the board side (RC7) by the anchor, the peer side already (`875c0188`) |
| LF5 | Fixed (`51f23adf`), with RC4 (`d72ac390`) |
| LF11 | Incomplete (RC9). Closed by the stored anchor and *about*, older-only by `d_last` |
| LF12 | Closed in both directions on strfry. R5 names a lax relay |
| *Three minutes* | Gone from map.md. `Radar.svelte` and the test name are held by AC8 |
| RC1–RC4, RC7–RC9, RC30, RC37, RC39, RC42 | Fixed by this memo's rules. RC8 needs S2-Q1 B with S-6 |
| RC10 | **Closed at the source** (fix-e, measured stamps). **Accepted on the box** for an unmeasured phone more than 300 s off, which reads the watch Dark (§2.5) |
| RC11–RC13 | Accepted until M16 (S2-Q5) |
| *New:* the frame mix on fix-e (S-6) | Blocks `9f2171c8` from reaching main until S-6 lands; named witness `open S2-S6` |
| *New:* the agent acknowledging a Distress outside the executor's window when the configs differ | Closed by B-2 |

**For the decision log:** `S2 freshness and dating | decided (P2), revised after V (rev 2) | 2026-12-22 |
S2-decision.md; S2-skeptic-adversary.md; S2-skeptic-engineering.md; reconciliation D5, D6, D8, D9, D11–D14
resolved | box window kept; S-6 gates fix-e 9f2171c8 | S2-Q1, Q3–Q7`.
