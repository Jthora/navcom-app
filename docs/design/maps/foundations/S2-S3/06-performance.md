# S2 and S3: perspective 06, performance and the device floor

**Written 2026-12-22.** One of twelve perspectives in the technical audit of foundations S2 (freshness
and dating) and S3 (position) ([`map-program-2026-12-22.md`](../../../map-program-2026-12-22.md) §3, §4A).

**This seat covers** what S2 and S3 cost per hour on the floor device, today and under the proposed
model:
- GNSS, high accuracy against balanced;
- radio wake-ups and bytes per hour for fixes and heartbeats;
- main-thread CPU: the 5 s map tick re-sending every GeoJSON source, fixes redrawing the map, the
  compass at 60 Hz, and the crypto each message costs;
- how an accuracy-gated "moved", cell hysteresis and scheduled freshness change each of those.

**Refs.**

| Ref | Commit | What it is |
|---|---|---|
| `origin/relay/integration` | `0e52c0bf` (2026-12-18) | every file:line below unless another ref is named |
| `origin/relay/android-field-native` | `827a58f6` (2026-12-16) | what the Redmi runs; its native fix source is cited where it bears |
| Chromium `main` | `d496635f2ec7` (read 2026-12-22) | how a page's geolocation and orientation requests reach Android |

**Conventions.**
- Every finding carries file:line, a measurement with its script, or a cited source, and is marked
  **VERIFIED** or **LIKELY**.
- Nothing was built, run in a browser or run on a device. The spike ran in Node on this Mac (Apple M2,
  Node 22, the same V8 as Chrome), using the project's own `packages/core`.
- The spike is in `/private/tmp/claude-501/s/156788833184/scratchpad/audit-06/`: `sizes.mts` (wire
  sizes and crypto timings), `model.mjs` (per-hour model and the gate simulations), `out.txt` (the run
  quoted here). Both scripts are reproduced in the appendix because that folder will not last.
- "At 6×" means the budget's design point (`web/scripts/lib/budget.mjs` header: 0.8 Mbps, 6× CPU),
  applied to an M2 timing. The Redmi A3 may well be slower than that; measurement F in §5 replaces the
  factor with a number.

---

## 0. Three recommendations

1. **Take the map off the GPS clock and off the 5 s tick.**
   - Today the operator's street map re-sends all four GeoJSON sources on every fix: about
     14,400 to 28,800 `setData` calls an hour with exact sharing on. The tick adds 2,880 an hour on every
     map, whether anything changed or not (§1.2).
   - Draw yourself as a DOM marker, which is how MapLibre's own GeolocateControl draws the user dot.
   - Move a peer with an `updateData` diff for that one feature.
   - Change freshness with `feature-state` at the moment it changes, from a deadline scheduler.
   - Together these cut the operator's map from about 32,400 source updates an hour to 135 to 180.
   - Follow should ease only when the followed blip has moved. Today it can render up to 17,280
     frames an hour of camera ease with nobody moving (LC9).
2. **Gate "moved" on both accuracy circles, not on `max(15 m, accuracy)`.**
   - A still phone in a street canyon sends 173 to 218 fixes an hour today.
   - Under the audit's `max(15, acc)` it still sends 73 an hour when GPS error decorrelates in 30 s.
   - Under "the two circles no longer overlap", `d > max(15, acc_sent + acc_now)`, it sends 21 to
     24, close to the 15-an-hour still-beat floor.
   - For a watch holder with twenty people out, that is the difference between about 69 MB an hour
     (153 kbps, more than a throttled prepaid plan carries) and about 23 MB (§1.4).
   - The cost lands on walkers in canyons: the watch's picture is about 13 m further off on average.
     That slows the owner's "about every fifteen seconds" (2026-11-03), so it is an **owner question**
     (§6).
3. **Let GNSS follow motion and the person's acts, and break the presence beat into pieces.**
   - Exact sharing holds a high-accuracy request for the whole patrol. In Chrome that is
     `PRIORITY_HIGH_ACCURACY` at a 500 ms interval (§1.1).
   - Proposed: drop to balanced after two minutes still. Go back to high accuracy when a fix leaves the
     circle, when the map or Go is opened, or on a Distress, and a Distress never waits for it.
   - For a still hour, that takes GNSS from 3,600 s to about 120 s.
   - Separately, the presence beat signs and seals every peer's wrap in one synchronous task: about
     6 ms a peer on an M2, so about 114 ms for three peers at 6×, every 60 s, on the main thread
     (§1.3). Build one wrap per task, and defer the beat while a finger is down.

**What does not move.** The radio. Three or four relay sockets each send a keepalive every 29 s, so in
the foreground the radio is connected for 94 to 100% of the hour whatever S2 and S3 do (§1.5). The
radio lever belongs to the transport, and this seat flags it rather than claims it.

---

## 1. What S2 and S3 cost today

### 1.1 GNSS and the fixes reaching the page

| # | Finding | Evidence | |
|---|---|---|---|
| G1 | Exact sharing asks for high accuracy for the whole patrol. It starts at sign-on and on a resume, and stops only on stand-down, wipe or burn | `position.svelte.ts:139-163` (`enableHighAccuracy: p === 'exact'`, `maximumAge: 30_000`, `timeout: 60_000`); `session.svelte.ts:570-579, 717`; `position.stop()` at `:1028, 1074, 1233` | VERIFIED |
| G2 | In Chrome with Play services, high accuracy is `PRIORITY_HIGH_ACCURACY` at a **500 ms** interval. Without high accuracy, it is `PRIORITY_BALANCED_POWER_ACCURACY` at 1,000 ms | Chromium `LocationProviderGmsCore.java:47-48, 123-127` @ `d496635f` | VERIFIED |
| G3 | Without the Play-services path, Chrome asks `LocationManager` with a `Criteria` of `ACCURACY_FINE` (or `COARSE`), `minTime 0`, `minDistance 0`: as fast as the provider gives, about 1 Hz for GNSS | Chromium `LocationProviderAndroid.java:174-183` | VERIFIED |
| G4 | Which path the Capacitor shell's WebView takes. The factory uses Play services only when native code sets a flag, and WebView likely does not | Chromium `LocationProviderFactory.java` (`sUseGmsCoreLocationProvider`, `@CalledByNative useGmsCoreLocationProvider`) | LIKELY; measurement A settles it |
| G5 | Android's own guidance: high accuracy "may cause significant battery drain"; balanced "Very rarely uses GPS. Typically uses a combination of Wi-Fi and cell information" | [developer.android.com/develop/sensors-and-location/location/battery](https://developer.android.com/develop/sensors-and-location/location/battery), read 2026-12-22 | VERIFIED (source) |
| G6 | Every fix callback replaces `position.current` with a new object, even when nothing moved and even for a coarse fix in the same cell. Everything derived from it recomputes | `position.svelte.ts:140-146` | VERIFIED |
| G7 | The landing page asks for one balanced fix on every mount (LC6): `getCurrentPosition`, 8 s timeout | `routes/+page.svelte:445`; `console/position-once.ts:33-37` | VERIFIED |
| G8 | The native branch already duty-cycles one fix per interval for the background, at 15 to 240 minutes (default 60). Duty cycling is this repo's tool for minutes, not seconds | field-native `sharing/AndroidFixSource.java:18-21, 71-110`; `SharingSchedule.java:24-31` | VERIFIED |

**What that costs.**
- GNSS on for 3,600 s of every foreground hour of exact sharing, moving or not.
- AOSP's example `gps.on` value is 50 mA ([source.android.com/docs/core/power/values](https://source.android.com/docs/core/power/values),
  read 2026-12-22). That makes about **50 mAh an hour** of GNSS, LIKELY: it is an example value, and the
  Redmi's own `power_profile.xml` is measurement C.
- 3,600 to 7,200 callbacks an hour reach the page. The delivered rate is LIKELY; measurement A
  counts it.

### 1.2 CPU on the map screen

