# S2 decision: freshness and dating of positions

**Written 2026-12-22** by the S2 planner (stage P2, program
[`map-program-2026-12-22.md`](../../../map-program-2026-12-22.md) §1, §4A). **Tier D1.** This memo goes next
to stage V: two skeptics and the red team.

**What it rests on.**
- The reconciliation: [`reconciliation.md`](reconciliation.md). Its consensus (`C#`), dissent (`D#`), defects
  (`RC#`), owner questions (`Q#`) and device measurements (`DM#`) are cited, not restated.
- The twelve audits beside it, cited as `08 §2.2`.
- Research: [`S2-freshness.md`](../../research/S2-freshness.md) (`S2r F#`, *Take*, *Forbids*) and
  [`2.2-edge-arrows.md`](../../research/2.2-edge-arrows.md) (`2.2 E#`).
- Device facts: [`decision-log.md`](../../decision-log.md), the DEVICE rows.
- Code, read-only:
  - `maps/fix-lane` at `3c3eb618` (`~/relay-work/wt/fix-a`). It includes the wipe and still-beat merges, so
    it is later than the reconciliation's `ccd44daf`.
  - `maps/fix-distress-clock` at `ff595bba`, plus its uncommitted Distress-card work (`~/relay-work/wt/fix-e`).
  - `maps/fix-batch-2` at `3c3eb618`, with no changes yet (`~/relay-work/wt/fix-f`).

**Marks.** **VERIFIED** means read at file:line, or measured. **LIKELY** means reasoned from sources or code
and not measured. *This memo's own* marks reasoning that no audit made.

**Nothing was built, run, committed or measured for this memo.** The memo itself is the only file written.

---

## 0. The decision

1. **Ages travel as intervals, and every reader adds them to one anchor on its own clock.**
   - The sender normalises `position.at` to `created_at` minus the fix's age, measured on a monotonic clock
     (09 §2a). This is the research's *send ages, not timestamps* (S2r F4), carried on the field that
     already exists. **No wire change is required.**
   - The reader dates each event by an anchor:
     - **live:** receipt, never later than the relay's acceptance window allows the stamp;
     - **stored:** the stamp, never later than receipt, marked *about*, never fresh.
   - The fix is the anchor less the interval (08 §2.2).
   - **No per-sender learned offset dates anything.** §1.1 gives the reason, and the decisive one is new:
     the measured clock now steps senders' stamps by design (fix-e), and a minimum envelope carries a step's
     bias for the rest of the session.
2. **One function and one table, in core.** `packages/core/src/dating.ts` holds `dateEvent()` and
   `reading()`. Every surface reads them:
   - the streets, the radar, the list, the panel, Status, the board, the Distress card and the edge arrows;
   - the box's intake.

   **The root never imports them.**
3. **Two axes per person, five states, one overlay.**
   - **The fix axis** is position validity. Its hollow line is absolute: 300 s, as decided in map.md. Its
     aging line is cadence-relative: the sender's own recent update gap plus a grace.
   - **The heard axis** is stream liveness, and it is cadence-relative. Silence past K × the sender's own
     beat is last-known, with K = 3 as the prior (research: 3–6×).
   - **The states** are fresh, aging, stale, last-known and position-unknown.
   - **The Distress is an overlay** at full strength that no state touches. It is always dated, and never
     removed by silence.
4. **Nothing about freshness ever moves a board state, an order, `last_contact`, a deadline or the
   escalation ladder** (invariant 3; C20; A5).
5. **The numbers are swept, not argued.** Section 2.1 gives the priors. Section 3.4 pre-registers the
   sweep and a bake-off that can reverse §1.

---

## 1. The dating model

### 1.1 The dissent (D5), resolved

| Criterion | **05 / 09: per-sender learned offset** (lower envelope of live `recv − created_at`, capped at C = 120 s) | **08: interval plus anchor** (live: `min(recv, stamp + window + 15)`; stored: `min(recv, stamp)`, *about*) |
|---|---|---|
| A live event, normalised sender | Shown younger by at most the smallest transit, once two live samples exist. Unchecked before that (09 §3: worst 5 s while checked) | Shown younger by at most this delivery's transit, which the window bounds to 75 s when the sender's clock is right (08 §2.3). **Residual R1** below covers a fast sender |
| A stored copy | Offset capped at ≤ 0. *Unchecked*, and can draw fresh | **Never fresh.** *About.* Last-known one beat after listening began (08 R-1, R-4) |
| State per sender | `dmin` and a count, in memory | None beyond the latest event |
| **The sender's stamp clock steps** | **A backward step of X biases every later fix X older for the rest of the session.** A forward step re-dates every held fix X older, because `dmin` only falls (09 T5). Older is the safe direction, but this is a persistent false-stale exactly on the phones the correction helps (*this memo's own* arithmetic; 09's model has no sender-step axis) | Each event is judged alone, so a step carries no bias |
| The receiver's own skew, unmeasured | Absorbed into each offset | The window cap compares the sender's stamp with this clock. A receiver more than 75 s fast reads everything older, which is safe, and is told so (§2.6) |
| A relay with no window (`relay.snort.social`, memlay; S2r §1.12) | A slow sender is capped at C and reads older by skew − C | Window unknown means the anchor is receipt, which is exact |
| Fit with the fix lane | Presence uses one skew sample (RC9) | Peers already read `heard − interval` (`blips.ts:202-210`) |
| Evidence | 142,296-case enumeration, 0 cases shown younger than the phone said (09 §3) | 13 timelines (08 §2.3). **Not yet run through 09's enumeration** |

**Why sender steps decide it.** `maps/fix-distress-clock` (`5e41fe39`) stamps on a measured offset only at
30 s or more (`signing-clock.ts` `CLOCK_APPLY_FROM_SECONDS`). It drops the offset once wall and monotonic time
drift more than 2 s apart (`measured-clock.ts` `MOVED_AFTER_MS`), which includes a phone that slept: its
monotonic clock stops (LIKELY, 09 §2a). So a corrected phone's stamps step back by the correction on each
sleep, and forward on each re-measure. Under the envelope those are permanent offsets.

**The verdict.** 08's rule is the reader. Its one cost is the fast-sender residual (R1), which the corrected
clock shrinks (S2-Q1 B). **It is decided on reasoning that is VERIFIED by arithmetic and LIKELY in effect.**
The bake-off in §3.4 is owed and can reverse it.

**What is taken from the seats that lost, and what is declined.**

