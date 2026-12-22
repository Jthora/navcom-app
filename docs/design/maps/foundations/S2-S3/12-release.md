# S2 and S3: perspective 12, release, infrastructure and cost

**Written 2026-12-22.** One of twelve perspectives in the technical audit of foundations S2 (freshness
and dating) and S3 (position) ([`map-program-2026-12-22.md`](../../../map-program-2026-12-22.md) §3, §4A).
**This seat covers:**
- shipping S2 and S3 to a fleet that updates at different times;
- the wire rules between old and new builds;
- what it costs to merge the two branches for exactly these files;
- the release line (M16);
- the relay volume the cadences cost.

**Refs measured:**

| Ref | Commit | Date | What it is |
|---|---|---|---|
| `origin/main` | `273b3cc4` | 2026-11-10 | What navcom.app serves. `version.json` reads `273b3cc`, built 2026-11-17, fetched 2026-12-22 |
| `origin/relay/integration` | `0e52c0bf` | 2026-12-18 | |
| `origin/relay/android-field-native` | `827a58f6` | 2026-12-16 | What the Redmi runs |

**Conventions.**
- Every finding carries file:line (at the ref named), a measurement with its script, or a cited source.
- Each is marked **VERIFIED** or **LIKELY**.
- Nothing here was built, pushed or run on a device.
- The spike's files are in `/private/tmp/claude-501/s/156788833184/scratchpad/audit-12/`. The two
  scripts that matter are reproduced in the appendix, because that folder will not last.

---

## 0. Three recommendations

1. **Ship readers before writers, and treat the release line as part of S2, not as Phase 2.**
   - The writer that depends on a reader is already on a phone in the field. Field-native `827a58f6`
     signs a kept fix *now* and carries its real time inside, as `position.at`.
   - The reader that honours `at` is on neither navcom.app nor any watch board loaded from it.
   - So a watch held on navcom.app plots a kept, hour-old fix from the Redmi as fresh (§3, X1). That
     is LF4 again, caused this time by the skew between builds.
   - Main is an ancestor of both branches, and merging the branches with each other produces
     **0 conflicts** (measured, §2). The cost of the release is verification, not merging.
   - Move the owner's M16 sitting from Phase 2 to Phase 1.
2. **Make wire compatibility a test, not a paragraph.**
   - Build a writer × reader matrix from frozen fixtures, in the pattern of
     `packages/watchtower/test/fixtures/older-client-loop.ts`, run inside the deploy gate.
   - Four combinations of today's builds already misread each other, against
     `signals.spec.md:229`'s claim that the changes are additive:
     - a kept fix read as fresh;
     - a restate refused by an older box;
     - a restate read by an older board as a fresh sign-on, which resets the check-in clock;
     - a spot report on an older board, which moves its reporter's blip onto the spotted place.
3. **Give the cadences a byte budget, and let S3 pay for S2.**
   - Two S3 changes are also the largest cuts in volume:
     - **the accuracy-driven "moved" threshold:** a still phone in a city goes from 240 to 15 position
       events an hour;
     - **cell hysteresis:** a phone on a cell edge goes from 60 to 15.
   - The watch holder's download is the cost nobody has counted. With ten people walking, exact
     sharing and three hybrid holders, it is **about 430 MB a night**.
   - Presence goes out as one burst a beat. From six peers up, that burst reaches relay.damus.io's
     measured trigger for a ban (LIKELY).

---

## 1. The best approach

### 1.1 The wire contract (decided once, for every S2 and S3 field)

Every S2 and S3 field obeys four rules. Integration already follows them by convention
(`packages/core/src/events/signal.ts:21-26`, `pressedAt` at `:110-111`). What is new is the
enforcement.

1. **Additive and sealed.** A new time or precision field is optional and lives *inside* the sealed
   payload. It never goes in a tag, a kind or a cleartext version.
   - This applies to `position.at`, `checked_in_at`, `expected_until`, `restated` and anything S2 or
     S3 adds (accuracy, a declared cadence).
   - The reason is that two shapes on the wire let a relay sort the fleet by build. That is the rule
     `core/src/crypto/group.ts` states for the box/squad envelope.
2. **The reader clamps, never trusts.** Every time is read as the earlier of itself, the message's
   `created_at` and the moment of receipt. A missing field falls back to exactly what the previous
   reader did.
   - This makes "new writer to old reader" safe *only* where the old reader's fallback is also safe.
     It is not, for `at` (§3, X1).