| # | Finding | Evidence | |
|---|---|---|---|
| C1 | **The map redraws at the fix rate.** On an operator's phone the blips derive from `position.current`, and every new blips array runs `draw`, which calls `setData` on four sources: blips, trails, spread and go | `+page.svelte:65-71, 212-214`; `streets.ts:333-363` | VERIFIED (path); rate LIKELY |
| C2 | **The 5 s tick re-sends everything.** `nowS` changes every 5 s and the blips are rebuilt as new objects (`board.entriesAt(nowS)`, `operatorBlips(..., nowS, ...)`), so `draw` runs: 720 draws, **2,880 `setData` an hour**. Freshness changes only twice per fix, at 60 s and 300 s | `+page.svelte:57, 65-71`; `blips.ts:48-56` | VERIFIED |
| C3 | Each heartbeat or position signal received rebuilds the blips too. On the watch, `apply` replaces `entries` for every position signal | `board.svelte.ts:1603-1605`; `presence.svelte.ts:122-131` | VERIFIED |
| C4 | **Follow eases every 5 s.** `followed` is a new object every tick, so the effect calls `easeTo` for 400 ms: up to 24 frames every 5 s, **17,280 frames an hour** of full vector-map rendering | `+page.svelte:89, 225-227`; `streets.ts:364-366` | VERIFIED (calls); that a no-op ease renders frames is LIKELY (measurement D) |
| C5 | **The compass re-renders the radar on every orientation event.** Chromium pumps orientation at 60 Hz and drops a sample only when alpha, beta and gamma all moved less than 0.1°. `compass.svelte.ts` writes every event to state, and the Radar re-projects every blip and every trail point, and rebuilds each trail's `points` string | Chromium `device_sensor_event_pump.h:25`, `device_orientation_event_pump.cc:45`; `compass.svelte.ts:40-43`; `Radar.svelte:34-45, 66, 69`; arrow at `+page.svelte:431` | VERIFIED (code and source) |
| C6 | The compass model: a hand-held phone gives about **204,000 events an hour** to JS. A 150 ms low-pass with a 2° dead-band gives about **2,000** radar updates | `model.mjs` §5; tremor of 1° is an ASSUMPTION | LIKELY |
| C7 | MapLibre can do this without re-tiling. `feature-state` drives paint properties without touching the data. `updateData(diff)` changes one feature by id. Both exist in the version shipped | `maplibre-gl@6.16.0` `dist/maplibre-gl.d.ts:7188-7203`; style spec `v8.json:4858` | VERIFIED |
| C8 | `feature-state` **cannot drive layout**: *"can only be used with paint properties that support data-driven styling"*. Freshness colour and opacity can be state. **An age printed in a map label cannot** (`text-field` is layout) | `@maplibre/maplibre-gl-style-spec@26.5.1` `v8.json:4858`; blip paint uses `fresh` only in `circle-color` and `circle-opacity`, `streets.ts:236-252` | VERIFIED |
| C9 | MapLibre's own GeolocateControl draws the user's dot and accuracy circle as DOM `Marker`s, not as a GeoJSON source | `maplibre-gl-dev.mjs:63273-63275` | VERIFIED |

**Per foreground hour on the operator's street map** (`model.mjs` §3):

| | `setData` calls | Camera-ease frames |
|---|---|---|
| Paired, sharing off, 3 peers | 3,600 | 0 |
| Coarse, still | 18,000 (upper bound at the 1 s balanced interval) | 0 |
| Exact, still or walking | **32,400** | 17,280 when following |
| Proposed, any of the above | **135 to 180** | about 5,760 when following a walker, 0 for a still one |

Each `setData` on a GeoJSON source does the following:
- posts the whole collection to the worker;
- re-indexes it there;
- reloads that source's tiles;
- re-places the symbol layer, which carries the labels with `text-allow-overlap`.

What one call costs on the Redmi is not known. Measurement D counts the calls and times them.

**This is a plausible part of M6.** At 6× CPU the street-map pan has a p95 of 40 to 53 ms and a worst
frame of 80 ms. A tick or a fix landing inside a pan forces a tile reload of the blip sources mid-gesture.
That is LIKELY; measurement G re-runs M6 with the tick off.

### 1.3 Crypto on the main thread

Measured with the project's own `packages/core`: the minimum of three runs of 60 iterations, on an M2
(`sizes.mts`). No worker does any of this work. Both builds are synchronous:
`presence.svelte.ts:169-175` and `transport.ts:369-380`.

| Operation | M2 | At 6× |
|---|---|---|
| Build one presence wrap, classical / hybrid | 5.9 / 6.3 ms | 35 / 38 ms |
| Build a position signal, 1 / 2 / 3 holders, hybrid | 6.7 / 9.5 / 13.0 ms | 40 / 57 / 78 ms |
| Read one presence wrap, classical / hybrid | 3.5 / 4.3 ms | 21 / 26 ms |
| Open a 2-holder hybrid position signal, with verify | 6.7 ms | 40 ms |
| Primitives: sign (noble verifies its own signature) / verify / keygen | 1.74 / 1.37 / 0.17 ms | |

- **One presence beat is a long task that grows with peers** (VERIFIED for the M2, LIKELY at 6×).
  At 6× it takes 38 ms for one peer, 114 ms for three, 189 ms for five and 379 ms for ten, every
  60 s.
  - A long task over 50 ms that lands during a pan or a pinch is dropped frames.
  - On the landing grid it is a hitch in an otherwise clean p95 of 17 ms (M5).
- **Per hour, at 6×:**
  - a paired operator with 3 peers spends about 11 s;
  - a watched operator walking spends 22 s, or 16 s with the proposed gate;
  - a holder with twenty people out spends **124 s**, or 40 s with the proposed gate.

### 1.4 Bytes

These are measured frame sizes (`sizes.mts`). The model adds WebSocket, TLS 1.3 and TCP/IP overhead
(RFC 6455 §5.2, RFC 8446 §5.2).

| # | Finding | Evidence | |
|---|---|---|---|
| B1 | A presence wrap is **1,374 B classical and 3,551 B hybrid**, per peer and per relay, **the same with or without a position**. NIP-44 pads the plaintext, so nothing in S3 moves presence bytes | `sizes.json`; `presence.ts:74-118` | VERIFIED |
| B2 | Hybrid adds **2,177 B a wrap, not the 1,088** that `presence.ts:89-91` states, because the KEM ciphertext travels as hex. Seat 12 found the same | `sizes.json`; `pq.ts:95-118`, `envelope.ts:41-42` | VERIFIED |
| B3 | A position signal is 876, 1,059 or 1,242 B classical, and **3,053, 5,413 or 7,773 B hybrid**, for one, two or three holders | `sizes.json`; `group.ts:247-288` | VERIFIED |
| B4 | It goes to every watch relay: four for a phone-started watch. The board subscribes on all of them, so a holder downloads each fix once per relay | `session.svelte.ts:405-414`; `relays.ts:25, 38`; `board.svelte.ts:1075, 1143-1146` (`usable(watchRelays())`) | VERIFIED (code); that every relay delivers a copy is LIKELY until measured |
| B5 | Neither the presence nor the board subscription bounds `since`. Every (re)open takes whatever a relay replays (LF11), and each replay costs a full decrypt (3.5 to 6.7 ms on the M2) before S2 can throw it away as old | `presence.svelte.ts:107`; `board.svelte.ts:1145` | VERIFIED |

**Per foreground hour** (`model.mjs` §3 and §4; hybrid; acc 25 m; GPS error correlation 60 s):

| Who | Today | Proposed |
|---|---|---|
| Watched (2 holders) + 3 peers, exact, still, up | 5.5 MB (112 fixes) | 3.4 MB (18 fixes) |
| Watched (2 holders) + 3 peers, exact, walking, up | 7.4 MB (195 fixes) | 4.8 MB (81 fixes) |
| Holder, 5 people out, half walking, down | 17.9 MB | 6.3 MB |
| Holder, 20 people out, half walking, down | **69.3 MB, about 153 kbps** | **22.6 MB, about 50 kbps** |

**The holder line is a floor-device finding, not just a volume one.**
- `device-floor.md` measures a "throttled prepaid" profile at 128 kbps. A holder on that plan with
  twenty people out cannot keep up with today's cadence.
- A `Distress` rides the same sockets as the position traffic, so it waits behind it.

This is LIKELY until measurement H times a Distress under that load.

### 1.5 The radio