| From | Taken | Declined |
|---|---|---|
| 09 | <ul><li>Sender normalisation (§1.4);</li><li>`max(wall, mono)` for every age (D6);</li><li>the qualifier words;</li><li>the enumeration as the gate's property suite (§3);</li><li>*a Distress enters at whatever band its fix earns* (09 T1)</li></ul> | The clock book; *clock not yet checked* as a state; C = 120 |
| 05 | <ul><li>The measured clock (now fix-e);</li><li>*deaf* as a screen-level qualifier (05 §1.2, RC30);</li><li>Live state cleared on wipe</li></ul> | <ul><li>Persisting the offset as a `device` field (05 §1.1). It stays in memory (C21), and a reload re-measures;</li><li>the per-sender `m`</li></ul> |
| 11 | Branded clock types, a non-finite time read as unknown, `data-fresh` on every row (11 §3.1) | — |
| 08 R-5 | — | **The fleet bound is deferred.** It works in the spike but has a constructible fool (08 R4). It triggers if field nights show unmeasured fast holders (§6) |
| 09 §4b | — | **The two-way time exchange is deferred** (same trigger) |

### 1.2 Whose clock each time is on

The types are branded, so `npm run check` rejects `now − created_at`. They cost 0 bytes at runtime (11 §3.1).

| Value | Clock | Type |
|---|---|---|
| `created_at` | The sender's **stamp clock**: its wall clock, plus its measured correction where S2-Q1 applies one | `SenderSeconds` |
| `position.at`, normalised (§1.4) | The stamp clock. `created_at − at` is the fix's age as the phone measured it | `SenderSeconds` |
| `position.at` from an older writer | The provider's clock: GNSS or system, unknowable (S2r §1.13; 08 F13) | `SenderSeconds`, untrusted |
| `checked_in_at`, `until`, `expected_until` | The stamp clock | `SenderSeconds` |
| `created_at − at` and the other differences inside one event | One clock, so skew cancels | `Interval` |
| Receipt | This device: `{wall: Date.now()/1000, mono: performance.now()/1000}`, read together | `LocalInstant` |
| Anchor, fix time, heard time, deadlines | This device, derived from receipt | `LocalInstant` |
| `self` | This device's offset from navcom.app's `Date` (fix-e `measured-clock.ts`). In memory only | `number \| null` |
| `window` | The relay's own acceptance bound for ephemeral kinds: strfry 60 s (VERIFIED in source, `C4`). Kept per relay software in core `relays.ts`; unknown is `null` | `number \| null` |

### 1.3 The single dating function

This lives in core `dating.ts`. It is pure, and it imports types only.

```ts
interface Evidence {
  created_at: SenderSeconds;
  received: LocalInstant;      // the first receipt across relays (08 X4)
  stored: boolean;             // before EOSE on its subscription (subscribe.ts:57-61 supplies it)
  window: number | null;       // the window of the relay it was first received on
  self: number | null;         // this device's measured offset, s (positive: this device is behind)
  fixAt?: unknown;             // position.at as received; validated here
  deadlines?: { until?: unknown; expected_until?: unknown; checked_in_at?: unknown };
}
interface Dated {
  sent: LocalInstant; sentBasis: 'live' | 'about';
  fix: LocalInstant | null; fixBasis: 'taken' | 'sent' | 'unknown';
  until?: LocalInstant; expected_until?: LocalInstant; pressed?: LocalInstant;
}
function dateEvent(e: Evidence): Dated;
function age(t: LocalInstant, now: LocalInstant): number; // max(wall elapsed, mono elapsed), ≥ 0 (D6)
```

**The rules.**
- **The stamp in this device's frame.** `s = created_at − (self ?? 0)`.
- **The anchor.**
  - Live: `sent.wall = min(recv.wall, window === null ? ∞ : s + window + 15)`.
  - Stored: `sent.wall = min(recv.wall, s)`, with `sentBasis = 'about'`.
  - Mono follows: `sent.mono = recv.mono − (recv.wall − sent.wall)`.
- **The fix** (08 R-2):
  - With no `fixAt`: `fix = sent` and `fixBasis = 'sent'`, worded *time sent, not taken*. This is an older
    writer.
  - With `fixAt` that is not a finite number, or an interval `i = created_at − fixAt` over 86,400 s:
    `fix = null` and `fixBasis = 'unknown'`, worded *fix time unknown*.
  - Otherwise `fix = sent − clamp(i, 0, 86,400)`.
- **Deadlines are what was left** (08 R-3; closes RC37):
  - `until = sent + (until − created_at)`, and the same for `expected_until`;
  - `pressed = sent − clamp(created_at − checked_in_at, 0, 86,400)`.

**Three properties hold by construction.** Each is a gate test (§3).
- **The anchor is never later than receipt**, so a wrong `self`, or a sender's clock, can only make a reading
  older or leave it alone.
- **An interval is never negative.** A fix is never dated after its own message.
- **A stored copy is never live.**

### 1.4 The sender

- **S-1. `created_at` is the moment of signing, on the stamp clock.** The scope of the correction is S2-Q1.
- **S-2. `position.at` is normalised** (09 §2a). At the callback the sender keeps `wall0`, `mono0` and
  `age0 = clamp(wall0 − fix.timestamp, 0, maximumAge used)`. At each send:
  - `age = age0 + max(Date.now() − wall0, performance.now() − mono0)`;
  - `at = created_at − ⌈age⌉`.

  A re-sent fix recomputes `at` from the same callback, so a frozen fix carries its true age by construction
  (LF4). `checked_in_at` is measured the same way from the press.
- **This supersedes fix-e's rule** that *a Distress's fix moves with the stamp only when the stamp moves
  earlier*. That rule is the safe interim: it reads older by the correction. Once ages are measured it is not
  needed.
- **S-3. The native path** (field-native) sends `at = stampNow − elapsedRealtimeAge`, from
  `getElapsedRealtimeNanos` (API 17, §3.6 correction of 12 X4).
  - It never compares `Location.getTime()` with `currentTimeMillis` (RC28).
  - Every native fix carries a time. None falls back to now (`internal/api.ts:46`; 08 S-4).
- **S-4. Refusals for time are classified and re-signed on the ladder**, never silently (C5; fix-e `ff595bba`,
  `clockRefusalOf`). The ladder's bound is 08 S-3: +120, +300, +600, +840. *No relay took it* stays the last
  word (invariant 2).
- **S-5. `every`, the longest this phone lets its fix go unrefreshed while sharing**, is written into
  `Position`. It is additive and sealed, and it ships one release after its reader (§4.3). Today it is 240 s
  for every browser writer (`session.svelte.ts:294`) and the schedule for screen-off native ones (12 X5).

### 1.5 Named residuals, and their bounds

| # | What stays unknowable | Bound | Said as |
|---|---|---|---|
| R1 | A **fast** sender's live event, delayed by a relay. The anchor is receipt, because `s + 75` lies beyond it | Understated by at most min(skew, delay). Skew is at most 900 s under strfry. With S2-Q1 B it is at most 30 s, the apply threshold, so the bound is about 105 s. **The heard axis ends it within L** | Nothing can tell it from news (09 §3, *the same bytes*) |
| R2 | A fast sender's **stored** copy, replayed until stamp + 300 (RC9) | *About*, with aging as its floor. Last-known one beat plus G after listening began: 90 s on a peer's phone, 270 s on the watch | *heard before you opened, about …* |
| R3 | An older writer's fix on the GNSS clock, with the phone's system clock slow | At most 60 s on strfry, which refuses a slower phone (C4) | *time sent, not taken* only where `at` is absent. Otherwise nothing, until normalisation ships |
| R4 | This device more than 75 s fast and unmeasured | Every reading is older by skew − 75. The safe direction | Status: *this phone's clock looks about N min ahead; ages here read older* (§2.6) |