3. **Readers before writers.** A writer that moves meaning out of `created_at` may ship only in a
   build whose reader has already been on navcom.app for one night, and on every APK in use. One
   night is the time open boards keep their old code, because `update.svelte.ts:36` never reloads
   on its own.
   - `827a58f6` broke this rule. Before it, the same fix was refused by strfry relays: a kept fix
     stamped more than 60 s back never arrived (strfry `rejectEphemeralEventsOlderThanSeconds = 60`,
     https://github.com/hoytech/strfry/blob/master/strfry.conf, read 2026-12-22).
   - So the change was right. Its release order was not.
4. **New signal types are ignored by name.** A reader acts only on the `t` values it knows. Main's
   board takes any `t` tag as a type (`origin/main:web/src/lib/terminal/board.svelte.ts:1157-1162`),
   and that is X3.

The rule is written as one more sentence in `signals.spec.md`'s existing "Additive" paragraph
(`:229`), not as a new rule (CLAUDE.md: *prefer deleting a rule to adding one*).

### 1.2 The release line (M16)

- **Order:**
  - `relay/android-field-native` merges into `relay/integration`: 0 conflicts, 0 files changed on
    both sides since the merge base `1c09c721` (§2).
  - The fix-lane branches already sit on integration.
  - `main` **fast-forwards** to a tested integration commit. Main is an ancestor of both branches,
    and `integration..main = 0`.
  - navcom.app deploys from that commit.
  - **The APK is built from the same commit**, and the Redmi is reinstalled.
  - Stage L passes only when three agree: the commit in `version.json`, the APK's `versionName`
    (`build.gradle:32`, `builtCommit()`) and `origin/main`.
- **No cherry-picking S2 alone onto main.** That would create a third line, and the skew is the
  problem being fixed.
- **`versionCode` must rise.** It falls back to `1` (`apps/android/android/app/build.gradle:31`).
  - Sideloading with `adb install -r` accepts that.
  - Nothing can tell an older APK from a newer one, and reinstalling an older build onto the Redmi
    silently puts back older web code (LIKELY).
  - Derive it from the commit count of `main`.
- **What the fleet looks like** (VERIFIED from code; device behaviour LIKELY):

| Surface | How it gets a new reader or writer | How fast |
|---|---|---|
| Operator's phone, browser | The service worker calls `skipWaiting` and `clients.claim` (`web/src/service-worker.ts:235, 338`), so the next page load runs the new build | Minutes to days |
| Watch board, browser | `/version.json` is asked every 5 to 30 min, and the holder reloads by holding a control (`update.svelte.ts:21-28`) | That night at best. By design never forced |
| Android app | The site is bundled (`capacitor.config.json` `webDir: www`). `update.svelte.ts:215` fetches a relative `/version.json`, which is the **bundled** one, so the app never learns a newer build exists | Only by reinstalling |
| Watchtower box | `git pull` and a restart by whoever keeps the box | Unknown. I could not see which build the box runs |

### 1.3 Fleet visibility, without a nag

- **The board already compares builds.** `buildAgainst` is at `packages/core/src/board.ts:167`, and
  `Board.svelte:72` labels each row *older build: reload*, *newer build than this screen* or
  *another build*.
- **Two changes:**
  - **An older *app* build should not say "reload"**, because reloading an APK changes nothing.
    - Today's sign-on cannot tell an app from a browser.
    - Add an optional `shell: "android"` inside the sealed sign-on (additive, rule 1) and label the
      row *older app: reinstall*.
  - **The APK's Status shows its own build date as a line**, read when the operator opens it.
    - It is not a banner and does not ask the site. CLAUDE.md: *the install prompt is where every
      banned pattern would re-enter*.
    - Whether the APK may ask navcom.app for `/version.json` is an owner question (§6). My
      recommendation is no: it would tell Vercel the app is in use, and from which address.

### 1.4 Cadence and its budget

- **S2 and S3 inherit the cadences in integration's code:**
  - presence every 60 s, one wrap per peer (`web/src/lib/terminal/presence.svelte.ts:29`);
  - the fix beat every 60 s when coarse and 15 s when exact;
  - a send when the phone moved 15 m, the coarse cell changed, or 240 s have passed while still
    (`web/src/lib/terminal/session.svelte.ts:282-307`).
- **What to keep or change:**
  - **Keep the 240 s still-cadence.** Every reader's stale threshold is sized against it
    (`web/src/lib/map/blips.ts:44-48`).
  - **Moved** means more than `max(15 m, reported accuracy)` (S3).
  - **Coarse cells get hysteresis** (S3).
  - **Presence wraps are spread across the beat** with per-peer jitter, not sent together. This
    removes the burst and makes one beat's wraps harder to group. `core/src/events/presence.ts`
    names that grouping as a known leak (*"every wrap in one beat shares this createdAt"*).
- **A budget to state in the S2 memo.** At most 60 position events an hour reach one relay from a
  still phone, and no relay receives more than 5 events from one phone within 5 s. The numbers are
  in §4.

### Rejected: a versioned wire, with a new kind or a cleartext version tag for dated positions

- **The case for it.** An old board would *drop* a new-format fix rather than misread it. A dropped
  fix leaves the previous one showing its true age, which fails safely.
- **Why it is rejected:**
  - It breaks rule 1. The version or kind is visible to every relay, so the fleet's build mix and
    who runs the APK can be read off public traffic.
  - An old board would lose *every* position from new phones, not only kept ones. Every
    screen-on operator would freeze on that watch.
  - Getting readers out first removes the window it was meant to cover, at no wire cost.

### Rejected: dating events by the sender and keeping them, with a non-ephemeral kind or NIP-40 expiry

- **The case for it.** It would get past strfry's 60 s rule, so a kept fix could keep
  `created_at` = taken-at and old readers would date it right.
- **Why it is rejected:**
  - Relays would *store* positions. NIP-40 says relays *"MAY persist them indefinitely"* and
    *"don't consider expiring messages as a security feature"*
    (https://github.com/nostr-protocol/nips/blob/master/40.md, read 2026-12-22).
  - That is the anti-pattern *persist the board for history*, applied to the most sensitive thing
    on the wire.
  - It is also a new kind, so the first rejection's objection applies too.

*(Also rejected: keeping the two release lines. That is M16 as measured. Skew between builds is
what produced X1 to X4.)*

---

## 2. Spike: how the S2 and S3 files diverge across main, integration and field-native

**Script:** `divergence.sh` (appendix A), over 45 S2 and S3 files.
- The columns are commit counts touching each file (`git rev-list --count A..B -- file`) and line
  deltas (`git diff --numstat`).
- **e** means the file exists, in the order main, integration, field-native.
- **m** is `origin/main`, **i** is `relay/integration`, **f** is `relay/android-field-native`.

**Totals, VERIFIED:**
- `main..integration = 85` commits.
- `main..field-native = 95`.
- `integration..field-native = 15`, and `field-native..integration = 5`.
- The union is 100 commits not on main. `integration..main = field-native..main = 0`.

| File | e | c(m..i) | c(m..f) | c(i..f) | c(f..i) | Δ m→i | Δ m→f | Δ i→f |
|---|---|---|---|---|---|---|---|---|
| `packages/core/src/events/signal.ts` | yyy | 6 | 6 | 0 | 0 | +115/-0 | +115/-0 | 0 |
| `packages/core/src/validate.ts` | yyy | 3 | 3 | 0 | 0 | +14/-2 | +14/-2 | 0 |
| `packages/watchtower/src/daemon/watchtower.ts` | yyy | 6 | 6 | 0 | 0 | +67/-6 | +67/-6 | 0 |
| `packages/watchtower/src/daemon/board.ts` | yyy | 4 | 4 | 0 | 0 | +101/-14 | +101/-14 | 0 |
| `packages/watchtower/src/daemon/config.ts` | yyy | 1 | 1 | 0 | 0 | +19/-0 | +19/-0 | 0 |
| `web/src/lib/terminal/position.svelte.ts` | yyy | 2 | 2 | 0 | 0 | +18/-1 | +18/-1 | 0 |
| `web/src/lib/terminal/session.svelte.ts` | yyy | 6 | 6 | 0 | 0 | +144/-10 | +144/-10 | 0 |
| `web/src/lib/terminal/board.svelte.ts` | yyy | 9 | 7 | 0 | **2** | +124/-18 | +102/-16 | +3/-23 |
| `web/src/lib/terminal/fix.ts` | yyy | 2 | 2 | 0 | 0 | +10/-2 | +10/-2 | 0 |
| `web/src/lib/terminal/internal/last-known.ts` | -yy | 6 | 5 | 0 | **1** | +199/-0 | +161/-0 | +2/-40 |
| `web/src/lib/terminal/internal/api.ts` | -yy | 2 | 2 | 0 | 0 | +101/-0 | +101/-0 | 0 |
| `web/src/lib/grid/layers/streets.ts` | yyy | 1 | 1 | 0 | 0 | +64/-8 | +64/-8 | 0 |
| `web/src/lib/components/panel/Board.svelte` | yyy | 1 | 0 | 0 | **1** | +3/-1 | 0 | +1/-3 |
| `web/src/routes/terminal/map/+page.svelte` | yyy | 3 | 3 | 0 | 0 | +144/-11 | +144/-11 | 0 |
| `web/src/service-worker.ts` | yyy | 1 | 1 | 0 | 0 | +80/-28 | +80/-28 | 0 |
| `docs/spec/signals.spec.md` | yyy | 4 | 4 | 0 | 0 | +47/-7 | +47/-7 | 0 |
| `web/src/lib/terminal/position.test.ts` | yyy | 1 | 1 | 0 | 0 | +55/-1 | +55/-1 | 0 |
| `web/src/lib/native/fix.ts` | --y | 0 | 2 | **2** | 0 | 0 | +47/-0 | +47/-0 |
| `web/src/lib/native/send-fix.ts` | --y | 0 | 3 | **3** | 0 | 0 | +81/-0 | +81/-0 |
| `web/src/lib/native/native-sharing.svelte.ts` | --y | 0 | 3 | **3** | 0 | 0 | +286/-0 | +286/-0 |
| `web/src/lib/native/sharing.ts` | --y | 0 | 1 | **1** | 0 | 0 | +86/-0 | +86/-0 |
| `web/src/lib/native/native-sharing.test.ts` | --y | 0 | 3 | **3** | 0 | 0 | +424/-0 | +424/-0 |
| `apps/android/.../AndroidManifest.xml` | yyy | 0 | 1 | **1** | 0 | 0 | +65/-1 | +65/-1 |
| `apps/android/.../sharing/AndroidFixSource.java` | --y | 0 | 1 | **1** | 0 | 0 | +159/-0 | +159/-0 |
| `apps/android/.../sharing/SharingService.java` | --y | 0 | 1 | **1** | 0 | 0 | +479/-0 | +479/-0 |
| `apps/android/.../sharing/SharingSchedule.java` | --y | 0 | 2 | **2** | 0 | 0 | +100/-0 | +100/-0 |
| `apps/android/.../sharing/NavcomSharingPlugin.java` | --y | 0 | 3 | **3** | 0 | 0 | +327/-0 | +327/-0 |

**Identical on all three refs** (0 commits anywhere since main):
- `core/src/events/presence.ts`
- `core/src/board.ts`
- `watchtower/src/shared/{payloads,validate}.ts` (`validate.ts` re-exports core's)
- `watchtower/src/client/signal.ts`
- `web/src/lib/terminal/presence.svelte.ts`
- `update.svelte.ts`
- **`web/src/lib/map/blips.ts`**
- `compass.svelte.ts`
- **`Radar.svelte`**
- **`web/src/routes/+page.svelte`**
- `console/position-once.ts`
- `docs/watch/signals.md`
- `docs/design/map.md`
- `presence.test.ts`
- `session-fix.test.ts`
- `e2e/peer-presence.spec.ts`
- `core/test/presence.test.ts`

**Dry-run merges** (`git merge-tree --write-tree`, all VERIFIED, output in `merge-tree.txt`):

| Merge | Result | Conflicting hunks |
|---|---|---|
| integration × field-native | tree `5e5a14aa`, exit 0 | **0** |
| `maps/fix-radar-streets` (`a1099c44`) × field-native | tree `a7711deb`, exit 0 | **0** |
| main into either | fast-forward, since main is an ancestor | 0 |

No file has changed on both integration and field-native since `1c09c721`.

**What this means:**
- **Merging costs nothing for S2 and S3.**
  - Field-native's own 15 commits are confined to `web/src/lib/native/`, `apps/android/` and the
    manifest.
  - Integration's 5 extra commits touch the board's team grace (`board.svelte.ts`, `last-known.ts`,
    `Board.svelte`), which field-native has not touched.
- **The files where most of S2 and S3's defects live are identical everywhere and untouched since
  main:** `blips.ts`, `presence.svelte.ts`, `Radar.svelte` and the landing `+page.svelte`. LC3, LC4,
  LF5, LF11, LC6 and the "three minutes" mismatch are all among them.
  - So S2 and S3 work starts from one base, and the fix lane's branches (`wt/fix-a`, `fix-b`, `fix-c`,
    all on integration) will not conflict with field-native.
- **What a release costs is the verification surface, not conflicts:**
  - main to the merged tree is **209 files, +25,313/−422**;
  - the S2 and S3 files are 27 of those files, +3,359/−110, about 13% of the insertions
    (`release-cost.txt`);
  - the other 87% (units and teams, the Android shell, the private team record) ships to navcom.app
    in the same fast-forward;
  - so the release gate is *the whole of integration has carried a night*, not S2 alone.
- **A correction to the audit (VERIFIED).** It says LF4's board side is *"fixed on
  android-field-native"*. The fix (`fixAt`, `board.svelte.ts:1504` at integration) is on
  **integration too**, inherited from the shared base. The *peers* half is open on all three refs,
  because `presence.svelte.ts` and `blips.ts` are unchanged everywhere.

---

## 3. Risks

### R: robustness

- **R1. The two lines diverge permanently** (VERIFIED). The gap was 85 and 95 commits in the
  audit, and the union is now 100. The live site was built 2026-11-17 from `273b3cc`, whose commit is
  2026-11-10. Every week, more S2 and S3 behaviour exists only on the Redmi.
- **R2. A ban for volume takes out Distress** (LIKELY, from a measurement on 2026-10-29).
  - **What was measured.** relay.damus.io answered *rate-limited* after six events, about 200 kB,
    within a few seconds, then banned the address, reads included (`docs/design/groups.md:534-538`;
    `docs/design/relay-lists.md:228-236`).
  - **Why presence reaches it.** A presence beat is one wrap per peer, sent together:
    `Promise.allSettled(events.map(sendRoutine))` in `presence.svelte.ts` `announce`. At six or more
    peers, that is six or more events to the same relay inside a second, which matches the *count*
    side of the trigger.
  - **What protects Distress, and its gap.** The routine beats back off at the first refusal
    (`refusing.svelte.ts`). The first burst still lands before the refusal is known.
- **R3. One person deploys** (`docs/build-order.md`, 9.4, VERIFIED). Rule 3 adds a dependency: a
  writer change waits for that person to ship the reader.
- **R4. The box's build is unknown.** No box version is visible from here. A box running main's
  daemon refuses restates (X2).

### E: error handling and reporting

- **E1. The board tells an APK operator's watch to "reload"** (`Board.svelte:72`, VERIFIED). For an
  installed app that does nothing, and nothing names reinstalling.
- **E2. The APK cannot report its own staleness** (VERIFIED from code, LIKELY on the device).
  `update.svelte.ts:215` fetches a relative `/version.json`, which the app serves from its own bundle,
  so the result is always "current".
- **E3. The live receipts disagree about whether the build was clean** (VERIFIED, fetched 2026-12-22).
  - `/version.json` reads `dirty: false`.
  - `/.well-known/navcom-health.json` reads `clean: false`, `changed: package-lock.json (+395 -26),
    vercel.json (+1 -119)`, which are edits made by the builder.
  - A release-line check therefore has to compare commits only. Otherwise it fails on every deploy,
    and people learn to ignore it.

### X: edge cases, each a pairing of a new writer with an old reader

- **X1. A kept fix reads as fresh on navcom.app's board** (VERIFIED in code; whether it is happening
  now is LIKELY).
  - **The writer.** Field-native's `send-fix.ts:64-75` signs a kept or retried fix with
    `created_at = now`, and `native-sharing.test.ts:166` asserts it.
  - **The reader.** Main's board reads the fix's age from `said = min(created_at, now)`
    (`origin/main:.../board.svelte.ts:1440`) and stores `position_at: said` (`:1484, :1506, :1516`).
    `position.at` is ignored.
  - **The result.** A watch held on navcom.app plots the Redmi's hour-old kept fix as current.
  - **The fix.** Ship integration's reader (`board.svelte.ts:1504`, `fixAt = min(fix.at, pressed)`)
    to main.
- **X2. Restates fail in two ways against main-built readers** (VERIFIED in code).
  - **An older box refuses them.** Main's core validator refuses `expected_duration <= 0`
    (`origin/main:packages/core/src/validate.ts:110`). A restate from a newer phone for somebody
    already past their time is therefore refused by a box running main's daemon. Restates exist for
    the box-restart case, which is when the box needs them.
  - **An older board takes them for a sign-on.** Main's web board reads any `on-station` as one:
    - `expected_until: now + duration` (`:1479`);
    - `routine_due: now + interval` (`:1481`);
    - `last_contact: now` (`:1482`).
  - So a phone's automatic restate **resets an overdue check-in clock**, which `signals.spec.md:215-218`
    says no watch may do. The spec's *"additive … as before"* (`:229`) accepts this quietly.
  - This is the direction invariants 3 and 9 forbid: something nobody pressed hides somebody being
    past their time.
- **X3. A spot report relocates its reporter on an older board** (VERIFIED in code, LIKELY to occur).
  - Integration's phones send `spot` to the watch address (`session.svelte.ts:1010`), with a
    `position` placed by hand.
  - Integration's board drops it (`board.svelte.ts:1522`).
  - Main's board takes any `t` tag (`:1157-1162`) and reaches its generic path, where:
    - `fix = isValidPosition(payload.position)` (`:1442`);
    - the blip moves to the spotted place, dated now (`:1514-1516`);
    - the spot is queued as an ask somebody is waiting on.
  - This is an S3 integrity failure: a place recorded as a person.
- **X4. The two clocks behind `at`** (LIKELY).
  - `AndroidFixSource.java:125, 130, 135` orders fixes and judges their age with `Location.getTime()`
    against `System.currentTimeMillis()`.
  - Android says that clock *"can jump forwards or backwards … should not be used to order or compare
    locations. Prefer `getElapsedRealtimeNanos()`"*
    (https://developer.android.com/reference/android/location/Location#getTime(), read 2026-12-22).
  - GPS fixes carry satellite time, and the rest carry the phone's clock, so the `at` on the wire can
    be on a different clock from `created_at`.
  - The reader's clamp keeps this safe, since a fix can only read *older*. The age check on the phone
    can still keep a stale fix or drop a fresh one on a phone whose clock is skewed.
  - **The fix.** Use `getElapsedRealtimeAgeMillis()` (API 17; `minSdkVersion = 24`) and send
    `at = wall-now − age`. That puts `at` on the same clock as `created_at`.
- **X5. Thresholds are coupled across builds** (VERIFIED for the constants).
  - **Today's thresholds:**

    | What | Value | Where |
    |---|---|---|
    | Blip stale | 300 s | `blips.ts:48` |
    | Blip aging | 60 s | `blips.ts:50` |
    | Presence unknown | 180 s | `presence.svelte.ts:29, 38` |
    | Watch Dark | 300 s | `watch-state.ts:225` |
    | Client stale | 150 s | `watchtower/src/client/index.ts:24` |
    | Box event age | 300 s | `config.ts:129` |
    | Still cadence | 240 s, on main and integration | `session.svelte.ts` |
    | Screen-off cadence | whole minutes | `SharingSchedule.java:67-68` |
  - These ship on four schedules. **The constraint:** a new reader's stale threshold must exceed the
    largest still-cadence of any writer still in the fleet. Otherwise old phones flicker to hollow
    between their fixes on new boards.
  - Screen-off fixes come minutes apart, so every board draws them hollow after 300 s. Telling "on
    a slow cadence" from "lost" needs the writer to declare its cadence: an optional sealed `every`,
    added under rule 1 and shipped after its reader.
- **X6. Old boards are kept open on purpose** (`update.svelte.ts:36`, VERIFIED). After a deploy, a
  board left open runs the old reader until its holder chooses to reload. That is why rule 3 says
  one night, not one deploy.
- **X7. Replayed presence is a fix on the reader only** (LIKELY, LF11).
  - strfry keeps ephemeral events for 300 s (`ephemeralEventsLifetimeSeconds = 300`, strfry.conf
    above), so a new REQ with no `since` receives up to five stored beats per peer.
  - Reading those by `at`, bounded by receipt, changes no wire. It ships one-sided at no compatibility
    cost, which makes it the cheapest S2 change to land first.

---

## 4. Cost

**Code bytes.**
- **Root.** The live receipt shows the landing page at **60,495 of 61,440 B gzipped: 945 B of
  headroom** (`navcom.app/.well-known/navcom-health.json` `root_tiers.first_paint`, VERIFIED, build
  `273b3cc`). That is tighter than CLAUDE.md's "58.5 kB".
  - The shared state table (fresh, aging, stale, last-known) must not be imported by the root.
  - Or, if the grid must draw a blip's state, it must cost under 0.9 kB gzipped.
  - Put it in `packages/core`, pure and with no imports, so the board, the radar, the streets and
    the box read one table. Each picks it up on its own release (X5).
- **Terminal.** 166,742 of 225,280 B, so the S2 reader changes fit (LIKELY 1 to 3 kB).

**Data bytes on the wire** (measured by `event-sizes.mjs`, appendix B, using the repo's own
nostr-tools 2.24.2 and @noble/post-quantum, with the envelope shapes of `envelope.ts` and
`group.ts`):

| Event | Classical | Hybrid ML-KEM-768 |
|---|---|---|
| Presence wrap, one peer | 1,374 B | 3,551 B |
| `position` signal, 1 holder | 876 B | 3,053 B |
| `position` signal, 3 holders | 1,242 B | 7,773 B |
| Adding `position.at` | 16 B of plaintext, **0 B on the wire** (NIP-44 padding absorbs it) | 0 B |

- **A saving for later** (arithmetic, LIKELY).
  - The KEM ciphertext travels as hex: 2,176 characters for 1,088 bytes. Base64 would be 1,452.
  - That is −724 B per hybrid wrap, so a hybrid presence wrap drops by 20% and a 3-holder position by
    28%.
  - It is a wire change (a new prefix), so it follows rule 3.

**Relay volume per operator** (`volume.mjs`; uploads to the three commons relays, `core/src/relays.ts:25`):

| Cadence | Events an hour (all relays) | 8 h night |
|---|---|---|
| Presence, 3 peers, hybrid | 540 | 14.6 MB |
| Presence, 6 peers, hybrid | 1,080 | 29.3 MB |
| Presence, 12 peers, hybrid | 2,160 | 58.5 MB |
| Exact, walking, 3 holders, hybrid | 720 | 42.7 MB |
| Exact, still in a city with GPS wander past 15 m (LF14), today | **720** | 42.7 MB |
| The same, with S3's `max(15 m, accuracy)` | **45** | 2.7 MB |
| Coarse, on a cell edge with no hysteresis (LF13), worst case | **180** | 10.7 MB |
| The same, with hysteresis | **45** | 2.7 MB |

**The watch holder's download.**
- A holder gets every operator's position **once per relay it listens on**. Duplicates are dropped
  only after they arrive (`board.svelte.ts` `onrepeat`).
- Ten operators walking, exact, with three hybrid holders: **53 MB/h, about 430 MB a night on 3
  relays, and 570 MB on 4** (with `relay.snort.social`, `relays.ts:38`).
- Ten operators standing still: about 80 MB.
- On the prepaid device floor this is the largest cost in S2 and S3, and the S2 memo has to state a
  budget for it.

**Bursts.** A 60 s beat to 6 peers is 6 events, about 21 kB hybrid, to each relay at once (R2).
Jitter costs no bytes.

**Battery.** Not measured. Fewer sends wake the radio less (LIKELY). The Redmi device job should
measure it with `dumpsys batterystats` across the S3 threshold change.

**Hosting.**
- **$0 a month more.**
  - NavCom carries no operator traffic on a relay of its own (CLAUDE.md: relay topology). The commons
    relays carry it, and they bill in patience (R2), not money.
  - The site is static on Vercel. S2 and S3 add no hosted files.
- **The deploy.** One full deploy-gate run is about 20 min on Vercel's two-core builder (LIKELY; the
  last figure is from `docs/build-order.md` 9.9). It runs every workspace, because the release touches
  `packages/core`.

**Release work.**
- The merge is 0 conflicts.
- Verification covers the whole merged tree.
- Then one APK build, one sideload to the Redmi, and one night carried. All of it is people's time,
  and none of it is agent runs.

---

## 5. The measurement that will prove it

1. **The compatibility matrix**, a pure unit test inside `deploy-gate.mjs` (CI is declined, 9.9),
   under 5 s.
   - **Writers:** frozen fixtures of main `273b3cc`, field-native `827a58f` and the candidate. Each
     produces `on-station` (including a restate with 0 remaining), `routine` (held), `position`
     (fresh, kept, retried) and `spot`.
   - **Readers:** main's board `apply`, frozen, and main's core validator. Also the candidate's board,
     presence, `blips` and daemon.
   - **Pass when:**
     - no reader dates a fix later than its true taken-at;
     - no restate moves `routine_due` or `expected_until` later;
     - no unknown `t` moves a blip or enters `waiting`;
     - every pairing whose old reader *cannot* pass is listed by name as accepted. The release line
       then retires it by shipping.
   - **What it would have caught before release:** X1, X2 and X3, as three red rows.
2. **The release-line check:**
   - `curl navcom.app/version.json` `.commit`
   - equals `adb shell dumpsys package app.navcom | grep versionName`
   - equals `git rev-parse --short origin/main`;
   - and `divergence.sh` prints `0 0` for c(i..f) and c(f..i) on every S2 and S3 file.
   - Run it at stage L.
3. **Volume, on the built artifact.** A fake relay in `web/e2e` counts EVENT frames per relay and
   kind over a scripted 30 min.
   - The fixes are still and exact, with a 20 m σ urban wander injected.
   - **Pass:** at most 8 position events per relay (one every 240 s), and never more than 5 events
     to one relay inside 5 s.
   - Repeat on the Redmi through `apps/android/scripts/device-relay.mjs`, which sends nothing past
     the computer.
4. **Replay.** The fake relay replays stored 20913s up to 300 s old, the way strfry does. A peer
   whose last beat is 240 s old must read *aging* or *stale*, never *just heard*.

---

## 6. Doctrine notes

- **Invariant 7 is the reason for rule 3.** Skew between builds is volatile data failing to show its
  age, at the scale of the fleet, and failing silently. That is the failure invariant 2 names
  everywhere else.
- **Invariants 3 and 9.** X2 shows an automatic message hiding somebody past their time on any
  board that predates restates. The spec accepts that. This seat asks the owner to accept it *only
  until a dated release*, and to name the date.
- **"Persist the board for history"** is the second rejected alternative.
- **The install-prompt anti-pattern** limits APK update discovery to two places:
  - the watch's row label;
  - the operator's own Status line.

  There is no banner and no request to the site. **Owner question:** may the APK fetch
  `navcom.app/version.json`? Recommended no, because of what leaves the phone.
- **"Write a new rule when you find a gap."** The wire contract goes into `signals.spec.md:229`'s
  existing "Additive" sentence, and the matrix test replaces prose. Nothing new is added to CLAUDE.md.
- **"A gap has three fates."**
  - **Declined:** an in-app updater for the APK. Only the owner's devices run it, and a reinstall is
    the update path.
  - **Deferred:** the base64 KEM saving. Its trigger is the watch holder's download crossing the
    budget the S2 memo sets.
- **Owner question for Phase 1.** Bring forward the M16 sitting from Phase 2 (§6R), because S2
  cannot pass stage L without it.

---

## 7. Confidence

| Claim | Confidence | Basis |
|---|---|---|
| Divergence, merge cost and the fast-forward | **High**, VERIFIED | Measured with `rev-list`, `numstat` and `merge-tree` |
| X1 to X3 | **High** that the code paths exist, VERIFIED at file:line on both refs | Code read |
| Whether X1 to X3 are happening tonight | **Medium**, LIKELY | Depends on who holds a watch on navcom.app while the Redmi shares |
| Event sizes | **High**, VERIFIED | Measured with the repo's own libraries; the envelope is reconstructed from `group.ts` and `envelope.ts` |
| Hourly volumes | **Medium** | Arithmetic on measured sizes and coded cadences. The wander rate (LF14) is a worst case, not measured on the Redmi |
| R2, the burst ban | **Low to medium**, LIKELY | relay.damus.io's limit was measured once with ~33 kB events. Whether it counts events or bytes is unknown |
| Hosting at $0 | **High** | No relay or host is added |
| Battery | **Unmeasured** | |

---

## Appendix A: `divergence.sh` (file list in `files.txt`, 45 paths)

```bash
#!/bin/bash
# Usage: divergence.sh <repo> <files.txt>. Read-only.
set -u; cd "$1"
M=origin/main; I=origin/relay/integration; F=origin/relay/android-field-native
ex() { git cat-file -e "$1:$2" 2>/dev/null && echo y || echo -; }
ns() { git diff --numstat "$1" "$2" -- "$3" | awk '{a+=$1; d+=$2} END {if (NR==0) print "0"; else printf "+%d/-%d", a, d}'; }
while read -r p; do [ -z "$p" ] && continue
  printf "%s\t%s%s%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n" "$p" "$(ex $M "$p")" "$(ex $I "$p")" "$(ex $F "$p")" \
    "$(git rev-list --count $M..$I -- "$p")" "$(git rev-list --count $M..$F -- "$p")" \
    "$(git rev-list --count $I..$F -- "$p")" "$(git rev-list --count $F..$I -- "$p")" \
    "$(ns $M $I "$p")" "$(ns $M $F "$p")" "$(ns $I $F "$p")"
done < "$2"
# and: git merge-tree --write-tree --name-only --messages origin/relay/integration origin/relay/android-field-native
```

## Appendix B: `event-sizes.mjs` (the core of it)

```js
// node event-sizes.mjs <repo-root>; imports nostr-tools/lib/esm/{pure,nip44}.js and @noble/post-quantum/ml-kem.js
// presence wrap: inner = finalizeEvent({kind:20913, tags:[['p',peer]], content: JSON(payload)}, me);
//   outer content = 'c:'+nip44(JSON(inner)) or 'q:'+hex(ml_kem768 ciphertext)+'.'+nip44(JSON(inner)), signed by a throwaway key
// position signal: content = JSON({v, c: nip44(JSON({position})), k: holders.map(h => 'c:'|'q:<kem hex>.' + nip44(hex(contentSecret)))}),
//   tags [['p',addr],['t','position']], kind 20910
// size = Buffer.byteLength(JSON.stringify(['EVENT', event]))
// payload: {callsign:'Raven-7', status:'out', area:'Lower East Side', until, position:{lat,lon,precision_m:500,at}, watching:true}
```

The hourly volume is `events per hour × bytes × relays`. For the holder's download it is also
multiplied by operators. The cadences are those in §1.4.