| # | Finding | Evidence | |
|---|---|---|---|
| R1 | **Every socket pings every 29 s.** In a browser, nostr-tools has no `ws.ping`, so its keepalive is a REQ for an id nobody has, answered by EOSE and closed: 124 round trips per socket per hour, each at the phase that socket connected on | `pool.ts:84` (`enablePing: true`); `nostr-tools@2.24.2` `abstract-relay.js:114, 263-264, 296-322` | VERIFIED |
| R2 | The presence beat and the fix beat are started in the same call. At exact, every fourth fix beat coincides with a presence beat; at coarse, every one does. That is good for the radio | `session.svelte.ts:587-590`; `presence.svelte.ts:182-188`; `session.svelte.ts:392-395` | VERIFIED |
| R3 | **The radio, modelled** on an LTE tail of 11.6 s (Huang et al., MobiSys 2012, Table 3: tail 11,576 ms, tail power 1,060 mW, promotion 260 ms; the [MobiSys 2012 slides](https://www.slideshare.net/slideshow/rrclte-mobisys2012/57866486), read 2026-12-22). Connected for **94 to 100%** of a foreground hour with the pings. Without them, presence and S3 alone keep it connected for 60 to 86%. With a 5 s tail, the figures are 65 to 85% and 27 to 52% | `model.mjs` §3 | LIKELY (the model; the counts are code) |
| R4 | **So S3's cadence barely moves the radio today.** For a watched operator, exact and still, connected time goes from 79% to 70%, and only once the pings are gone | `model.mjs` §3 | LIKELY |

Energy in joules is not quoted as a result. The 2012 power figures overstate a modern modem with
connected-mode DRX. The counts of wake-ups and the connected fraction are what the model is good for.

---

## 2. The best approach

The approach has three parts. Each comes with the two alternatives it rejected.

### 2.1 S2 on screen: deadlines, not a tick

**Best.**
- **Freshness as `feature-state`**, set at the moment it changes. `promoteId: 'id'` goes on the blip
  source; the ids are pubkeys, not integers.
  - Each blip has two deadlines: `at + 60` and `at + 300` (`blips.ts:48-50`), or whatever S2's state
    table settles on.
  - One timer is set for the earliest deadline across all blips.
  - When it fires, `setFeatureState` runs for the blips that crossed, then the timer is set again.
- **Re-derive every state from the clock, never from the timer.**
  - Recompute on `visibilitychange` to visible, on `pageshow`, and when `Date.now()` has jumped
    more than the timer expected.
  - The reason: timers in a hidden page are throttled or frozen, and invariant 7 is about what the
    screen says when it is next looked at.
- **Geometry by `updateData` diff**, for the one feature that moved: its point, its ring, its trail.
  - The full `setData` stays only for a structural change, such as a blip appearing or going.
  - The `go` line changes only when the selection or a position changes.
- **Yourself as a DOM marker** with an accuracy circle (C9). It is moved by a CSS transform at most
  once a second, and only when it moved a pixel or more at the current zoom. No worker, no re-tile,
  nothing on the GPS clock.
- **Ages as text live in the DOM list.**
  - They update at the granularity `ago()` prints (`heard-copy.ts:52-57`: seconds under 2 min,
    then minutes). That is DOM text and costs no map work.
  - If S2 wants an age under the callsign on the map, it steps by the minute from 60 s, through an
    `updateData` on that one feature. C8 rules out `feature-state` for text.
- **Follow eases only when the followed blip moved more than a few pixels**, and pauses on a gesture
  (LC9). That belongs to S7; it is cited here for its cost.

**Rejected: keep the tick, slowed to 15 or 30 s.**
- It still re-sends every source on every tick: 960 or 480 calls an hour instead of 2,880, for
  nothing changed.
- It makes every freshness change up to 30 s late. Today they are up to 5 s late.
- Invariant 7 is made worse in order to save CPU, which is the wrong trade.

**Rejected: animate ageing continuously** (an "emptying ring" by `requestAnimationFrame`, or paint
transitions).
- A continuously animated ring means the map renders at up to 60 fps for as long as anybody is ageing:
  on a watch, all night.
- That is the most expensive visual on the floor device, and it buys nothing a stepped ring does not.
- If S2 wants the ring, give it at most five steps over the 300 s, each a `feature-state` change.

### 2.2 S3 acquisition: one stream whose accuracy follows motion and the person's acts

**Best.**
- **Exact** starts as today: high accuracy, on a person's act (sign-on with exact chosen). The
  landing page asks nothing (LC6, G7).
- **Still for two minutes**, meaning no fix moved by the send gate (§2.3), switches to a balanced
  watch.
  - Start the new watch first, and clear the old one when the new one delivers or after 10 s. A
    planned switch must never set `unavailable`.
  - "Still" is local to the phone. It is never sent and never shown as a state (invariant 3).
- **Back to high accuracy** on any of these:
  - a balanced fix outside `max(50 m, acc_sent + acc_now)` of the last one sent;
  - opening the map, Go or the radar with exact on;
  - opening Distress or Assist;
  - the person's own "where am I" tap.
- **A Distress never waits** for the switch. It goes with the newest fix it has, dated when that fix
  was taken. A better fix follows as a position signal (invariant 2).
- **Coarse** stays a balanced watch. Its cost is the callbacks, which §2.1 takes off the map.
  - If measurement A shows the balanced request keeps Wi-Fi scanning at a 1 s interval, the next step
    is a `getCurrentPosition` per 60 s beat instead.
  - Not before that is measured.
- **Cost moved.** For a still hour of exact sharing, GNSS goes from 3,600 s to about 120 s: about
  48 mAh at AOSP's example value (LIKELY). For a walking hour, nothing changes.

**Rejected: duty-cycle `getCurrentPosition` on every 15 s beat.**
- At a 15 s period, GNSS barely gets to sleep between fixes, so the saving is small.
- Each one-shot costs a time to first fix.
- The first fix after a restart is often the least accurate one.
- The native branch duty-cycles at 15 to 240 minutes (G8), and that is the regime where it pays.

**Rejected: balanced for exact.**
- Cheapest, but balanced "very rarely uses GPS" (G5).
- "Exact" would mean Wi-Fi-accurate, labelled `precision_m: 0`. That breaks the promise the option
  makes.

**Also rejected: the accelerometer to detect motion.**
- `devicemotion` comes from the same 60 Hz pump base class as orientation (C5), LIKELY.
- That is 216,000 JS events an hour to save a GNSS that the send gate's own fixes already tell us is
  still.

### 2.3 S3 send gate: both circles, and hysteresis for cells

**Best.**
- **Exact.** At the existing beat (15 s), a fix is due when the two accuracy circles no longer
  overlap: `d(sent, now) > max(15 m, acc_sent + acc_now)`, or when the 240 s still beat is due
  (`session.svelte.ts:294, 297-308`).
  - This replaces `FIX_MOVED_METRES` rather than adding a rule beside it.
  - It needs `accuracy` kept with the raw fix, locally. Whether accuracy also goes on the wire is
    seat 7's and S3's call.
- **Coarse.** A new cell is taken only once the raw fix is `max(50 m, acc)` inside it.
  - Still phone near an edge, with Wi-Fi accuracy of 30 to 100 m: 6 to 24 flips an hour become 0.2 to
    3.3 (`model.mjs` §2).
  - At cell-level accuracy (300 m), every flip goes.
- **No new clocks.** The gate rides the existing beats, and freshness on screen is local.

**Sends an hour, and what the watch shows** (`model.mjs` §1). "Error" is the distance between the sent
fix and where the person really is, averaged over the hour, with the p95 in brackets. Correlation time
is 30 s; the 120 s rows are in `out.txt` and show the same order with fewer sends.

| GPS accuracy | Moving | Today, ≥ 15 m | Audit, > max(15, acc) | **Proposed, circles apart** |
|---|---|---|---|---|
| 5 m, open sky | still | 16/h, 4 m (8) | 16/h | 16/h |
| 5 m | walking | 236/h, 11 m (22) | 236/h | 236/h, 11 m (22) |
| 15 m | still | 73/h, 13 m (24) | 73/h | **23/h**, 14 m (25) |
| 15 m | walking | 199/h, 17 m (34) | 199/h | 122/h, 23 m (46) |
| 30 m, a canyon | still | **173/h**, 25 m (49) | 73/h, 25 m | **24/h**, 26 m (50) |
| 30 m | walking | 201/h, 28 m (55) | 136/h, 30 m (59) | 71/h, **40 m (79)** |
| 60 m, against buildings | still | 218/h, 48 m (89) | 73/h | **21/h**, 51 m (91) |
| 60 m | walking | 224/h, 51 m (97) | 95/h, 54 m (105) | 41/h, **70 m (135)** |

**The table says three things.**
- **In open sky nothing changes**, because the 15 m floor governs.
- **For a still phone the proposed gate costs almost nothing.** The watch is at most 3 m further off
  on average, for 3 to 10 times fewer sends. Today's extra sends move the dot around inside its own
  error.
- **For a walker in a canyon it costs 13 to 27 m of mean error** at 30 to 60 m accuracy. A floor that sends past
  `max(15, acc)` after 60 s recovers only part of that (`out.txt`: 76/h, 39 m at 30 m accuracy). This
  is the owner question in §6.

**Rejected: `max(15 m, accuracy)`**, the audit's line (C10, LF14).
- Two fixes of a still phone, each with accuracy `a`, differ by more than `a` about half the time when
  their errors are independent.
- In the simulation it leaves 73 sends an hour in a canyon: 3 to 5 times the floor.

**Rejected: smooth the fixes before gating** (a Kalman filter or a moving average).
- It is cheap and cuts sends further.
- But what it sends is a point the phone never measured. S2's first rule is that a fix is dated by when
  it was taken, and a smoothed point has no such moment.
- It would also draw a smoothed trail, which is the owner's "a path nobody walked" by another route.
- The display could smooth yourself locally. The wire should not.

### 2.4 Two things outside S2 and S3 that decide what S2 and S3 cost

These are the transport's and the protocol seat's to rule on. They are listed here so the reconciler
does not credit S3 with radio savings it cannot deliver.

1. **Ping only an idle socket.**
   - A socket that carried a frame in the last 29 s is alive, so the dummy REQ is skipped (R1).
   - In the foreground, that turns about 370 to 500 keepalive bursts an hour into almost none, because
     presence and its replies cross every socket every minute.
   - Only once that is done does S3's own cadence decide the radio (R3, R4).
2. **Bound `since` and drop old events before decrypting.**
   - Give presence and board subscriptions `since: now − (S2 window + clock tolerance)`.
   - Check the outer `created_at` before opening; the wrap carries the beat's time
     (`presence.ts:104, 118`).
   - This cuts replay bytes and the 3.5 to 6.7 ms (M2) decrypt per replayed event (B5).

---

## 3. Risks

### R: robustness

| Risk | Mitigation |
|---|---|
| Balanced-when-still misses the start of a walk. Balanced fixes jitter, and a true start shows only once it leaves `max(50, …)`: up to about 35 to 70 s of walking | Opening the map, Go or a Distress returns to high accuracy at once. The watch still has the 240 s beat. Accept the gap, or keep high accuracy (owner question) |
| Freshness deadlines fire late or not at all in a hidden or frozen page, and the screen shows "fresh" when looked at again | Recompute every state from the clock on `visibilitychange`, `pageshow` and a timer that overshot. A test against the built artifact: hide for 6 min, show, assert stale with no tick |
| `feature-state` persists for an id across `setData`, so a blip that goes and comes back keeps an old state (LIKELY) | Set the state on every structural update. `removeFeatureState` when a blip goes |
| `updateData` throws on a source without unique ids | `promoteId: 'id'` on the source. On a throw, fall back to `setData`, once, loudly in the log |
| The DOM self-marker outlives a lost fix and reads as live (LC3 in a new form) | The marker takes S2's state too: hollow past the deadline, hidden on `denied` or `unavailable` |

### E: error handling and reporting

| Risk | Mitigation |
|---|---|
| A tier switch creates a gap, `timeout` fires, and `unavailable` flaps on Status | Overlap the two watches. Only an unplanned error sets `unavailable` |
| No balanced provider (Wi-Fi off; a WebView with no network provider): the balanced watch never delivers | After 60 s with no fix, go back to high accuracy. Never go dark to save power |
| A presence beat split into tasks is half sent when the page hides | Each wrap is independent, so a half-sent beat is a beat some peers got. Never resend a wrap within the same beat |

### X: edge cases

| Case | Behaviour |
|---|---|
| Accuracy missing, 0 or absurd | The gate falls back to the 15 m floor. Above 500 m, `gridFor` already widens the grid (`position.svelte.ts:50-53`) |
| A fix that claims 3 m and is wrong (multipath, spoofing) | The gate behaves as today. No worse |
| The clock jumps (NTP, a manual change) | Deadlines are computed from the fix's own time and checked against `Date.now()` on every fire and every show, never only scheduled once |
| Fifty blips on a big watch | Two `feature-state` changes per fix, one diff per fix. Still small next to today's 2,880-an-hour tick |
| Slow turns under the 2° dead-band | The low-pass carries them over the band. The radar moves in steps of up to 2°, which a radar can afford |
| Battery saver forces balanced or denies GNSS | The accuracy says so, and the ring shows it. The gate adapts by construction |

---

## 4. Cost

**Code bytes** (LIKELY until built).
- Terminal: about 1 kB gzipped across position, session and presence (tier switch, raw and display
  split, gate, chunked beat). Seat 12 measured the terminal at 166,742 of 225,280 B, so this fits.
- Map chunk: marker, `updateData`, `feature-state` and scheduler, about 1 kB gzipped. It is net of
  the tick and the four-source `draw`, which go.
- Compass: about 0.15 kB.
- Grid: nothing.

**Data bytes per foreground hour.**
- Watched operator, exact: about −2.1 MB still, −2.6 MB walking.
- Holder with 20 people out: −46.7 MB (§1.4).
- Presence: unchanged, because it does not depend on position (B1).

**Time on the floor device, at 6×, per hour.**
- Map: about 32,000 fewer `setData` on an operator's map and about 14,000 fewer on a holder's
  (N = 20). The milliseconds per call are measurement D.
- Crypto: −6 s for a walking operator, −84 s for a holder with 20 people out.
- Long tasks: none over 50 ms from the presence beat at 6×, once it is built one wrap per task
  (each wrap is 35 to 38 ms).

**Battery.**
- GNSS: about −48 mAh for a still hour of exact sharing (AOSP's example value; LIKELY).
- Radio: unchanged until §2.4 (1) lands.
- Rendering: compass re-renders from about 204,000 to about 2,000 an hour. Follow frames go from
  17,280 to 0 when nobody moves.

**Hosting.** None of ours. Relays are run by volunteers, and the holder line is their egress: 69 MB
an hour today across four relays for one holder, 23 MB proposed.

---

## 5. The measurements that will prove it

On the Redmi A3, in the order that settles the most. Each names its pass line.

| # | What | How | Passes when |
|---|---|---|---|
| **A** | What a page's location request becomes on the device | `adb shell dumpsys location` while (1) Chrome on navcom.app is signed on and exact, (2) the app shell exact, (3) coarse, (4) the screen off for 2 min. Read provider, quality, interval and uid. Count callbacks a minute with a console counter on `watchPosition` | Confirms or corrects G2 to G4, and shows whether a hidden page releases the request |
| **B** | Real wander, to choose the gate | Chrome remote devtools console on the Redmi: `L=[];navigator.geolocation.watchPosition(p=>L.push([p.timestamp,p.coords.latitude,p.coords.longitude,p.coords.accuracy].join())),{enableHighAccuracy:true})`, then 30 min still on a street with buildings, then 30 min walking; `copy(L.join('\n'))` into `fixes.csv`; run `node model.mjs --replay fixes.csv` | The circles gate sends ≤ 25/h still. The walking error is reported for the owner |
| **C** | Battery | `adb shell dumpsys battery unplug; adb shell dumpsys batterystats --reset`, then 60 min foreground at fixed brightness, signed on, exact, still: today's build against a build with the tier switch. Then `adb shell dumpsys batterystats > bs.txt` and read the uid's GPS time, mobile-radio-active time and CPU. Pull `power_profile.xml` from `/system/framework/framework-res.apk` for `gps.on`, `radio.active` and `battery.capacity` | GPS time drops from about 3,600 s to about 120 s. mAh comes from the device's own profile, replacing AOSP's example |
| **D** | Frames and source updates on the operator's map | Remote devtools Performance, 60 s idle, then 60 s of panning, exact on, 3 peers. Patch `GeoJSONSource.prototype.setData` in the console to count calls. Then repeat with follow on and nobody moving, counting `render` events | Today: about 9 `setData` a second, plus ease frames every 5 s. Proposed: about 0 at rest |
| **E** | Is there a compass at all | `adb shell dumpsys sensorservice \| grep -iE 'magnet\|rotation\|orient'`. If present, count `deviceorientationabsolute` events a second, held in the hand | If the Redmi has no magnetometer, "Use compass" is offered on a phone that cannot use it (LF23), and C5 to C6 matter only on better phones |
| **F** | The presence beat as a long task | Console: time `presence.announce(...)` with 3 hybrid peers, `performance.now()` around it, ten beats | Replaces the 6× factor. Each wrap is under 50 ms once built one per task |
| **G** | Browser suite, not the device: M6 with the tick off | Re-run M6 (streets pan at 6× CPU) with the 5 s tick and the fix-driven draw disabled | Shows how much of p95 40 to 53 ms is the blip sources |
| **H** | Browser suite: a Distress under a holder's load | CDP 128 kbps, a holder with 20 synthetic operators at today's cadence against the proposed one. Time from a Distress publish to the board drawing it | Proposed stays under the escalation ladder's first budget. Today's number is reported whatever it is |

---

## 6. Doctrine notes

- **Owner question, not a finding.** The circles gate slows the owner's *"about every fifteen
  seconds"* for exact sharing while moving (`session.svelte.ts:284-287`, the owner's map decisions,
  2026-11-03).
  - It happens only where GPS is poor: in a 30 m canyon a walker is sent about every 51 s instead of
    every 18 s, and the watch's picture is 12 m further off on average.
  - The owner should see the §2.3 table and choose between the cadence and the volume. A holder on a
    throttled plan is the case that makes the volume matter.
- **A second owner question, joined to the first.** With the tier switch, a still operator's ring on
  the watch grows from GNSS size to Wi-Fi size, about 30 to 60 m, once the phone stops paying for
  GNSS. That is honest under invariant 7, and it is the price of the saving.
- **Invariant 2.**
  - Nothing here delays or gates a `Distress`: it goes with the newest fix it has.
  - The holder-load finding (§1.4) is the one place this seat's subject touches it: position traffic
    can queue ahead of a Distress on shared sockets on a slow link. Measurement H decides whether
    that is real.
- **Invariant 3.** "Still" is a power decision inside the phone. It is never sent, never shown as a
  state and never read by anything that alerts.
- **Invariant 7.** Deadlines make freshness more exact, not less (today a change can be up to 5 s
  late). That holds only if every state is recomputed from the clock on wake. That recompute is the
  test to write.
- **Invariant 9 and LC6.** Dropping the landing page's `locateOnce` saves a location request on every
  launch, and is the same change as permission-on-act. Switching tiers never prompts: on approximate
  permission Chrome already downgrades high accuracy (`LocationProviderGmsCore.java:115-121`).
- **relay-lists.md §9, flagged to seats 7 and 8.**
  - The presence beat and the fix beat start in the same call and coincide every 60 s (R2).
  - An outside reader can therefore see an ephemeral-keyed presence burst and a real-key position
    signal in the same second. That is the same alignment §9 removed from the listed beat.
  - This seat would like *more* coalescing for the radio, so it is the wrong seat to rule. Flagged,
    not recommended.
- **Prefer deleting.**
  - The gate replaces `FIX_MOVED_METRES`.
  - The deadline scheduler replaces the tick.
  - The DOM marker replaces the self blip in three sources.
  - None of these adds a rule.

---

## 7. Confidence

| Claim | Confidence |
|---|---|
| The counts: calls, beats, sends, sizes, timings on the M2 | **High.** Code-derived or measured with the repo's own core |
| Chrome's request parameters | **High** (source). The delivered rate and the WebView path: **medium** until A |
| `setData` cost per call, and its share of M6 | **Unknown** until D and G. The direction is not in doubt |
| The gate table | **Medium.** It rests on an AR(1) model of GPS error with assumed correlation times. B replaces it with real wander |
| GNSS mAh | **Medium-low**: AOSP example values. C replaces them |
| Radio energy | **Low** as joules (a 2012 modem). **Medium** as connected fraction and wake-up counts |
| Compass reduction | **Medium-low**: tremor is assumed, and E may show the Redmi has no compass |

---

## Cross-seat notes for the reconciler

- **Dissent with the audit (C10, LF14), and with seat 12 §0.3 where it assumes `max(15, acc)` reaches
  the still floor.** In the simulation it does not, unless GPS error stays correlated for minutes
  (120 s: 31 to 33 an hour). Measurement B decides. Until then this seat's line is the circles gate.
- **Agreement with seat 12** on B2 (hex KEM, 2,177 B) and on the holder's download being the uncounted
  cost (their 53 MB/h for ten walking with three holders, against this seat's 69 MB/h for twenty, half
  walking, with two).
- **For seats 7 and 8:** R2 (the beats coincide), §2.4 (2) (`since`) and the stored-replay decrypt cost.
- **For seat 3 or S7:** LC9's follow ease is also this seat's single largest rendering cost while
  following.

---

## Appendix A: `sizes.mts`

Run with `cd ~/relay-work/wt/program && node_modules/.bin/tsx sizes.mts > sizes.json`. The minimums
of three runs are the numbers quoted above.

```ts
/**
 * Spike 06-a: what one S2/S3 message actually weighs on the wire, built with the project's own core
 * (relay/integration @ the program worktree), and what it costs to build on this machine.
 *
 * Run: cd ~/relay-work/wt/program && node_modules/.bin/tsx <this file> > sizes.json
 *
 * Nothing here is sent anywhere. Sizes are of the JSON frame the client hands the socket
 * (`["EVENT", event]`), before WebSocket/TLS/TCP overhead, which model.mjs adds.
 */
const ROOT = process.env.NAVCOM_ROOT ?? `${process.env.HOME}/relay-work/wt/program`;
const core = (p: string) => import(`${ROOT}/packages/core/src/${p}`);

const { finalizeEvent } = await import(`${ROOT}/node_modules/nostr-tools/lib/esm/pure.js`);
const { buildPresence, readPresence } = await core('events/presence.ts');
const { sealToWatch, watchtowerAt, openFromGroup } = await core('crypto/group.ts');
const { verifyEvent, generateSecretKey, getPublicKey } = await import(`${ROOT}/node_modules/nostr-tools/lib/esm/pure.js`);
const { kemPublicHex } = await core('crypto/pq.ts');
const { newSecretKey, publicKeyOf } = await core('crypto/keys.ts');

/** Copied from web/src/lib/terminal/position.svelte.ts:71-91 (that module imports Svelte runes). */
function coarsen(lat: number, lon: number, metres: number) {
  if (metres <= 0) return { lat, lon, precision_m: 0 };
  const latStep = metres / 111_320;
  const cellLat = Math.round(lat / latStep) * latStep;
  const lonStep = metres / (111_320 * Math.max(Math.cos((cellLat * Math.PI) / 180), 0.01));
  return { lat: cellLat, lon: Math.round(lon / lonStep) * lonStep, precision_m: metres };
}

const now = Math.floor(Date.now() / 1000);
const raw = { lat: 40.712812345678, lon: -74.006012345678 };
const exact = { ...coarsen(raw.lat, raw.lon, 0), at: now };
const coarse = { ...coarsen(raw.lat, raw.lon, 500), at: now };

const me = newSecretKey();
const peers = Array.from({ length: 3 }, () => newSecretKey());
const peerPubs = peers.map((s) => publicKeyOf(s));
const kemOf = Object.fromEntries(peers.map((s, i) => [peerPubs[i], kemPublicHex(s)]));

const frame = (ev: unknown) => JSON.stringify(['EVENT', ev]).length;
const presencePayload = (position?: unknown) => ({
  callsign: 'Raven',
  status: 'out' as const,
  area: 'Lower East Side',
  until: now + 4 * 3600,
  ...(position ? { position } : {}),
  watching: false
});

function time(fn: () => unknown, n = 60): number {
  for (let i = 0; i < 5; i++) fn();
  const t0 = performance.now();
  for (let i = 0; i < n; i++) fn();
  return (performance.now() - t0) / n;
}

const out: Record<string, unknown> = {};

// Presence: one event per peer per beat [presence.ts:74-118]; classical, or hybrid where the peer published a KEM key.
for (const [name, pos] of [['none', undefined], ['coarse', coarse], ['exact', exact]] as const) {
  const c = buildPresence(me, [peerPubs[0]], presencePayload(pos), now, {})[0];
  const q = buildPresence(me, [peerPubs[0]], presencePayload(pos), now, kemOf)[0];
  out[`presence_${name}_classical_B`] = frame(c);
  out[`presence_${name}_hybrid_B`] = frame(q);
}
out.presence_build_classical_ms = time(() => buildPresence(me, [peerPubs[0]], presencePayload(exact), now, {}));
out.presence_build_hybrid_ms = time(() => buildPresence(me, [peerPubs[0]], presencePayload(exact), now, kemOf));

// The `position` signal to a phone-held watch [session.svelte.ts:397-414 -> transport.ts:345-380]: group envelope, one wrap per holder.
const holders = [newSecretKey(), newSecretKey(), newSecretKey()];
const holderPubs = holders.map((s) => publicKeyOf(s));
const holderKem = Object.fromEntries(holders.map((s, i) => [holderPubs[i], kemPublicHex(s)]));
for (const n of [1, 2, 3]) {
  for (const [cover, kem] of [['classical', {}], ['hybrid', holderKem]] as const) {
    const address = watchtowerAt(holderPubs[0], holderPubs.slice(0, n), kem);
    const build = () =>
      finalizeEvent(
        { kind: 20910, tags: [['p', address.pubkey], ['t', 'position']], content: sealToWatch(me, address, { position: exact }, 'position'), created_at: now },
        me
      );
    out[`position_signal_${n}h_${cover}_B`] = frame(build());
    out[`position_signal_${n}h_${cover}_build_ms`] = time(build);
  }
}

// Receive side: what a peer's phone spends on one heartbeat, and a holder on one position signal.
{
  const c = buildPresence(me, [peerPubs[0]], presencePayload(exact), now, {})[0];
  const q = buildPresence(me, [peerPubs[0]], presencePayload(exact), now, kemOf)[0];
  const myPub = publicKeyOf(me);
  out.presence_read_classical_ms = time(() => readPresence(peers[0], c, [myPub]));
  out.presence_read_hybrid_ms = time(() => readPresence(peers[0], q, [myPub]));
  const address = watchtowerAt(holderPubs[0], holderPubs.slice(0, 2), holderKem);
  const sig = finalizeEvent({ kind: 20910, tags: [['p', address.pubkey], ['t', 'position']], content: sealToWatch(me, address, { position: exact }, 'position'), created_at: now }, me);
  out.position_open_2h_hybrid_ms = time(() => { verifyEvent(JSON.parse(JSON.stringify(sig))); openFromGroup(holders[0], myPub, sig.content); });
  // Breakdown of the primitives, so the floor estimate can be scaled primitive by primitive.
  out.prim_sign_ms = time(() => finalizeEvent({ kind: 1, tags: [], content: 'x', created_at: now }, me), 200);
  out.prim_verify_ms = time(() => verifyEvent(JSON.parse(JSON.stringify(sig))), 200);
  out.prim_keygen_pub_ms = time(() => getPublicKey(generateSecretKey()), 200);
}

// The keepalive nostr-tools sends in a browser, where WebSocket has no ping(): a REQ for an id nobody has
// [node_modules/nostr-tools/lib/esm/abstract-relay.js:114, 263-264, 296-322], answered by EOSE, then CLOSE.
const subId = '<forced-ping>:17';
out.ping_req_B = JSON.stringify(['REQ', subId, { ids: ['a'.repeat(64)], limit: 0 }]).length;
out.ping_eose_B = JSON.stringify(['EOSE', subId]).length;
out.ping_close_B = JSON.stringify(['CLOSE', subId]).length;
out.ok_B = JSON.stringify(['OK', 'f'.repeat(64), true, '']).length;
out.machine = `${process.platform} ${process.arch} node ${process.version}`;

console.log(JSON.stringify(out, null, 2));
```

## Appendix B: `model.mjs`

Run with `node model.mjs` beside `sizes.json`; `node model.mjs --replay fixes.csv` for measurement B.
The output quoted above is `out.txt` from this exact file.

```js
/**
 * Spike 06-b: S2/S3 on the floor device, per hour of foreground patrol, today against the proposed model.
 *
 *   node model.mjs                 # everything, from sizes.json (spike 06-a) and the constants below
 *   node model.mjs --replay fixes.csv   # replays a real fix log (t_ms,lat,lon,accuracy) through the gates
 *
 * Every constant is cited to the code it comes from (relay/integration, the program worktree, 0e52c0bf).
 * Every ASSUMPTION is named as one; those are what the Redmi measurements in 06-performance.md settle.
 * Seeded, so two runs print the same numbers.
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SIZES = JSON.parse(readFileSync(join(HERE, 'sizes.json'), 'utf8'));

// ── Constants from the code ─────────────────────────────────────────────────────────────────────────────
const C = {
  HEARTBEAT_S: 60, //            web/src/lib/terminal/presence.svelte.ts:29
  FIX_EVERY_S: 60, //            web/src/lib/terminal/session.svelte.ts:282  (coarse beat)
  FIX_MOVING_S: 15, //           session.svelte.ts:287  (exact beat)
  FIX_MOVED_M: 15, //            session.svelte.ts:289
  FIX_STILL_S: 240, //           session.svelte.ts:294
  COARSE_M: 500, //              web/src/lib/terminal/position.svelte.ts:35
  MAP_TICK_S: 5, //              web/src/routes/terminal/map/+page.svelte:57
  SETDATA_PER_DRAW: 4, //        web/src/lib/grid/layers/streets.ts:333-363 (blips, trails, spread, go)
  EASE_MS: 400, //               streets.ts:364-366 (centre -> easeTo 400 ms), fired by +page.svelte:225-227
  BLIP_AGING_S: 60, //           web/src/lib/map/blips.ts:50
  BLIP_STALE_S: 300, //          blips.ts:48
  WATCH_BEAT_S: 120, //          web/src/lib/terminal/board.svelte.ts:92 (a holder's own state)
  PING_S: 29, //                 node_modules/nostr-tools/lib/esm/abstract-relay.js:114, enabled by web/src/lib/terminal/pool.ts:84
  DEFAULT_RELAYS: 3, //          packages/core/src/relays.ts:25
  WATCH_RELAYS: 4, //            relays.ts:25 + 38 (defaults + WATCH_EXTRA_RELAYS for a phone-started watch)
  CHROME_HIGH_ACC_INTERVAL_MS: 500, // chromium LocationProviderGmsCore.java:48,123 @ d496635f
  CHROME_BALANCED_INTERVAL_MS: 1000, // LocationProviderGmsCore.java:47,123
  ORIENTATION_HZ: 60, //         chromium device_sensor_event_pump.h:25 @ d496635f
  ORIENTATION_THRESHOLD_DEG: 0.1 // chromium device_orientation_event_pump.cc:45
};

// ── Cited outside numbers (LTE, Huang et al., MobiSys 2012, Table 3) and AOSP example power values ─────────
const LTE = { tail_s: 11.576, promo_s: 0.2601, promo_W: 1.2107, tail_W: 1.06, idle_W: 0.0311 };
const AOSP_GPS_ON_mA = 50; //   source.android.com/docs/core/power/values, "gps.on" example value

// ── ASSUMPTIONS (each is a Redmi measurement in the doc) ─────────────────────────────────────────────────
const A = {
  rtt_s: 0.15, //               relay round trip; only spreads a burst, never decides a count
  mss: 1400, //                 TCP payload per segment
  tcpip_B: 52, //               IPv4 20 + TCP 20 + timestamps 12
  tls_B: 22, //                 TLS 1.3 record: 5 header + 1 type + 16 tag (RFC 8446 §5.2)
  gps_tau_s: [30, 120], //      correlation time of GPS error for a still phone (sensitivity, not a measurement)
  crypto_floor_factor: 6, //    the budget's design point (web/scripts/lib/budget.mjs header); the Redmi may be slower
  tremor_deg: 1.0, //           hand-held heading noise, 1 sigma, per 60 Hz sample
  ease_fps: 60
};

// ── Seeded RNG ────────────────────────────────────────────────────────────────────────────────────────
let seed = 0x5eed;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());

// ── Wire bytes for one JSON frame: WebSocket (RFC 6455 §5.2) + TLS + TCP/IP, and the peer's ACK ─────────────
function wire(jsonB, uplink) {
  const ws = (jsonB <= 125 ? 2 : jsonB <= 65535 ? 4 : 10) + (uplink ? 4 : 0); // client frames are masked
  const payload = jsonB + ws + A.tls_B;
  const segments = Math.ceil(payload / A.mss);
  return { sent: payload + segments * A.tcpip_B, ack: A.tcpip_B };
}

// ── 1. "Moved": how many exact fixes a phone sends per hour, still and walking, under each gate ──────────────
const metres = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const GATES = {
  'today: >= 15 m': (d) => d.dist >= C.FIX_MOVED_M,
  'audit: > max(15, acc)': (d) => d.dist > Math.max(C.FIX_MOVED_M, d.accNow),
  'proposed: > max(15, acc_sent + acc_now)': (d) => d.dist > Math.max(C.FIX_MOVED_M, d.accSent + d.accNow),
  // The same, with a floor for a walker in a canyon: past max(15, acc_now) and a minute since the last send.
  'proposed+floor: circles apart, or > max(15, acc) after 60 s': (d) =>
    d.dist > Math.max(C.FIX_MOVED_M, d.accSent + d.accNow) || (d.since >= 60 && d.dist > Math.max(C.FIX_MOVED_M, d.accNow))
};

/** A track: truth plus AR(1) error per axis; accuracy is Android's 68% radius, so sigma = acc / 1.515. */
function track({ seconds = 3600, speed = 0, acc = 25, tau = 60, dt = 1 }) {
  const s = acc / 1.515;
  const phi = Math.exp(-dt / tau);
  const k = s * Math.sqrt(1 - phi * phi);
  let ex = gauss() * s, ey = gauss() * s, heading = rnd() * 2 * Math.PI;
  const out = [];
  let x = 0, y = 0;
  for (let t = 0; t <= seconds; t += dt) {
    if (speed > 0) {
      if (rnd() < dt / 90) heading += (rnd() - 0.5) * Math.PI; // a turn every ~90 s
      x += speed * dt * Math.cos(heading);
      y += speed * dt * Math.sin(heading);
    }
    ex = phi * ex + k * gauss();
    ey = phi * ey + k * gauss();
    out.push({ t, true: { x, y }, fix: { x: x + ex, y: y + ey }, acc });
  }
  return out;
}

/** sendFix() at the beat [session.svelte.ts:392-414]: reads the newest fix, sends if fixDue. */
function sends(trk, gate, beat = C.FIX_MOVING_S) {
  let sent = null;
  const at = [];
  let lagSum = 0, lagN = 0;
  const lags = [];
  for (const p of trk) {
    if (p.t % beat === 0) {
      const due = !sent || gate({ dist: metres(sent.fix, p.fix), accNow: p.acc, accSent: sent.acc, since: p.t - sent.t }) || p.t - sent.t >= C.FIX_STILL_S;
      if (due) {
        sent = p;
        at.push(p.t);
      }
    }
    if (sent) {
      // What the watch shows against where they are: the sent fix (with its own error) against the truth now.
      const lag = metres(sent.fix, p.true);
      lagSum += lag;
      lagN++;
      lags.push(lag);
    }
  }
  lags.sort((a, b) => a - b);
  return { perHour: (at.length * 3600) / trk[trk.length - 1].t, at, lagMean: lagSum / lagN, lagP95: lags[Math.floor(lags.length * 0.95)] };
}

function movedTable() {
  const rows = [];
  for (const tau of A.gps_tau_s) {
    for (const acc of [5, 15, 30, 60]) {
      for (const speed of [0, 1.4]) {
        const runs = Array.from({ length: 6 }, () => track({ acc, tau, speed }));
        const row = { tau, acc, speed };
        for (const [name, gate] of Object.entries(GATES)) {
          const r = runs.map((trk) => sends(trk, gate));
          row[name] = {
            perHour: avg(r.map((x) => x.perHour)),
            lagMean: avg(r.map((x) => x.lagMean)),
            lagP95: avg(r.map((x) => x.lagP95))
          };
        }
        rows.push(row);
      }
    }
  }
  return rows;
}
const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// ── 2. Coarse cells: flips per hour for a still phone near an edge, today and with hysteresis ────────────────
function coarseFlips({ acc, distFromEdge, tau = 60, hysteresis }) {
  // A still phone `distFromEdge` metres inside a cell whose west edge is x = 0; cells are [k*500, (k+1)*500).
  const trk = track({ acc, tau, seconds: 3600 });
  const cellOf = (x) => Math.floor(x / C.COARSE_M);
  const insideBy = (x, c) => Math.min(x - c * C.COARSE_M, (c + 1) * C.COARSE_M - x);
  let held = null, flips = 0;
  for (const p of trk) {
    if (p.t % C.FIX_EVERY_S !== 0) continue;
    const x = p.fix.x + distFromEdge;
    const c = cellOf(x);
    if (held === null) held = c;
    else if (c !== held && (!hysteresis || insideBy(x, c) >= hysteresis(acc))) {
      // Today any change is a new cell [position.svelte.ts:71-91; fixDue session.svelte.ts:303-306]; with
      // hysteresis the new cell is taken only once the raw fix is `h` inside it.
      held = c;
      flips++;
    }
  }
  return flips;
}

// ── 3. The radio: promotions and connected time per hour from every send and receive instant ──────────────
function radio(instants, tail = LTE.tail_s) {
  const ts = [...instants].sort((a, b) => a - b);
  let end = -Infinity, promotions = 0, connected = 0;
  for (const t of ts) {
    if (t > end) {
      promotions++;
      connected += tail;
      end = t + tail;
    } else if (t + tail > end) {
      connected += t + tail - end;
      end = t + tail;
    }
  }
  connected = Math.min(connected, 3600);
  const energyJ = promotions * LTE.promo_s * LTE.promo_W + connected * LTE.tail_W + (3600 - connected) * LTE.idle_W;
  return { promotions, connectedFrac: connected / 3600, energyJ };
}
const every = (period, phase = rnd() * period) => {
  const out = [];
  for (let t = phase; t < 3600; t += period) out.push(t);
  return out;
};

// ── 4. The compass: updates per hour reaching the radar, today and filtered ─────────────────────────────────
function compass({ deadband, tauMs }) {
  // A person walking with the phone in hand: heading drifts and turns, plus tremor. ASSUMPTION, see A.tremor_deg.
  let truth = 0, shown = null, ema = null, updates = 0;
  const dt = 1 / C.ORIENTATION_HZ;
  let last = null, events = 0;
  for (let i = 0; i < 3600 * C.ORIENTATION_HZ; i++) {
    if (rnd() < dt / 20) truth += (rnd() - 0.5) * 120; // a turn every ~20 s
    truth += gauss() * 0.05;
    const raw = truth + gauss() * A.tremor_deg;
    if (last !== null && Math.abs(raw - last) < C.ORIENTATION_THRESHOLD_DEG) continue; // Chromium drops it
    last = raw;
    events++;
    if (!deadband) {
      updates++;
      continue;
    }
    const a = 1 - Math.exp(-(dt * 1000) / tauMs);
    ema = ema === null ? raw : ema + a * (raw - ema);
    if (shown === null || Math.abs(ema - shown) >= deadband) {
      shown = ema;
      updates++;
    }
  }
  return { events, updates };
}

// ── 5. Scenarios: per hour of foreground, screen on, map screen open ────────────────────────────────────────
function scenario(s, mode) {
  const today = mode === 'today';
  const R = s.watched ? C.WATCH_RELAYS : C.DEFAULT_RELAYS;
  const up = [], down = [], instants = [], baseline = [];
  let gpsCallbacks = 0, gnssS = 0, setData = 0, easeFrames = 0, cryptoMs = 0;

  // Keepalive pings: one per socket per 29 s, each REQ up, EOSE down, CLOSE up. Transport, not S2/S3 -- but the floor.
  const pingsOn = s.pings ?? true;
  if (pingsOn) for (let r = 0; r < R; r++) for (const t of every(C.PING_S)) {
    baseline.push(t);
    up.push(SIZES.ping_req_B, SIZES.ping_close_B);
    down.push(SIZES.ping_eose_B);
  }

  // Presence: P events per beat, each to R relays, each answered OK [presence.svelte.ts:160-188].
  const t0 = rnd() * C.HEARTBEAT_S;
  if (s.peers > 0) for (const t of every(C.HEARTBEAT_S, t0)) {
    instants.push(t);
    for (let p = 0; p < s.peers; p++) for (let r = 0; r < R; r++) {
      up.push(SIZES[`presence_exact_${s.cover}_B`]);
      down.push(SIZES.ok_B);
    }
    cryptoMs += s.peers * SIZES[`presence_build_${s.cover}_ms`];
  }
  // Peers' heartbeats coming in, each from every relay both sides use, at the peer's own phase.
  for (let p = 0; p < s.peers; p++) for (const t of every(C.HEARTBEAT_S)) {
    instants.push(t);
    for (let r = 0; r < R; r++) down.push(SIZES[`presence_exact_${s.cover}_B`]);
    cryptoMs += SIZES[`presence_read_${s.cover}_ms`]; // once: deduplicated by id [subscribe.ts:168-178]
  }
  // Position signals to a phone-held watch [session.svelte.ts:392-414], started in the same call as presence
  // [session.svelte.ts:587-590], so the beats share a phase.
  if (s.watched && s.share !== 'off') {
    const beat = s.share === 'exact' ? C.FIX_MOVING_S : C.FIX_EVERY_S;
    let fixTimes;
    if (s.share === 'exact') {
      const gate = today ? GATES['today: >= 15 m'] : GATES['proposed: > max(15, acc_sent + acc_now)'];
      fixTimes = sends(track({ acc: s.acc, speed: s.speed, tau: 60 }), gate, beat).at;
    } else {
      // Coarse: a still phone 30 m from an edge, flips plus the still beat.
      const flips = coarseFlips({ acc: s.acc, distFromEdge: 30, hysteresis: today ? null : (acc) => Math.max(50, acc) });
      const n = Math.max(flips, Math.floor(3600 / C.FIX_STILL_S));
      fixTimes = Array.from({ length: n }, (_, i) => Math.floor((i * 3600) / n / beat) * beat);
    }
    for (const t of fixTimes) {
      instants.push(t0 + t);
      for (let r = 0; r < R; r++) {
        up.push(SIZES[`position_signal_${s.holders}h_${s.cover}_B`]);
        down.push(SIZES.ok_B);
      }
      cryptoMs += SIZES[`position_signal_${s.holders}h_${s.cover}_build_ms`];
    }
    s._fixesPerHour = fixTimes.length;
    // The holders' own state, heard by this phone. LIKELY: an operator under a watch listens for it.
    for (let h = 0; h < s.holders; h++) for (const t of every(C.WATCH_BEAT_S)) {
      instants.push(t);
      for (let r = 0; r < R; r++) down.push(1200);
    }
  }

  // GNSS and the callbacks it drives on the page.
  if (s.share === 'exact') {
    const stillShare = s.speed === 0 ? 1 : 0;
    // Today: high accuracy for the whole patrol [position.svelte.ts:162]. Proposed: balanced once still for 2 min.
    gnssS = today ? 3600 : 3600 * (1 - stillShare) + 120 * stillShare;
    gpsCallbacks = today ? 3600 * (1000 / C.CHROME_HIGH_ACC_INTERVAL_MS) : 3600; // proposed: <= 1 Hz reaches the page
  } else if (s.share === 'coarse') {
    gpsCallbacks = 3600 * (1000 / C.CHROME_BALANCED_INTERVAL_MS); // upper bound: the request interval
  }

  // The map screen.
  const received = s.peers * (3600 / C.HEARTBEAT_S);
  if (today) {
    setData += (3600 / C.MAP_TICK_S) * C.SETDATA_PER_DRAW; // the tick, whatever changed
    setData += received * C.SETDATA_PER_DRAW; // each heartbeat re-derives the blips
    setData += (s.share !== 'off' ? gpsCallbacks : 0) * C.SETDATA_PER_DRAW; // each fix replaces position.current
    if (s.following) easeFrames = (3600 / C.MAP_TICK_S) * (C.EASE_MS / 1000) * A.ease_fps; // LC9; LIKELY renders even with no move
  } else {
    // Geometry by updateData diff only when a peer's position changed (P x moved/h), freshness by feature-state.
    const peerMoves = s.peers * (s.speed > 0 ? 60 : 15); // ASSUMPTION: a moving peer changes every heartbeat, a still one at most every 4 min
    setData += peerMoves; // one diff each, one feature
    setData += s.peers * 2 * (s.speed > 0 ? 0 : 15); // fresh->aging, aging->stale only when a peer goes quiet; feature-state, no re-tile
    // Self: a DOM marker (as MapLibre's own GeolocateControl draws it), moved by a transform: zero setData.
    if (s.following) easeFrames = s.speed > 0 ? (3600 / 15) * (C.EASE_MS / 1000) * A.ease_fps : 0; // only when moved past a few px
  }

  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  const upB = sum(up.map((b) => wire(b, true).sent)) + sum(down.map(() => A.tcpip_B));
  const downB = sum(down.map((b) => wire(b, false).sent)) + sum(up.map(() => A.tcpip_B));
  const withPings = radio([...instants, ...baseline]);
  const without = radio(instants);
  const short = { withPings: radio([...instants, ...baseline], 5), without: radio(instants, 5) };
  return {
    msgsUp: up.length,
    msgsDown: down.length,
    kBup: upB / 1000,
    kBdown: downB / 1000,
    fixesToWatch: s._fixesPerHour ?? 0,
    radio_withPings: withPings,
    radio_withoutPings: without,
    radio_tail5: short,
    gnssS,
    gnss_mAh: (gnssS / 3600) * AOSP_GPS_ON_mA,
    gpsCallbacks,
    setData,
    easeFrames,
    cryptoMs_M2: cryptoMs,
    cryptoMs_floor: cryptoMs * A.crypto_floor_factor
  };
}

// The watch holder: N operators, half still and half walking, on the watch map, following nobody.
function holder(n, mode) {
  const today = mode === 'today';
  const R = C.WATCH_RELAYS;
  const instants = [];
  let downB = 0, cryptoMs = 0, setData = 0, received = 0;
  for (let i = 0; i < n; i++) {
    const walking = i % 2 === 0;
    const gate = today ? GATES['today: >= 15 m'] : GATES['proposed: > max(15, acc_sent + acc_now)'];
    const at = sends(track({ acc: 25, speed: walking ? 1.4 : 0, tau: 60 }), gate).at;
    const phase = rnd() * C.FIX_MOVING_S;
    for (const t of at) {
      instants.push(t + phase);
      downB += R * wire(SIZES.position_signal_2h_hybrid_B, false).sent;
      cryptoMs += SIZES.position_open_2h_hybrid_ms; // once, deduplicated
      received++;
    }
  }
  setData = today ? (3600 / C.MAP_TICK_S + received) * C.SETDATA_PER_DRAW : received /* one diff each */ + n * 2 /* freshness, feature-state */;
  return { n, received, kBdown: downB / 1000, radio: radio(instants), setData, cryptoMs_M2: cryptoMs, cryptoMs_floor: cryptoMs * A.crypto_floor_factor };
}

// ── Replay a real fix log through the gates ───────────────────────────────────────────────────────────────
function replay(file) {
  const rows = readFileSync(file, 'utf8').trim().split('\n').filter((l) => /^\d/.test(l)).map((l) => l.split(',').map(Number));
  const t0 = rows[0][0], lat0 = rows[0][1], lon0 = rows[0][2];
  const k = Math.cos((lat0 * Math.PI) / 180) * 111_320;
  const trk = rows.map(([t, lat, lon, acc]) => ({ t: Math.round((t - t0) / 1000), fix: { x: (lon - lon0) * k, y: (lat - lat0) * 111_320 }, true: { x: 0, y: 0 }, acc }));
  // Resample at 1 s, holding the newest fix, as position.current does.
  const end = trk[trk.length - 1].t, held = [];
  for (let t = 0, i = 0; t <= end; t++) {
    while (i + 1 < trk.length && trk[i + 1].t <= t) i++;
    held.push({ ...trk[i], t });
  }
  const out = {};
  for (const [name, gate] of Object.entries(GATES)) out[name] = sends(held, gate).perHour.toFixed(1) + ' /h';
  return { fixes: rows.length, minutes: (end / 60).toFixed(1), medianAcc: rows.map((r) => r[3]).sort((a, b) => a - b)[rows.length >> 1], sendsPerHour: out };
}

// ── Print ───────────────────────────────────────────────────────────────────────────────────────────────
const arg = process.argv.indexOf('--replay');
if (arg > 0) {
  console.log(JSON.stringify(replay(process.argv[arg + 1]), null, 2));
  process.exit(0);
}

const f1 = (x) => (typeof x === 'number' ? x.toFixed(1) : x);
console.log('# 1. "Moved" gates: exact fixes sent to the watch per hour, and the watch\'s shown error |sent fix - truth now| (m)');
console.log('tau_s | acc_m | speed | ' + Object.keys(GATES).join(' | '));
for (const r of movedTable()) {
  console.log(`${r.tau} | ${r.acc} | ${r.speed} | ` + Object.keys(GATES).map((g) => `${f1(r[g].perHour)}/h, lag ${f1(r[g].lagMean)} (p95 ${f1(r[g].lagP95)})`).join(' | '));
}

console.log('\n# 2. Coarse cell flips per hour, still phone, 60 s beat');
console.log('acc_m | from edge m | today | hysteresis max(50, acc)');
for (const acc of [30, 100, 300]) for (const d of [5, 30, 100]) {
  const t = avg(Array.from({ length: 6 }, () => coarseFlips({ acc, distFromEdge: d })));
  const h = avg(Array.from({ length: 6 }, () => coarseFlips({ acc, distFromEdge: d, hysteresis: (a) => Math.max(50, a) })));
  console.log(`${acc} | ${d} | ${f1(t)} | ${f1(h)}`);
}

console.log('\n# 3. Scenarios, per foreground hour (map screen open)');
const SC = [
  { name: 'Paired 3, sharing off', peers: 3, share: 'off', cover: 'hybrid', watched: false, speed: 0, acc: 25 },
  { name: 'Paired 3, coarse, still', peers: 3, share: 'coarse', cover: 'hybrid', watched: false, speed: 0, acc: 100 },
  { name: 'Paired 3, exact, still (urban)', peers: 3, share: 'exact', cover: 'hybrid', watched: false, speed: 0, acc: 25 },
  { name: 'Watched (2 holders) + 3 peers, exact, still (urban)', peers: 3, share: 'exact', cover: 'hybrid', watched: true, holders: 2, speed: 0, acc: 25 },
  { name: 'Watched (2 holders) + 3 peers, exact, walking', peers: 3, share: 'exact', cover: 'hybrid', watched: true, holders: 2, speed: 1.4, acc: 25, following: true },
  { name: 'Watched (2 holders) + 3 peers, coarse, still', peers: 3, share: 'coarse', cover: 'hybrid', watched: true, holders: 2, speed: 0, acc: 100 }
];
for (const s of SC) {
  for (const mode of ['today', 'proposed']) {
    seed = 0x5eed; // same random draws for both
    const r = scenario({ ...s }, mode);
    console.log(
      `${s.name} [${mode}]: up ${r.msgsUp} msgs ${f1(r.kBup)} kB, down ${r.msgsDown} msgs ${f1(r.kBdown)} kB; fixes->watch ${r.fixesToWatch}; ` +
        `radio w/ pings: ${r.radio_withPings.promotions} promotions, ${(100 * r.radio_withPings.connectedFrac).toFixed(0)}% connected, ${f1(r.radio_withPings.energyJ)} J; ` +
        `w/o pings: ${r.radio_withoutPings.promotions} promotions, ${(100 * r.radio_withoutPings.connectedFrac).toFixed(0)}% connected, ${f1(r.radio_withoutPings.energyJ)} J; ` +
        `[5 s tail: ${(100 * r.radio_tail5.withPings.connectedFrac).toFixed(0)}% / ${(100 * r.radio_tail5.without.connectedFrac).toFixed(0)}% connected, ${r.radio_tail5.without.promotions} promotions w/o pings]; ` +
        `GNSS ${r.gnssS} s (~${f1(r.gnss_mAh)} mAh at AOSP's example); page fix callbacks ${r.gpsCallbacks}; setData ${r.setData}; ease frames ${f1(r.easeFrames)}; ` +
        `crypto ${f1(r.cryptoMs_M2 / 1000)} s M2 / ~${f1(r.cryptoMs_floor / 1000)} s at 6x`
    );
  }
}