---

## 2. The state table

### 2.1 Inputs and constants

**Per person, all held in memory and cleared at stand-down, close, wipe and burn (C21):**
- `fix` and `fixBasis`, from `dateEvent`;
- `prevFix`, the previous distinct dated fix;
- `liveAt`, the latest live anchor;
- `aboutAt`, the latest stored anchor;
- `every`, declared, or null;
- `asking`, the overlay;
- `cause`, for position-unknown.

**Per screen:** `open`, when this subscription first had a relay answering (`subscribe.ts` `onlisten` and
`listening()`). It is reset on resubscribe and on reload.

| Constant | Prior | Sweep (M) | Source |
|---|---|---|---|
| `S0`, the hollow line on the fix axis | **300 s** | 180, 300, 600. Moving it changes map.md's decided *five* (S2-Q4) | map.md §9; D8 |
| `G`, the grace for transit, acquisition and timer jitter | 30 s | 15, 30, 60 | 03 §2.1 |
| `e`, the fix ceiling | `every`, clamped to [15, 900]; else 240 | the cap: 600, 900 | S2r F5; 12 X5 |
| `A`, the aging line | `min(clamp(gap, 15, e) + G, S0)`, where `gap = fix − prevFix` in seconds, or `e` with no `prevFix` | **Control arm:** A = 60 fixed. Third arm: A = e + G | S2r F5; 03 C1; D8 |
| `b`, the beat on this channel | Peer's phone: 60 (`HEARTBEAT_SECONDS`). Watch: `e` | — | 08 R-4 |
| `K`, silence multiples | 3 | **watch:** 3, 4, 6. **Peers:** none. L stays core presence's own unknown cutoff (3 × 60 = 180 s), so Status and the map agree and the buddy's rule is not reopened | S2r §2 (3–6×); `presence.svelte.ts:30` |
| `L`, the silence line | K × b: **180 s on a peer's phone, 720 s on the watch** at e = 240 | follows K | — |
| Transit allowance in the anchor | 15 s | — | 08 R-1 |
| Interval floor | 86,400 s | — | 08 R-2 |

**The constants lattice** (11 A8) is a gate test:
- `FIX_STILL_SECONDS + REFIX_TIMEOUT + REFIX_MAX_AGE + 5 ≤ e_default + G ≤ S0`, which is
  240 + 10 + 5 + 5 = 260 ≤ 270 ≤ 300 (`position.svelte.ts:110-112`);
- every comment, test name and spec sentence that states a number agrees with the table.

**Why the hollow line stays absolute while aging and silence are cadence-relative.**
- *Hollow* means *call first*: the position may not be where they are (invariant 7). A 10-minute-old fix is
  10 minutes old whatever the sender promised.
- The systems the research measured at 3–6× age by **receipt** only (S2r F1, §2). What they call stale or
  lost is silence, which is this table's heard axis, not position validity.
- So the research's ratio lands on last-known. Aging lands on *older than this person's own recent
  updates*: a walker at about 45 s, a still sharer at 270 s. That removes the 74% aging noise (03 C1).
  *This memo's own* mapping. D8 left it open.

### 2.2 The states

The rules are evaluated top-down. The first that holds is the state.

| State | Condition | Drawn | Words: list row and accessible name (map label in brackets) |
|---|---|---|---|
| **removed** | Stood down; this phone's stand-down, wipe or burn; the board closed (T7) | Nothing. A selected panel keeps its cause line (03 §2.4) | *Stood down 21:04* (panel only) |
| **position-unknown** | No valid position: not shared, refused, no fix yet, stopped sharing, or a Distress with none | No mark. A list row, and for a Distress an edge row (RC5) | *position unknown · not shared*, *· refused*, *· no fix*, *· stopped sharing 21:04*. Distress: *Distress · position unknown · last area: X* |
| **last-known** | (`liveAt` absent, or `now − liveAt ≥ L`) **and** (`aboutAt` absent, or `now ≥ open + b + G`) | Hollow, dashed, at the last fix. No heading, no trail head (S2r F7) | *last fix 21:04 · nothing heard since 21:06* (*since 21:04*) |
| **stale** | `fixBasis = 'unknown'`, or `age(fix) ≥ S0` | Hollow, a stroke of at least 2 px, at least 3:1, cold (S2-Q4) | *fix 9 min old · heard 20 s ago · call first* (*fix 9 min*) |
| **aging** | `age(fix) ≥ A`, or nothing live from them since `open` (the stored floor) | Filled, with a thin outer ring. **Never opacity** (C8, D13) | *fix 3 min old* (no label: D12) |
| **fresh** | otherwise | Filled | *fix 40 s old* (no label) |

**Qualifiers are said and never change the state:**
- *about* (from a stored copy);
- *time sent, not taken*;
- *fix time unknown*;
- *their clock is about N min ahead*, from the latest live event when `s − recv > 60` and `self` is measured;
- *next fix by 21:15*, when `every` was declared;
- precision (S3);
- for self: *refused*, *no fix*, *no new fix since 23:41* (fe3fa31d).

**The overlays** never change the state, and no state changes them: Distress (§2.7), Assist, and overdue,
which is the board's own and gets its shape per Q10.

**Self:** `liveAt = now` always, so it is never last-known. The fix comes from `position.current` through the
same `dateEvent` with `stored = false`, and `e` is its own ceiling.

**Ages printed** (D12):
- the map label from stale on, rounded **up**;
- the Distress and the selected blip always;
- the list and the accessible name always;
- last-known as a clock time;
- `ago()` never reads a fresher band, and never more than 59 s younger (closes RC39).

### 2.3 Transitions, exactly

| # | From | Event | To |
|---|---|---|---|
| T1 | position-unknown | A valid fix, dated F | `state()` at once. **It may enter any state.** A Distress carrying an hour-old fix enters stale |
| T2 | any drawn state | Time reaches `F + A`, `F + S0`, `liveAt + L`, or `open + b + G` with no live event since `open` | The next state. Lower bounds are inclusive. **The next instant is computed** (`nextChange()`), so drawing is scheduled at it (D11) |
| T3 | any | A live event whose dated fix is later than the held one | Replaced. Re-evaluated, so it may go younger |
| T4 | any | A dated fix at or before the held one, or a repeat id from another relay | Fix unchanged. `liveAt` moves only for a new live id, and only forward (08 X4) |
| T5 | any | A stored copy | Replaces the fix only if its dated fix is later. Sets `aboutAt`. **Never sets `liveAt`** (C3) |
| T6 | any | Their own sign-on restated with no position, or presence without one | position-unknown, *stopped sharing 21:04*. Their own act withdrew it (D9) |
| T7 | any | Stood down; this phone's stand-down, wipe or burn; the board closed | removed. **Never on silence** (invariant 3) |
| T8 | — | This phone hears nothing: `listening()` is empty | States continue honestly. One screen line, *No relay answering here since 02:10; what's shown is from before* (05 deaf, RC30). On reconnect, `open` resets |
| T9 | — | `visibilitychange`, `pageshow`, resume or `online` | Every state is re-derived before the first frame (C7) |