console.log('\n# 4. The watch holder, N operators (half walking, acc 25 m), watch map open');
for (const n of [5, 20]) for (const mode of ['today', 'proposed']) {
  seed = 0xbeef;
  const r = holder(n, mode);
  console.log(`N=${n} [${mode}]: ${r.received} fixes received, ${f1(r.kBdown)} kB down, radio ${r.radio.promotions} promotions ${(100 * r.radio.connectedFrac).toFixed(0)}% connected; setData ${r.setData}; crypto ${f1(r.cryptoMs_M2 / 1000)} s M2 / ~${f1(r.cryptoMs_floor / 1000)} s at 6x`);
}

console.log('\n# 5. Compass, compass on, per hour');
seed = 0xc0;
const raw = compass({});
seed = 0xc0;
const filt = compass({ deadband: 2, tauMs: 150 });
console.log(`events reaching JS ${raw.events} (Chromium 60 Hz, 0.1 deg threshold); radar re-renders today ${raw.updates}; with EMA 150 ms + 2 deg dead-band ${filt.updates}`);

console.log('\n# 6. Long tasks: one presence beat on the main thread (build only)');
for (const p of [1, 3, 5, 10]) console.log(`P=${p}: ${f1(p * SIZES.presence_build_hybrid_ms)} ms M2, ~${f1(p * SIZES.presence_build_hybrid_ms * A.crypto_floor_factor)} ms at 6x`);
console.log(`one position signal to 2 holders, hybrid: ${SIZES.position_signal_2h_hybrid_build_ms} ms M2, ~${f1(SIZES.position_signal_2h_hybrid_build_ms * 6)} ms at 6x`);
```