**Ordering within one sender** (*this memo's own*; S2r F11):
- **A stamp is not an order once the stamp clock can step** (§1.1). Live events are ordered by their dated
  anchor.
- Two live events whose anchors fall within `window + 15` of each other are ordered by `created_at`, because
  the sender's clock agrees with itself over seconds.
- Stored copies are ordered among themselves by `created_at`, and never overwrite a live one.
- This replaces `at` as presence's order key (`presence.svelte.ts:49`) and the board's claim order
  (`board.svelte.ts:1222`) for 20910 and 20913.

### 2.4 Stored and replayed events

| Case | Read as | Source |
|---|---|---|
| Before EOSE (strfry keeps ephemeral kinds for 300 s, by stamp) | The anchor is `min(recv, s)`, *about*. Never fresh, never `liveAt`, never a clock qualifier, never contact | S2r §1.12; C3; 08 F1, F8 |
| A reload | A new subscription, so every copy is stored again: *about* (08 F16) | — |
| A reconnect inside one subscription | Repeats are dropped by id. New stored copies are *about* (`subscribe.ts:168-177`) | 08 F16 |
| A live copy forwarded late (a syncing relay) | The anchor is at most `s + window + 15`, so it reads its true age. The residual is R1 | 08 S8 |
| A Distress stored before the watch opened | Dated *about*, and its card reads *raised about 4 min ago*. **The overlay is full strength regardless** | — |
| The box's intake | `dateEvent` as above. **A live event is never dropped for its stamp** (closes RC10, LIKELY). The box's 300 s window keeps its job, refusing old replays after a restart. It applies only to stored copies, measured on the anchor, and each one it drops is logged. A late live Distress reaches the ladder: it fails loud, not silent (09 D10) | 08 R-7, reversed here: the box adopts the reader, not the phone the box's drop |
| The watch state `10910` (replaceable) | Unchanged. `watch-state.spec.md:46-65` already reads stale or future copies as Dark | — |

### 2.5 Sweep, bake-off and the pre-registered decision

These are in §3.4.

### 2.6 Clock skew, both ways

| Who is off | Today, on the fix lane | Under this memo | Bound |
|---|---|---|---|
| Sender slow, up to 60 s (strfry accepts it) | The board hollows a fresh fix (LF12) | Intervals cancel; the anchor is receipt | Transit |
| Sender slow, more than 60 s | **Refused outright**, Distress included (C4, RC8) | Corrected stamps (S2-Q1) or the refusal ladder (S-4). Dating unaffected | Ladder: at most 4 extra attempts (08 S-3) |
| Sender slow, on a relay with no window | Read stale | `window = null`, so the anchor is receipt: exact | Transit |
| Sender fast, up to 900 s | The board understates a frozen fix by the skew (RC7). A stored heartbeat reads *just heard* (RC9) | Live: exact. Stored: R2 | R1, R2 |
| This device slow | Board fine; peers fine | Anchor is receipt | — |
| This device fast, measured | The whole board hollow (08 S7a) | `s` is shifted by `self`; exact | — |
| This device fast, unmeasured | The whole board hollow | Older, and said on Status when live events from **two or more** senders all arrive with `recv − s > window + 15`, which strfry makes impossible unless this clock is fast. **Detected, not corrected** (R-5 deferred) | R4 |
| This device's clock steps | Ages jump (09 D9) | `max(wall, mono)` elapsed. A step back never makes anything younger | — |
| A wrong `Date` (a captive portal) | — | HTTPS only, under a 5 s trip, cap 900, dropped on *created_at too late* (fix-e). In the reader a wrong `self` can only make things older (§1.3) | — |

### 2.7 Distress precedence

- **The alarm is an overlay**: the ring in `--t-alarm` plus the word DISTRESS.
  - Its computed opacity is 1, and its contrast at least 3:1 against the ground, in every state, in both
    signatures, on the radar and on the streets (C9; closes RC4; fix-f in progress).
  - The mark under it takes its state's glyph. A Distress whose fix is old is a full alarm around a hollow
    mark (09 §2b).
- **It is always dated** (S2r F10). Its age is printed on:
  - the card;
  - the map label;
  - the list;
  - the panel;
  - the arrow: *DISTRESS · Kite · 1.2 km from the middle · fix 40 s* (2.2 Take 1).
- **One fix, one age, everywhere.** It is the newest dated fix among the Distress's own and the position
  beats since, labelled *from their phone since* (RC3). Retries join one card (RC2, fix-e `attempts`). The
  card's age is the map's.
- **It is never removed by silence.** Silence moves its mark to last-known, and the alarm stays until the
  existing answer and close rules end it.
- **It is never collapsed, merged or hidden by a clutter rule** (2.2 E4, E8).
- **With no position it is listed first**, with an edge row (RC5).
- **Order is Distress first, then `boardOrder`.** Freshness never orders (C20).
- **Nothing in S2 reads from or writes to the ladder.** `escalation/` imports nothing from `dating.ts`
  (09 S3-boundary, D11).

### 2.8 Encodings and drawing

- **The copy deck is 03 §2.2**, re-cut to this table:
  - *old* is **stale**;
  - *live* is **fresh**;
  - *none* is **position-unknown**;
  - the lexicon list holds as written (no *late, missing, absent, lost, offline, dead, no signal* about a
    person; S2r *Forbids*).
- **The glyphs are S6's**, inside these constraints:
  - shape and words, never opacity (C8);
  - no draining;
  - overdue and Assist carry a shape (C10).
- **Drawing is scheduled at `nextChange()`.** A 5 s re-derive-and-diff tick sends nothing when nothing
  changed (D11). A state change reaches the streets as one `updateData` by id (C22).
- **Panel slots and Follow are 03 §2.3–2.4.** Follow holds the camera on a stale fix, and says so. Edge
  arrows carry `reading()` (2.2 E5).

---

## 3. Acceptance criteria, and the tests that prove them

**Where each runs.**
- **Gate**: the deploy gate. Core `verify`, `npm run check`, web `npm run test` and `budget.mjs` (`deploy-gate.mjs`;
  `web/package.json:32`).
- **Verify**: `npm run verify`, which adds `test:browser`, and runs pre-push only unless S2-Q6.
- **M**: this machine, the program's instrument.
- **Device**: the Redmi.

### 3.1 Criteria

| # | Criterion (threshold) | Test | Runs in |
|---|---|---|---|
| AC1 | **Never younger than the evidence.** The enumeration runs 09 §3's axes, plus 11 §3.3's fix-clock and strfry-window axes, **plus sender stamp steps of ±30–900 s mid-session** (new). It has two halves:<ul><li>**S2-P1:** shown age ≥ (`created_at − at`) + (now − receipt) in every case. **0 violations**; it holds by construction (§1.3);</li><li>**S2-P1b:** shown age ≥ the true age − 5 s on every live path from a normalised sender within 30 s of true time.</li></ul>Every other case must fall inside the bound of R1–R4 | `core/test/dating.enumeration.test.ts`: S2-P1, S2-P1b (09 §5a); M-05e (05 §6) | **Gate** |
| AC2 | **Stored is never fresh, never live, never contact.** 0 stored-only copies drawn fresh; 0 stored copies setting `liveAt` or `last_contact`; last-known by `open + b + G + 1 s` | A1 (11 §3.2); F3 | **Gate**; Verify |
| AC3 | **Monotone.** Over every delivery order of length ≤ 3 across 18 messages (6,174 sequences), with stamp steps: a fix is never re-dated later; an older one never replaces a newer; the newest is shown. **0 violations** | S2-P2, P3, P6 (09); A6 | **Gate** |
| AC4 | **Nobody leaves before last-known, or on silence.** Absent before L: 0. Removed other than by T7: 0 | A1, A5 | **Gate** |
| AC5 | **Silence never escalates.** Elapsed time alone changes only `reading()`. It never changes board `state`, `asking`, order, `last_contact`, `routine_due` or `expected_until`. `escalation/` imports nothing from `dating.ts` | A5 (11); S3-boundary (09) | **Gate** |
| AC6 | **An unreadable time is unknown.** 9 garbage values (`"x"`, NaN, ±Infinity, 1e15, −1, null, `{}`, an interval over 86,400 s) give `fixBasis = 'unknown'` and stale. 0 fresh | A4, P6 (11); fix-f RC42 | **Gate** |
| AC7 | **One function.** 0 age computations on `.at`, `position_at`, `heard` or `created_at` outside `dating.ts`. The branded types reject `now − created_at` | 03 §5.5's guard, as `web/src/lib/map/one-reading.test.ts`; `npm run check` | **Gate** |
| AC8 | **Constants and prose agree** (the §2.1 lattice; *three minutes* and *fades from a minute* gone from comments, test names and docs) | A8 (11), extending the LC4 doc-sync test (`44f60e59`) | **Gate** |
| AC9 | **Paint follows the table.** For every state, the streets expression (MapLibre's style-spec evaluator) and the radar give the same shape. Every visible state is at least 3:1. The alarm's opacity is 1 in every state, in both signatures | A9 (11), as `web/src/lib/map/blip-layers.test.ts` | **Gate** |
| AC10 | **Deadlines.** A sign-on from a sender +900 s is due back at its true time ± 5 s on the phone board and on the box | 08 S13 as a property; `packages/watchtower/test/intake-dating.test.ts` | **Gate** (watchtower verify) |
| AC11 | **The box and the board agree, and nothing live is dropped for time.** The same verdict over the clock matrix; a live 20911 at +600 reaches the ladder | the same file; 08 R-7 journey | **Gate**; Verify |
| AC12 | **Mixed fleet.** No reader dates a fix later than its true taken-at. No restate moves `routine_due` or `expected_until` later. An unknown `t` never moves a blip. Every pairing that cannot pass is named as accepted (§4.3) | 12 §5.1 matrix, as `web/scripts/compat-matrix.test.mjs` run by the gate | **Gate** |
| AC13 | **Budget.** Terminal +3,000 B gzipped at most, net. **Root +0 B**: no first-paint chunk contains `dating` | `budget.mjs`, plus a chunk-graph assertion beside it | **Gate** |
| AC14 | **One blip, one state, everywhere**, on the built artifact. A seeded watch: fix ages 10, 120, 400 and 1,500 s × heard live, stored or lapsed; an off-board Distress with a 30-minute fix; a Distress with none. The radar `data-fresh`, list `data-fresh` and words, panel `Fix` and `Heard`, floor row, Distress card and streets (pixel probe after Follow) agree for **100% of ids**. After `setFixedTime(+200 s)` they move together | `web/e2e/freshness.spec.ts` F1 (11 §3.4), with 03's `freshness-words` and 09 T11 folded in | Verify; WebKit F1 |
| AC15 | **Distress precedence on the built artifact.** The card reads 30 min for a 30-minute fix, and still does after three retries. A newer fix wins, labelled. Off-board: no *place on record*. With no fix: the edge row. The alarm's computed opacity is 1 in every state | 09 T1–T5, in `freshness.spec.ts` | Verify |
| AC16 | **Peers and self.** A peer goes hollow and never away (F2). A replay is not *just heard* (F3, 12 §5.4). Skewed senders both ways (F4). Your own fix ages, and the page says when it stops (F5). A frozen fix on a peer reads stale (09 T8). GPS loss on self (09 T9) | `freshness.spec.ts` F2–F5, T8, T9 | Verify; WebKit F5 |
| AC17 | **Reach.** From `/` through the Field Terminal link to `/terminal/`, then Map: each of the five states is reachable and rendered. The same from the Watch screen | `freshness.spec.ts` F0 | Verify |
| AC18 | **Wake.** Hidden 6 min, then shown: re-derived before the first frame | 06 §3's hidden-page spec, in `freshness.spec.ts` | Verify |
| AC19 | **Clocks on a relay with strfry's rules.** A Distress from a page at −90 s reaches the seeded watch: 100%, in 3 s or less when measured, within the ladder otherwise, and the cause is named. A holder at +600 s: fresh when measured; told when not | 08 §5's six chaos-relay journeys; M-05a (05) | Verify (`playwright.relay.config.ts`); M |
| AC20 | **Living operators do not read gone; dead phones do not read fresh** (§3.4) | the sweep | M |
| AC21 | **The instrument bites.** 100% of 11 §3.7's mutants, plus S2's (below), are killed | the mutant script | M, per phase and on every S2 change |
| AC22 | **The device.** After 20 minutes in a basement, the card reads 20 min ± 1 (DM19). At −90 s the refusal names the clock (DM18). After airplane mode, the deaf line, and replays with their own ages (DM20). A stale blip is at least 3:1 on the real GPU (DM22) | the device job | Device, after L |

**S2's mutants**, beside 11 §3.7's ten:
- the anchor without its window bound;
- stored copies set `liveAt`;
- a per-sender envelope under stamp steps;
- the alarm inside the state's opacity;
- K × b replaced by a fixed 180 on the watch;
- order by `created_at` across a step.

### 3.2 M's checks, changed and added

**Changed.** `distress-in-viewport` and `-at-open` stop counting the alarm drawn at 0.7 or 0.6 as seen
(harness.md, *The Distress check*). Under §2.7 a faded alarm is a finding, so it becomes `alarm-full-strength`.

**Added.**
- **`freshness-consistent`**: the radar and list `data-fresh` agree per id with the scenario's truth.
- **`age-printed`**: the Distress's age is in the DOM on the card, the list and the arrow.
- **Scenario `watch-clock-skew`**: a holder at +600, measured and not; senders at −50 and +600. This is the
  environment matrix's *a clock 10 minutes off* (harness.md, *What M cannot see*).
- **Scenario `watch-stale-mix`**: AC14's seed, so that W can run on it.

**Nightly:** 10,000 rotating-seed runs per property for 7 nights, with seeds logged (11 §7.2).

### 3.3 W and X (the D1 tier requires all three instruments)

- **W** runs at the sweep's two finalists only, with the Team Lead and Skeptic cards in pixel-only mode. The
  questions:
  - *Does hollow read as "call first"?*
  - *Does dashed read as "silent", and never "in trouble"?*
  - *Would you trust this age?*
- **X** runs the adversary and absent-party cards:
  - a relay replaying stored copies;
  - a peer declaring `every = 900` to stay live (the cap and S0 hold);
  - the lexicon scan.

  Their findings are defects or owner questions, never votes.

### 3.4 Pre-registered: the sweep and the bake-off

**The seeded night (M).**
- **Who:** 20 operators for 8 hours, as a mix of still, walking, indoors (refix fails), screen-off and dead
  at random times.
- **Clocks:** senders at −50 to +900; one holder at +600, measured and not.
- **Relays and screens:** strfry's 300 s store; reloads.

**Pass thresholds, for every candidate parameter set (§2.1):**
- a living still sharer with at most one lost beat reads **stale in ≤ 2% of minutes**, against today's 6%
  flicker (03 C2), and **last-known in 0%**;
- a dead phone reads hollow by `S0 + 5 s` and last-known by `L + 5 s`. A dead walker reads fresh for at most
  `gap + G + 5 s`;
- a living still sharer changes state **at most 2 times an hour**.

**Choosing.** Among the sets that pass, the simplest wins: fixed constants beat cadence-relative ones, and a
tie goes to the simpler (program §2). If none passes, the result goes to the owner sitting with the curves.

**The bake-off.** Three readers go through AC1's enumeration (with steps), 08's 13 timelines, 11's A1–A6,
and the seeded night:
- 08's anchor;
- 09's envelope at C = 60;
- 05's `m`.

**It reverses §1.1 if** the anchor shows any case younger than its own phone said where the envelope shows
none, or false-stale more than 2× the envelope's.

---

## 4. Spec changes, the wire, and mixed fleets

### 4.1 Spec and narrative edits

These are on `relay/integration`'s docs. The spec wins, and narrative is fixed to it.

| File | Change |
|---|---|
| `docs/spec/signals.spec.md`, a new section *Dating and freshness (reader rules)* | §1.3's rules and §2's table, written **once**. map.md, watch-state and code comments cite it. **It deletes** `blips.ts`'s `BLIP_*` and `freshness()`, `buddyState`'s skew, the board's `min(fix.at, pressed)` (`board.svelte.ts:1499-1514`), fix-e's `distress-card.ts` `taken()`, `blips.ts` `fixTime`, the prose number in `Radar.svelte`, and field-native's `FRESH_SECONDS = 120` (08 F15). Net rules: fewer (C1) |
| `signals.spec.md` `Position` (`:276-277`; core `signal.ts:17-27`) | `at` is `created_at` less the fix's age on the stamp clock, and a reader reads the interval, never the instant. Add an optional `every` (seconds, clamped [15, 900] by readers) |
| `signals.spec.md` *Additive* (`:229`) | One sentence carrying 12 §1.1's four rules: additive and sealed; the reader clamps; readers before writers by one night on navcom.app and every APK; an unknown `t` is ignored by name |
| `signals.spec.md` §20913 *Rules* (`:382`) | *"Relays do not store ephemeral events"* is false on strfry, which keeps them 300 s and replays them before EOSE (S2r §1.12). Replace it with: a stored copy is dated by its stamp, never as heard now, never as contact |
| `signals.spec.md` `position` (`:283`) | Add: the watch keeps **phone heard** apart from `last_contact`, worded *phone last heard*, never *last contact* (S2-Q2; 08 §8) |
| `docs/spec/watch-state.spec.md` (`:185-188`) | `position_at` is dated by the reader rules. Deadlines are read as what was left (RC37). The box's event-age window applies to stored copies on the anchor, and **never drops a live event for its stamp** (RC10). The `10910` tolerance is unchanged (08 E2). *"A client SHOULD say which it is"* gains: a phone measured or refused at more than 60 s behind says so beside the watch state (RC8) |
| `docs/design/map.md` §9 (fix lane `:1060-1068`) | Owner-decided text, so S2-Q4. *"fades from a minute, … hollow once nothing has been heard for five"* becomes: aging from the person's own updates, hollow at five minutes of fix age, dashed past three of their own beats of silence. Shapes, not fading. Status and the map agree at 180 s for peers |
| `docs/product/data-tiers.md` (05 F11) | Live state is held in memory (presence, heard times, `self`, `prevFix`), and a wipe and a burn end it |
| `docs/product/what-leaves.md` | The `Date` read on the `/version.json` the app already fetches. The shell's cross-origin read, if S2-Q1 allows it. `every` is sealed |

### 4.2 The wire

- **Required: none.** `position.at` exists, and normalisation keeps its meaning (*when the phone took the
  fix*) and puts it on the same clock as `created_at`.
- **Optional, additive, sealed:** `Position.every`. About 14 B of plaintext, and **0 B on the wire** once
  NIP-44 padding absorbs it, as `at` was (12 §4).
- **Not added:**
  - `build` on 20913 (08 X2): deferred until older-NavCom peers' fixes are common;
  - `acc_m`: S3's.
- **Declined:**
  - a new kind or a cleartext version (12 §1.4, *Rejected*);
  - non-ephemeral or NIP-40-kept positions, which would mean persisting the board (12; S2r F13).

### 4.3 Mixed fleets (RC11–13, 12)

**The release order:**
1. The reader rules (one-sided, so they can ship at any time).
2. Sender normalisation. No old reader is made worse:
   - integration's `min(at, pressed)` sees an `at` that is never after `created_at`;
   - main ignores `at`.
3. `every`, one night after its reader is on navcom.app and on every APK.
4. The corrected stamps, per S2-Q1. They move stamps toward the truth, which no reader minds.

**The compatibility matrix** (AC12). Its writers: main `273b3cc`, field-native `827a58f` and the candidate.
Its readers: main's board `apply` and validator; the candidate's board, presence, blips and daemon. S2's rows:
- normalised `at`;
- `every` present;
- corrected stamps;
- a stamp step;
- stored replays of each writer.

**Accepted until the release line ships, named:**
- **RC11:** main's board reads field-native's kept fix as fresh. It closes only by shipping the reader to
  main.
- **RC12:** an older board resets an overdue clock on a restate.
- **RC13:** a spot report moves its reporter on an older board.
- **An old box keeps RC10 until it is updated** (12 R4: its build is unknown).

**Stage L needs M16** (S2-Q5). Three things must agree:
- `version.json`'s commit;
- the APK's `versionName`;
- `origin/main`.

DM6 confirms that today they do not: the site is `273b3cc` and the phone `827a58f`.

---

## 5. Reach path and budget

### 5.1 Where a person sees each state

**The entry:** `/` → the Field Terminal link → `/terminal/` (Status). From there, Map, or Watch → Map. The APK
uses the same routes. AC17 tests it.

| State or signal | Operator's phone | The watch (phone or laptop) |
|---|---|---|
| fresh, aging, stale | Map: the mark, the list row, the panel's `Fix` and `Heard`. Status: peer rows, *fix N min old · heard N s ago* | Watch: floor rows. Map: mark, list, panel, edge arrow (2.2) |
| last-known | Map: dashed mark (per S2-Q3). Status: *nothing heard since 21:06* | Map: dashed until stand-down, close or wipe. Floor row |
| position-unknown | Status: row with its cause. Map: list row. Self: *Refused*, *No fix* | List row. A Distress: the edge row and first in the list |
| Distress | Their own Distress screen: the cause of a refusal, in words (fix-e) | Card age, map alarm, arrow, list first |
| Clock qualifiers | Status, once: *this phone's clock is about 3 min behind*. The Distress screen on a refusal | Panel, per person. Status for the holder's own clock |
| Deaf | One line on Status and the map | The same |

The box has no screen. Its night log names drops and dating flags.

### 5.2 Budget lines

| Line | Today | S2 moves it by | Read by |
|---|---|---|---|
| Terminal (gzipped) | 166,742 of 225,280 B (12 §4) | +1,200 to +3,000 B, net of the deletions in §4.1. LIKELY (08 §4: about 1.2 kB core plus 0.6 kB sender; 09 §4d: about 1.5 kB) | `budget.mjs`, gate |
| Root first paint | 60,495 of 61,440 B: **945 B of headroom** (12 §4, D17) | **0 B.** `/` imports nothing of `dating.ts` (VERIFIED today: `routes/+page.svelte` imports no blips, presence or freshness) | `budget.mjs` and AC13's chunk assertion |
| `streets` (`scripts/lib/budget.mjs:461`) | — | ≤ +300 B: paint expressions from the table (LIKELY) | `budget.mjs` |
| Wire, required | — | 0 B | `event-sizes.mjs` (12) |
| Wire, `every` | — | About 14 B of plaintext, 0 B on the wire | the same |
| Requests, browser | `/version.json` every 5–30 min (`update.svelte.ts`) | fix-e adds reads on terminal open, show, online and beside a Distress: at most 1 per 5 min while measured, 1 per 30 s while not | M `requests.json` |
| Requests, shell | none for time | +1 cross-origin GET to navcom.app at most every 5 min, **only if S2-Q1 allows it** | M, on the device |
| Redraws, an idle watch map | 2,880 `setData` an hour (C22) | About 135–180 an hour on deadlines (06 §1.2; 01 B) | DM22, 01 M-a |
| Storage | — | 0. Nothing persisted (C21) | M-05b |
| Gate time | — | About +10 s of properties, and under 5 s for the matrix (11 §6, 12 §5) | the gate's receipt |
| Verify time | — | +2–4 min (LIKELY, 11 §6) | — |
| **The holder's download** (12 §4 asks this memo to set it) | About 53 MB/h at the design point: 10 walking, exact, 3 hybrid holders, 3 relays (arithmetic, LIKELY) | **S2 adds 0.** **Budget set here:** at most 28.8 MB/h, 50% of a 128 kbps link, leaving the rest to a Distress. S3 and Q2 meet it, with the base64 KEM saving as the deferred lever (12 §4). *A judgement; 06 measurement H confirms it or moves it* | 12 §5.3's fake-relay count; 06 H |
| Bursts per phone (12 §1.4) | One presence burst to 6 or more peers (RC14) | **Budget:** at most 5 events to one relay in 5 s, and at most 60 position events an hour to one relay from a still phone. The mechanism is S3's (C26) | 12 §5.3 |

---

## 6. What would change the decision, and what must run first

**This memo decides on LIKELY device premises, on purpose.** The model is built so that either outcome of
DM9 and DM10 leaves it standing; they set the parameters.

| If | Then | Likelihood today |
|---|---|---|
| **The bake-off** (§3.4) shows the anchor younger than the phone said anywhere the envelope is not, or more than 2× false-stale | Revert to 09's envelope at C = 60, keeping §2 | LIKELY to pass. Not run |
| **DM9:** `fix.timestamp` for a cached fix is re-stamped at delivery, so `age0` reads 0 | On the share path `maximumAge` drops to ≤ 5 s (it is 30 s at `position.svelte.ts:184`). The model stands | GNSS time for GPS fixes is LIKELY (Android docs, Chromium source: VERIFIED in source, unmeasured). Re-stamping is unknown |
| **DM9:** `performance.now()` keeps counting through sleep | Nothing changes. `max()` covers both | Stopping is LIKELY (09 §2a) |
| **DM10:** still phones stop calling back, **and** the 10 s refix fails indoors often | Living still sharers read stale often. That is honest, but the sweep's 2% fails. Candidates: S0 at 600 (S2-Q4) or a longer `REFIX_TIMEOUT` | Callbacks stopping is LIKELY (03 I3-10; W3C allows it) |
| **The sweep:** no set passes | Drop cadence-relative aging for the fixed line, or move S0 (owner) | Unknown |
| **S2-Q1** is A or C, or the shell gets no source | R1 keeps its 900 s ceiling. Under A or C, RC8 stays open: a living slow phone's beats are refused, so it reads last-known | Owner |
| **The relay probe** (S2-Q8) finds a commons relay with no window, or a wider one | Its `window` becomes `null`. That is safe: receipt only, losing the replay bound on that relay | Defaults are VERIFIED in strfry's source. Deployment unverified (S2r §5) |
| **Field nights** show many *about* readings or unmeasured fast holders | Revisit R-5 or the two-way exchange (§1.1, deferred) | Unknown |
| **Q3 C** (a coarse quantum over 240 s) | Coarse sharers read stale between quanta, by design. S2 reopens S0 for coarse fixes (D8's conditional) | S3's owner question |
| **W:** dashed or hollow reads as *in trouble* | The encodings change, not the model | Unknown |

**Device measurements.**

| # | Before what | Kind |
|---|---|---|
| **DM9**: the fix's clock (`fix.timestamp − Date.now()`, GPS only and network only, automatic time off at ±5–10 min, a cached fix) | **The sweep, and the sender's `maximumAge`** | **State-changing: it sets the clock. Needs the owner (S2-Q7)** |
| **DM10**: callbacks per minute, still for 10 min indoors and out, high accuracy on and off, with a walking baseline | **The sweep's priors and `G`** | **State-changing: sharing on, with an identity on the phone. Needs the owner (S2-Q7)** |
| DM18 (a clock at −90 and +600 s, a Distress to a **local** test relay with strfry's rules, never the commons or on-call) | Stage L | State-changing |
| DM19 (20 min in a basement, then a Distress to the test watch) | Stage L | State-changing |
| DM20 (20 min in airplane mode) | Stage L | State-changing |
| DM22 (the contrast of a stale blip on the real GPU) | Stage L | State-changing |

Already read, and read-only: DM1, DM3, DM4, DM6 and DM7. None changes S2.

**Nothing is to print a coordinate.**

---

## 7. Owner questions S2 raises

For the Phase 1 sitting, batched with S3's (program §6R).

**S2-Q1 (= Q8): the corrected clock. Where, and from what?**
- **A. Distress only**, as fix-e built it.
  - A Distress gets through.
  - A phone 61–900 s slow still has its presence, positions and check-ins refused, so it reads last-known
    on every board and its check-ins never arrive (RC8).
- **B. Every ephemeral stamp** *(recommended)*.
  - This closes RC8.
  - It removes a skew fingerprint shared across the throwaway wraps (08 F18).
  - R1 falls to about 105 s.
  - The cost is a wrong `Date`, which is guarded (§2.6).
- **C. Measure and warn, never correct** (04; the declined.md *what is built instead* pattern).
  - The operator fixes the setting.
  - Until then a Distress is refused, with the cause named.

**And in the shell, may the APK read `navcom.app/version.json`?** fix-e already does so on terminal open,
show, online and beside a Distress, and `vercel.json` exposes `Date`, so **landing fix-e answers this
question.**
- **Yes.** Vercel learns that the app is in use, and from which address, at most every 5 min. The shell
  already reads tiles there when the streets are not saved.
- **Only on a clock refusal.** A request happens only in the case it helps.
- **No** (12's recommendation). An Android 8 phone has only the ladder, and a fast holder in the shell cannot
  be measured (R4).

**S2-Q2 (= Q11): two ages on the watch.**
- **A.** *Phone last heard 20 s ago* beside *position 30 min old*. The board keeps `heard` apart from
  `last_contact` (§4.1).
- **B.** Fix age only. A living operator indoors reads as gone.

**S2-Q3 (= Q7): a peer's last-known mark on an operator's phone.**
- **A. Kept for the tab**, dashed with its time, until reload, wipe, burn or stand-down (the fix lane's
  `44f60e59` with `3fa235e2`). It is a second bend of *never where you were*.
- **B. Gone at 180 s.** Status keeps *nothing heard since 21:06*, and a buddy's last place leaves the map.
- **C. Kept until the `until` they gave in their own presence, then gone.** The end is their own act.

**S2-Q4: map.md §9's freshness sentence (owner-decided text, 2026-11-03), and Q9.**
- **A.** Shapes, not fading. Aging from the person's own updates. Hollow at five minutes of fix age. Dashed
  after three of their own beats of silence. Stale in a cold tone.
- **B.** As A, but stale keeps the warn tone (`+page.svelte:438`).
- **C.** Keep it as decided: fade from a minute, warn. Still sharers then age 74% of the time (03 C1), a faded
  Distress reaches 2.83:1 in low signature (harness.md), and AC9 cannot pass.

**S2-Q5 (= Q12): the release line.**
- **A.** Move M16 into Phase 1, and accept RC12 until a named date.
- **B.** Keep it in Phase 2. S2 then cannot pass stage L, and RC11–13 stay live while the Redmi shares.

**S2-Q6 (= Q15): the relay runner runs `test:browser` on every push to integration and publishes a receipt.**
- **A.** Yes: AC14–AC19 run before `main`, without reopening CI (9.9).
- **B.** No: they run before a push and in M only.

**S2-Q7: authorise DM9 and DM10 on the Redmi.**
- **A. Now:** the sweep runs on measured priors.
- **B. After L, on the candidate build:** S2 ships on the LIKELY premises of §6, which §1 is built to
  survive.
- **C. Decline:** the premises stay LIKELY, and `G` and `maximumAge` stay modelled.

**S2-Q8: probe the commons relays' time windows once,** with a throwaway key and an unused kind at −30, −90
and +600 s (S2r §5). It is outward-facing.
- **A. Yes:** `window` is verified for each deployed relay.
- **B. No:** `window = 60` rests on strfry's source defaults, and an unknown relay stays `null`.

---

## 8. Order of work, and what this absorbs

1. **On the fix lane now, with their tests.** These are the interim that this memo's kernel adopts:
   - fix-e: the Distress card by fix time, attempts joined;
   - fix-f: RC4 (the alarm out of freshness) and RC42 (non-finite time is unknown).

   One caveat: fix-e's card dates by the board's `fixAt`, which is in the sender's frame. That is strictly
   better than receipt (09 §4b B), and the kernel replaces it.
2. **Core `dating.ts`**, with AC1–AC8 in the gate. Then wire presence, the board, blips, Status, the card and
   the box's intake (AC10–AC11). The deletions in §4.1 come with it.
3. **The sender:** normalisation (S-2, S-3), then `every` one night after its reader.
4. **The paint and words** (AC9, AC14–AC18), on S6's glyphs.
5. **M, W, X and the device**, after S2-Q7 and stage L.

| Finding | Where it ends |
|---|---|
| LC3 | Fixed (`fe3fa31d`). Self reads through `reading()` |
| LC4 | Fixed for the tab (`44f60e59`). The heard axis replaces the presence cutoff. S2-Q3 |
| LF4 | Fixed: the board side (RC7) by the anchor, the peer side already (`875c0188`) |
| LF5 | Fixed (`51f23adf`), with RC4 (fix-f) |
| LF11 | Incomplete (RC9). Closed by `min(recv, s)` and *about*, with no skew |
| LF12 | Closed in both directions |
| *Three minutes* | Gone from map.md. `Radar.svelte` and the test name are held by AC8 |
| RC1–RC4, RC7–RC10, RC30, RC37, RC39, RC42 | Fixed by this memo's rules. RC8 needs S2-Q1 B |
| RC11–RC13 | Accepted until M16 (S2-Q5) |

**For the decision log:** `S2 freshness and dating | decided (P2), to V | 2026-12-22 | S2-decision.md;
reconciliation D5, D6, D8, D9, D11–D14 resolved | — | —`.
