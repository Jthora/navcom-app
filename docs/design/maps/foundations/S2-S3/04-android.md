# S2 and S3: perspective 04, Android and mobile platform

**Written 2026-12-22.** One of twelve perspectives in the technical audit of foundations S2 (freshness
and dating) and S3 (position) ([`map-program-2026-12-22.md`](../../../map-program-2026-12-22.md) §3, §4A).

**This seat covers:**
- how Android delivers a fix and its time, in the WebView and in the app's own plugin;
- the runtime permission flow, including the auto-deny after two refusals;
- how Capacitor's `BridgeWebChromeClient` handles the WebView's prompt (`retain=false`);
- location with the screen off, the foreground-service rules, and battery optimisation;
- what has to be true for S2 and S3 to behave the same in a browser and in the app.

**Refs read:**

| Ref | Commit | What it is |
|---|---|---|
| `relay/integration` | `0e52c0bf` | the worktree `~/relay-work/wt/program`, read in place |
| `relay/android-field-native` | `827a58f6` | read with `git show`; what the Redmi A3 runs |
| Capacitor | `@capacitor/android` 8.5.3 | `/Users/jono/Documents/GitHub/navcom-app/apps/android/node_modules/@capacitor/android/capacitor/src/main/` (not installed in the worktree; same version pinned on both branches, `apps/android/package.json:13`) |
| Merged manifest, field-native | build of `827a58f`, 2026-12-18 02:51 | `~/relay-work/navcom/apps/android/android/app/build/intermediates/merged_manifests/debug/processDebugManifest/AndroidManifest.xml`, an existing build output (`versionName="827a58f"`) |
| Chromium | `main`, read 2026-12-22 | `services/device/geolocation/android/…` and `components/permissions/…` on chromium.googlesource.com. Copies are in the session scratchpad, which will not last |

**Conventions.**
- Every finding carries file:line at the ref named, a measurement with its script, or a cited
  primary source (URL, read 2026-12-22).
- Each is marked **VERIFIED** (read in code or docs, end to end) or **LIKELY** (the chain is read,
  but the device behaviour is inferred).
- Nothing was built, pushed or run on a device. §8 lists the device runs this seat needs; the owner
  holds the devices.
- Capacitor paths below are shortened to `cap/…` = `…/@capacitor/android/capacitor/src/main/java/com/getcapacitor/`.
  Field-native Java paths are shortened to `fn:sharing/…` = `apps/android/android/app/src/main/java/app/navcom/sharing/`
  at `827a58f6`.

---

## 0. Three recommendations

1. **In the app, the WebView must never raise Android's location dialog. Only a tap may, through one
   plugin method.**
   - Today any `navigator.geolocation` call in the app can open the system dialog
     (`cap/BridgeWebChromeClient.java:246-268`). That includes calls nobody made with a tap:
     - the landing page on every mount (`web/src/routes/+page.svelte:445`, LC6);
     - the patrol `resume()` that every terminal page runs at load (`session.svelte.ts:1255`);
     - the **Distress screen**, which imports the session module (`routes/terminal/distress/+page.svelte:22`).
   - Android stops showing the dialog after two refusals. The browser blocks the site after one.
     Every unasked prompt therefore spends the ask that a later Share tap needs (P3).
   - The fix: override `onGeolocationPermissionsShowPrompt` in `MainActivity` so it answers from
     Android's current state and never launches a dialog. Add a plugin `askLocation()` that only a
     tap calls. On the web, gate the ambient callers on `permissions.query` returning `granted`.
   - The same change fixes two Capacitor defects:
     - Dismissing the dialog with Back reads as **granted** to the WebView, then fails as "position
       unavailable" (P5).
     - The plugin's status says Android "will ask" after Android has stopped asking (P6).
2. **Date every fix in the device's own wall clock at the edge, from a monotonic age where Android
   has one. Do it in one TypeScript function both paths feed.**
   - The WebView stamps a fix with `Location.getTime()` (A1). For the GPS provider, that is the
     satellites' clock, not the phone's.
   - The plugin compares that same value with `System.currentTimeMillis()` to decide what is fresh
     and what is kept (A3). Android's documentation says not to do that.
   - The plugin should send an age taken from `getElapsedRealtimeNanos()`. The web path should clamp
     its age to the `maximumAge` it asked for.
   - Both paths then hand one `RawFix` shape to the shared S2 state table and the S3 coarsening, so
     the browser and the app cannot drift apart again. They have already drifted twice (V1, V2).
3. **Let accuracy drive S3 on both paths, never the permission. Keep the raw fix in memory and out of
   logs.**
   - The app's plugin coarsens by permission (`fix.ts:24-28`); the web coarsens by accuracy
     (`position.svelte.ts:50-53`). An "exact" fix from the plugin, taken at Android's default
     balanced quality, can be ±100 m to ±1.5 km and still go out as `precision_m: 0` (V1, A5).
   - Android and the W3C spec now both define accuracy as a 68% radius (A6), so one threshold
     formula fits both paths.
   - Android's own `LocationFudger` already solves LF13: a random offset, drifting hourly, applied
     before the snap to the grid (S3 research).
   - In the debug build the Redmi runs, Capacitor prints every plugin event to logcat, including each
     raw screen-off fix (B4). Panic wipe and burn cannot reach logcat. Set `loggingBehavior: "none"`.

---

## 1. Spike: from app launch to the first fix, on each branch

### 1.1 What the merged manifest asks for

| Permission | integration `0e52c0bf` | field-native `827a58f6` |
|---|---|---|
| `INTERNET` | yes (`AndroidManifest.xml:67`) | yes (merged:13) |
| `CAMERA` | yes (`:69`) | yes (merged:15) |
| `ACCESS_COARSE_LOCATION` | **no** | yes (merged:21) |
| `ACCESS_FINE_LOCATION` | **no** | yes (merged:22) |
| `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION` | no | yes (merged:23-24) |
| `POST_NOTIFICATIONS` | no | yes (merged:26) |
| `WAKE_LOCK` | no | yes (merged:28) |
| `USE_EXACT_ALARM`; `SCHEDULE_EXACT_ALARM` (max SDK 32) | no | yes (merged:30-33) |
| `RECEIVE_BOOT_COMPLETED` | no | yes (merged:35) |
| `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` | no | yes (merged:37) |
| `app.navcom.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` (from androidx.core) | LIKELY yes | yes (merged:50-54) |
| `ACCESS_BACKGROUND_LOCATION` | no | no; asserted by `scripts/check-manifest.mjs` (`NEVER`) and `InstalledAppTest.java:47-52` |

- **field-native: VERIFIED** from the existing merged manifest (`targetSdkVersion 36`, `debuggable="true"` at
  merged:63). It matches `check-manifest.mjs`'s `ALLOWED` list exactly.
- **integration: LIKELY.** No build of it exists on this machine. Its source manifest
  (`apps/android/android/app/src/main/AndroidManifest.xml:65-69`) asks only for `INTERNET` and `CAMERA`.
  Capacitor's library manifest is empty (`…/capacitor/src/main/AndroidManifest.xml:1-3`), and the
  androidx versions match field-native's (`variables.gradle:1-16` is identical on both). So the merge
  adds only androidx.core's signature permission.

### 1.2 The sequence on integration (in the app)

1. The app starts. Capacitor turns WebView geolocation on (`cap/Bridge.java:591`) and installs
   `BridgeWebChromeClient` (`cap/Bridge.java:280`). VERIFIED.
2. The landing page mounts (`+page.svelte:409`) and calls `locateOnce()` unasked (`:445`).
   `locateOnce()` calls `getCurrentPosition({enableHighAccuracy:false, maximumAge:60000, timeout:8000})`
   (`position-once.ts:33-36`). VERIFIED.
3. The WebView has no retained decision for the origin, so it calls
   `onGeolocationPermissionsShowPrompt`. Capacitor sees neither location permission held and calls
   `permissionLauncher.launch([COARSE, FINE])` (`cap/BridgeWebChromeClient.java:246-267`). VERIFIED.
4. Neither permission is in the manifest, so Android returns both denied, with no dialog. LIKELY.
5. Capacitor's callback sees `false`. On Android 12+ it checks for COARSE alone, finds it missing,
   and calls `callback.invoke(origin, false, false)` (`:262-263`). The page gets `PERMISSION_DENIED`,
   and `locateOnce` resolves `null` silently (`position-once.ts:35`). VERIFIED in code.
6. **Consequence:** on integration the installed app shows no prompt at launch, but **no location
   ever works in it**:
   - Sign-on with roughly or exact sets `position.denied` (`position.svelte.ts:159`).
   - "Sort by distance" reads *refused* (`directory/[region]/+page.svelte:383-393`).
   - The Lookup screen reads *nowhere*.
   - LC6 is invisible here only because the capability is missing.

### 1.3 The sequence on field-native (what the Redmi runs)

Steps 1 to 3 are the same. Then, because the manifest declares both permissions:

4. **Android's location dialog opens over the landing page at launch** (LC6). On Android 12+ it offers
   Precise or Approximate, then *While using the app*, *Only this time* or *Don't allow* ([location
   runtime permissions][rt]). VERIFIED in code; the audit saw the dialog on the device.
5. What each answer does:

| The person taps | Android grants | Capacitor tells the WebView | First fix | What follows |
|---|---|---|---|---|
| Precise, while using | FINE and COARSE | allow (`:253-254`) | Chromium's `LocationProviderAndroid` with Criteria; `enableHighAccuracy:false` maps to coarse criteria (A2); the time is `Location.getTime()` (A1) | Later pages are allowed silently (`:269-271`) |
| Approximate | COARSE only | allow, on API 31+ only (`:257-261`) | Android's fudged fix: on a grid with an offset, accuracy at least the fudger's level (S3 research). `position.svelte.ts:46-48` notes about 2 km from the field bench | as above |
| Only this time | one-time grant | allow | as above | Revoked shortly after the app goes to the background, so **the next launch asks again** ([requesting][req], "One-time permissions"). VERIFIED in docs |
| Don't allow | nothing; flag `USER_SET` | deny (`:262-263`) | none; `locateOnce` returns `null` | `retain=false` keeps nothing for the next page, so **the next launch asks again**. A second *Don't allow* sets `USER_FIXED`, and Android never shows the dialog again ([requesting][req], "Handle permission denial"). The chain is VERIFIED; that it re-asks each launch is LIKELY (D2) |
| Back, or a tap outside | nothing | **allow**: the empty result map counts as granted (`:61-65`) | Chromium fails with `SecurityException` and reports `POSITION_UNAVAILABLE` (P5) | LIKELY (D3) |

6. **Later, from a tap:**
   - **Sign-on with sharing.** `followFix()` calls `position.start()`, which calls `watchPosition`
     (`session.svelte.ts:570-579`, `position.svelte.ts:139`), and Capacitor asks as in step 3. This one
     is a person's act.
   - **Screen-off sharing.** `NavcomSharingPlugin.start` is refused unless NavCom is the screen
     showing (`fn:sharing/NavcomSharingPlugin.java:72-75`). It asks through Capacitor's plugin route
     (`:76-78`), then for notifications (`:89-96`). Then
     `startForeground(…, FOREGROUND_SERVICE_TYPE_LOCATION)` runs (`SharingService.java:174`). VERIFIED.
   - **If the earlier unasked prompts already spent both refusals,** the plugin's request returns
     denied with no dialog. The page shows *"Location isn't allowed for NavCom, so there is nothing to
     share."* (`NavcomSharingPlugin.java:86`) and offers no way to Android's settings (P7).

---

## 2. Findings

### A. How a fix and its time arrive

| ID | Finding | Evidence | Mark |
|---|---|---|---|
| A1 | The WebView's `GeolocationPosition.timestamp` is `Location.getTime()`. For the GPS provider Android **guarantees** that time comes from the satellites' clock. Other providers may use the phone's clock, "which may be incorrect", and it "should not be used to order or compare locations". So `Date.now() - pos.timestamp` mixes two clocks whenever the phone's clock is off | Chromium `LocationProviderAdapter.onNewLocationAvailable` passes `location.getTime() / 1000.0`; `location_api_adapter_android.cc:97` converts it with `Time::FromSecondsSinceUnixEpoch`; [Location][loc] `getTime()` | VERIFIED |
| A2 | Chromium's Android provider asks for updates with `minTime 0, minDistance 0` and lets Criteria pick the provider. `enableHighAccuracy:true` keeps the GPS at full rate for as long as a watch runs, and the web API has no way to slow it. With the `ApproximateGeolocationPermission` feature on, a low-accuracy request from an app that **holds FINE** fails with *"Cannot generate approximate location."* That would break `locateOnce` in the app. Whether WebView 159 has the feature on is unknown | Chromium `LocationProviderAndroid.java`, `start()` and `registerForLocationUpdates()`; the feature was default-off in Chromium 139 (`components/permissions/features.cc`) and was rolling out in Chrome in May 2026 | the code is VERIFIED; the effect in WebView 159 is LIKELY (D10) |
| A3 | The plugin mixes clocks in three places: `lastKnown()` picks the newest fix by `getTime()` across providers (`fn:sharing/AndroidFixSource.java:125`); it judges age by `System.currentTimeMillis() - best.getTime()` (`:130`); and `kept()` compares the fix's `getTime()` with the tick's wall clock (`SharingSchedule.java:89-91`, used at `SharingService.java:241`). A phone clock running 2 min ahead of GPS time marks every fresh GPS fix *kept*; one running behind puts fixes in the future, and `fix.ts:44` clamps them to now | code; [Location][loc] `getElapsedRealtimeNanos()`: "can be compared with `SystemClock.elapsedRealtimeNanos()` to reliably order or compare locations" | VERIFIED |
| A4 | In the W3C spec, the browser's own cache check compares a cached fix's timestamp with the browser's clock (`cacheTime = acquisitionTime − maximumAge`). On Android a GPS-derived timestamp is checked against a phone clock that may be wrong. A phone running slow by Δ can be handed a fix up to Δ + `maximumAge` old as if it were inside `maximumAge`, and the web cannot tell | [W3C Geolocation][w3c], acquisition steps (CRD dated 2026-12-22) | the spec is VERIFIED; Chromium following it is LIKELY (D4) |
| A5 | On API 31+, the plugin's `getCurrentLocation(provider, signal, executor, consumer)` uses the fused provider first (`AndroidFixSource.java:55-57`) with **no `LocationRequest`** (`:83-88`). AOSP builds `new LocationRequest.Builder(0).build()`, whose default quality is `QUALITY_BALANCED_POWER_ACCURACY`. So the `fine` flag (`SharingService.java:217-218`) does not reach the fused provider, and an "exact" screen-off fix can be a Wi-Fi or cell fix. It is still at most "several seconds" old, never minutes | AOSP `LocationManager.java`; [LocationRequest.Builder][lrb] `setQuality` | VERIFIED |
| A6 | Accuracy means the same thing on both paths: Android's `getAccuracy()` is "the 68th percentile", and the W3C spec now says "68% confidence level … (1 standard deviation)". One threshold formula fits both | [Location][loc] `getAccuracy()`; [W3C][w3c] `accuracy` | VERIFIED |
| A7 | When there is no accuracy, the plugin sends `0` (`AndroidFixSource.java:135`), and `fix.ts:26` reads `0` as no widening. Android guarantees every `LocationManager` fix has an accuracy, so this only bites with mocks and odd providers | code; [Location][loc] class description | VERIFIED (rare) |
| A8 | With the screen off, the WebView gets no fixes: the spec does not acquire for a hidden document, and the timeout does not run while it waits. `position.svelte.ts:17-20` already says so, and the plugin exists for exactly this. **The web is never told that location was switched off.** A watch just goes quiet, so the age of the last fix is the only honest signal (LC3) | [W3C][w3c] §7.2: "the time spent waiting for the document to become visible and for obtaining permission … is not included" | spec VERIFIED; that the WebView's request is removed is LIKELY (D6, D7) |

### P. Permissions

| ID | Finding | Evidence | Mark |
|---|---|---|---|
| P1 | **Four code paths can raise the dialog without a tap in the app on field-native:**<br>- the landing page on mount (`+page.svelte:445`);<br>- `resume()` on any terminal page (`session.svelte.ts:1255`, then `717-723`, `followFix` at `570-579`, `position.svelte.ts:139`);<br>- the map page's own `resume()` (`terminal/map/+page.svelte:45`);<br>- the Distress route, through its `session.svelte` import (`distress/+page.svelte:22`).<br>The last three only fire when signed on and sharing (`position.svelte.ts:132-133`) **and** Android no longer holds the grant, for example a one-time grant that has expired | code | VERIFIED in code |
| P2 | **The OS dialog can cover the Distress screen.** Sign on with exact sharing after granting *Only this time*, lock the phone a few minutes, then open Distress from the Quick Settings tile. The activity shows over the lock (`AndroidManifest.xml:24-25`, `MainActivity`), the Distress page loads the session, `resume()` calls `watchPosition`, and Capacitor launches the permission dialog over Distress. com.md §4 promises that nothing covers Distress; this is the OS breaking that promise, and no page-level e2e can catch it | the chain in P1; one-time revocation per [requesting][req] | LIKELY (D8) |
| P3 | **The ask can be spent before anyone uses it.** On Android 11+ two *Deny* taps make the denial permanent (`USER_FIXED`). In Chrome, *Don't allow* blocks the site from then on (LIKELY). Chrome also embargoes a prompt after 3 dismissals (1 with the quiet UI) or 4 ignores, for 7 days. Android's own guidance: "only prompt users for permissions when they need access to a specific feature; otherwise, you might inadvertently lose the ability to re-request permissions" | [requesting][req]; Chromium `permission_decision_auto_blocker.cc:33-55` | VERIFIED (docs and source) |
| P4 | `retain=false` on every `invoke` (`cap/BridgeWebChromeClient.java:254, 261, 263, 270`) means the WebView asks Capacitor again on every new page: each launch, reload and process restart. **That part is harmless.** With the grant held, Capacitor allows silently (`:269-271`). Keep `false`, because a retained *deny* would survive the person granting it later in Settings | [GeolocationPermissions.Callback][gpc] (`retain`: "beyond the lifetime of a page") | VERIFIED; whether a deny is cached within one page is LIKELY (D2) |
| P5 | **Back reads as granted.** Capacitor's result callback starts with `granted = true` and only clears it on a `false` entry (`cap/BridgeWebChromeClient.java:61-65`). A cancelled request returns empty result arrays ([requesting][req]: "If request is cancelled, the result arrays are empty"), so the WebView is told *allow* (`:253-254`). Chromium then gets a `SecurityException`, calls `newErrorAvailable`, and the native adapter maps every such error to `kPositionUnavailable` (`location_api_adapter_android.cc:118-126`). The page therefore says *unavailable* (a GPS problem) when the truth is *not allowed*, which is the conflation `position.svelte.ts:153-160` was fixed to prevent | code and source | LIKELY (D3) |
| P6 | **The plugin's status can say "ask" after Android has stopped asking.** Capacitor caches "never ask again" in `PluginPermStates` only when the request went through a plugin (`cap/Bridge.java:1167-1194`). The WebView route never writes it. With no cache, `getPermissionStates` returns `PROMPT` (`:1243-1253`), `status()` reports `location: 'ask'` (`NavcomSharingPlugin.java:295, 308-314`), and the page promises *"Android will ask to allow location"* (`NativeSharing.svelte:106`). The tap then fails with no dialog | code | VERIFIED in code |
| P7 | **A mechanism nobody can reach.** `nativeSharing.openAppSettings` (`native-sharing.svelte.ts:270-272`; `NavcomSharingPlugin.java:201-215`) has **no caller** anywhere in `web/src`. A person whose location is permanently denied has no way from NavCom to the one screen that can undo it | `git grep openAppSettings origin/relay/android-field-native -- web/src` returns only the definitions | VERIFIED |
| P8 | `navigator.permissions.query({name:'geolocation'})` in the app does not reflect Android's grant. The WebView answers from its own per-page state, and Capacitor keeps nothing (`retain=false`). So it is not a probe for "will this call raise the OS dialog?", and the audit's C10 fix (*"gate `locateOnce` on `permissions.query`"*) is right for the browser and insufficient in the app | P4's chain | LIKELY (D5) |
| P9 | Two permission requests at once can lose one. `BridgeWebChromeClient` keeps one `permissionListener` field that both the camera (`:113`) and location (`:252`) overwrite. A lost location callback leaves the WebView's request pending forever, and per spec the timeout does not run while waiting for permission. The page would show neither *denied* nor *unavailable* | code; [W3C][w3c] §7.2 | LIKELY (rare) |
| P10 | Downgrading from precise to approximate, in the dialog or in Settings, **restarts the app's process** mid-patrol. If the app goes unused for months, its grants are auto-reset | [location runtime][rt] (Caution); [requesting][req], "Auto-reset" | VERIFIED (docs) |

### B. Screen off, foreground service, battery

| ID | Finding | Evidence | Mark |
|---|---|---|---|
| B1 | The screen-off design meets Android 14+'s while-in-use rule:<br>- it is started only from a visible activity (`NavcomSharingPlugin.java:72-75, 316-319`);<br>- it is a location-type FGS that runs continuously (`SharingService.java:174`);<br>- it is `START_NOT_STICKY`, and an alarm firing after the process died ends sharing instead of trying a background start (`:157-162, 196-204`).<br>Keep all of it. A one-time grant lasts "until the foreground service stops" | [FGS restrictions][fgs] ("must call `startForegroundService()` … while your app has a visible activity"); [requesting][req] | VERIFIED |
| B2 | Alarms are `RTC_WAKEUP` (`SharingService.java:322, 324`), so a wall-clock correction moves the next tick. That fits, because check-in due times are wall-clock, but nothing listens for `ACTION_TIME_CHANGED` to reschedule. Minor | code; [SystemClock][sc] (wall clock "may jump") | VERIFIED |
| B3 | Xiaomi's own battery saver, autostart and "lock in recents" sit outside `isIgnoringBatteryOptimizations` (`NavcomSharingPlugin.java:299-300`). The documented failure on MIUI is that background work "simply does not work right" with default settings. For S2 this means a Redmi's screen-off fixes can stop with no Android signal at all. `status()` catches it only when the page next asks (`:278-281`). On the watch it must read as **aging, then last-known**, never as fresh | [dontkillmyapp: Xiaomi][dkma] (vendor-behaviour claims, not Google docs) | LIKELY (D11) |
| B4 | **Raw fixes reach logcat in debug builds.** `capacitor.config.json` sets no `loggingBehavior`, so it defaults to `debug`, which means logging is on in a debuggable build (`cap/CapConfig.java:290-304`). The Redmi's build is debuggable (merged:63). The JS bridge logs every native result, listener events included (`native-bridge.js:935-939`, `318-339`: `c.dir(JSON.stringify(result.data))`). The console reaches logcat as `Capacitor/Console` (`cap/BridgeWebChromeClient.java:427-446`; `cap/Logger.java:100-101`). Each `tick` carries the unrounded `lat`, `lon` and `accuracy_m` (`NavcomSharingPlugin.java:253-269`). Logcat is outside the Wipeable tier, so neither panic wipe nor burn can reach it | code | the chain is VERIFIED; that it reaches the device log is LIKELY (D9) |
| B5 | The screen-off cost per interval is small and bounded: one request, a 60 s timeout (`SharingService.java:68`), a 90 s wake lock (`:70`), and at least 15 minutes between fixes (`SharingSchedule.java:25`). **The real battery line is the screen-on patrol:** `watchPosition` with `enableHighAccuracy:true` for exact (`position.svelte.ts:162`) runs the GPS at Chromium's full rate (A2) | code | VERIFIED; the drain itself is unmeasured (D12) |

### V. Where the browser and the app already disagree

| ID | Divergence | Browser path | App's screen-off path | Mark |
|---|---|---|---|---|
| V1 | What decides the grid | accuracy: over 500 m, the smallest of 2, 5, 10 km, then whole tens of km (`position.svelte.ts:41-53`) | the **permission**: approximate only, capped at 10 km (`native/fix.ts:20-28`). A precise-permission fix at ±1,500 m goes out "exact" | VERIFIED |
| V2 | `at` in the future | not clamped (`position.svelte.ts:145`) | clamped to now (`fix.ts:44`) | VERIFIED |
| V3 | What "fresh" means | `maximumAge` 30 s for a watch, 60 s for one-shot (`position.svelte.ts:162`, `position-once.ts:36`) | 120 s (`send-fix.ts:41`, `SharingSchedule.java:36`) | VERIFIED |
| V4 | Clock for age | none (`pos.timestamp` taken whole) | mixed clocks (A3) | VERIFIED |
| V5 | Failure vocabulary | `denied` / `unavailable` (`position.svelte.ts:95-96`) | `precise / approximate / denied / ask` and `no-fix / location-off / failed / waiting / unchanged` (`native/sharing.ts:12, 18`) | VERIFIED |
| V6 | Your own fix as held | coarsened before it is kept (`position.svelte.ts:146`), which is LF6 | raw in JS memory until `positionFromFix` (`fix.ts:37-47`) | VERIFIED |

---

## 3. S3 research from this seat: Android already built LF13's answer

AOSP's `LocationFudger`, which produces what an app with only `ACCESS_COARSE_LOCATION` sees:
- *"First we add a random offset to mitigate against detecting grid transitions … Second we snap-to-grid (quantize)."*
- The offset is Gaussian with σ = accuracy / 4. It updates every hour (`OFFSET_UPDATE_INTERVAL_MS = 60 * 60 * 1000`) and moves 3% per update (`CHANGE_PER_INTERVAL = 0.03`).
- It reports `setAccuracy(max(coarseAccuracy, original))`.
- Source: [LocationFudger.java][fudger], read 2026-12-22. VERIFIED.

**What S3 takes from it:**
- a per-session random offset, drawn at sign-on, kept Wipeable and never sent;
- then the snap;
- then hysteresis.

**Where NavCom can go further:** the offset is per sign-on, not per hour. A slow drift lets an
observer of many fixes average the offset out; a fixed one per patrol leaves less to average.

**What doctrine forbids copying:** nothing here.

**Adjacent, for the research team:**
- **The W3C "approximate geolocation" proposal** (TAG review #1131, 2025): `accuracyMode`
  `"precise" | "approximate"`. It names caching (*"a time window of 15 minutes"*) as the defence
  against averaging, which is the same lesson ([TAG #1131][tag]).
- **Android 17's Location Button** (Jetpack `core-locationbutton`, alpha): a system-drawn button
  that grants precise location for a session, from a tap only. It is the platform's own form of
  "asked only on a person's act". It is a native Compose view, it needs `USE_LOCATION_BUTTON`, and
  on Android 16 and below it falls back to the ordinary dialog ([location button][lb]). The Redmi
  is on 16. **Deferred, not rejected.**

---

## 4. The best approach, and two rejected

### Best: one fix pipeline in TypeScript, two thin acquirers, and one gesture-gated door to the OS dialog

1. **The door (S3, asked only on a person's act).**
   - **In the app:**
     - In `MainActivity.onCreate`, after `super.onCreate`, install a subclass of
       `BridgeWebChromeClient`. Its constructor registers activity-result launchers
       (`cap/BridgeWebChromeClient.java:69-70`), so it must be constructed while the activity is
       still CREATED.
     - Override `onGeolocationPermissionsShowPrompt` to call `callback.invoke(origin, coarseOrFineHeld, false)`
       **and never launch a dialog**. This closes P1, P2, P5 and P9 in one place.
     - Add `askLocation()` and `locationState()` to a plugin. `NavcomSharing` already declares the
       `location` alias (`NavcomSharingPlugin.java:35-41`).
     - `locationState()` returns `precise | approximate | ask | blocked | off`:
       - `blocked` is *asked before* (a flag the plugin records when it launches the dialog), and not
         granted, and `shouldShowRequestPermissionRationale` false;
       - `off` is `!LocationManagerCompat.isLocationEnabled`, which is already used at
         `SharingService.java:452-455`.
     - Every tap that needs location (sign-on with sharing, Share, Sort by distance, Lookup, a
       future "near me") awaits `askLocation()` first. Requests made through the plugin keep
       `PluginPermStates` honest, which closes P6.
     - `blocked` shows one sentence and a button to `openAppSettings`, which closes P7. Android's
       guidance is to state the loss without nagging ([requesting][req], "Accept the user's
       preference").
   - **In the browser:**
     - Ambient callers (the landing page and `resume()`) call `navigator.geolocation` only when
       `permissions.query` returns `granted`.
     - Tap paths call it from the tap. `navigator.userActivation.isActive` is the testable form.
   - **Either way:** the landing page's "near you" works silently for anybody who once allowed it,
     and the region picker covers everybody else. `+page.svelte:268-272` already says picking by
     hand must not buy less.
2. **Dating (S2): normalise at the edge, in the device's wall clock.**
   - **Web acquirer:**
     - `age = clamp(Date.now() − pos.timestamp, 0, maximumAgeAsked + 1 s)`, then `at = Date.now() − age`.
     - A negative age (A1, a GPS clock ahead of the phone's) reads as 0, never as the future. That
       closes V2.
     - Use `maximumAge` of 30 s or less wherever a fix is sent, which bounds A4.
   - **App acquirer (Java):**
     - `ageMs = (SystemClock.elapsedRealtimeNanos() − loc.getElapsedRealtimeNanos()) / 1e6`
       (`getElapsedRealtimeAgeMillis()` on API 33+), then `at = System.currentTimeMillis() − ageMs`.
     - Pick the newest last-known fix by elapsed realtime, and decide *kept* from `ageMs`. That
       closes A3.
     - Send `ageMs` across the bridge as well as `at`.
   - **Both produce one shape:**
     `RawFix { lat, lon, accuracy_m: number|null, at, age_s, source: 'web'|'app', permission: 'precise'|'approximate'|null }`.
     Use `null` for unknown accuracy, never 0 (A7).
   - **Both feed one `freshness(at, now)` in core.** That is S2's single state table for the grid,
     the streets, the radar and the board, and it closes V3.
   - **Do not put a clock offset on the wire.** That is consistent with `declined.md` ("clock
     unverified"). The app *can* measure the phone's clock in both directions, through
     `SystemClock.currentNetworkTimeClock()` (API 33) and `currentGnssTimeClock()` (API 29)
     ([SystemClock][sc]). Feed that to `clock.ts`, whose build-stamp proof only works one way
     (`clock.ts:20-25`). It then warns at the point of writing, which is the decline's own
     *"what is built instead"*. Optional, for the app only, and the browser keeps today's behaviour.
3. **Position (S3).**
   - Hold the raw `RawFix` in memory for the person's own blip, distance and arrow (closes LF6 and
     V6). Never persist it.
   - One `toWire(raw, choice, cell)` in core. Its grid is driven by **accuracy** (closes V1), and the
     permission changes only the wording.
   - Then the per-session offset, the snap and hysteresis (§3).
   - Count a move only when distance > max(15 m, 2·√(a₁² + a₂²)), with a as the 68% radius (A6),
     about a 95% test. Instrument M sweeps the factor 2 (plan §5).
4. **Screen off.** The native service is the only way to share with the screen off, on any platform
   (A8). The browser keeps saying the fix freezes while the screen is off, and S2 ages your own blip
   from `at` while the page is hidden.
5. **Logs.** Set `"loggingBehavior": "none"` in `apps/android/capacitor.config.json` (closes B4).
   It is one line and turns off both Capacitor's console bridge and its native logs
   (`cap/Logger.java:100-101`; `CapConfig.java:299-300`). Note that `"production"` turns logging
   *on* (`:296-297`).

### Rejected 1: the plugin as the only fix source in the app (a shim over `navigator.geolocation`)

**For it:**
- monotonic ages;
- `isMock()`;
- control over provider and quality (A5);
- `PROVIDERS_CHANGED_ACTION` events, which would close A8's silence in the app.

**Why it loses:**
- Screen-on fixes would then reach the browser and the app by different mechanisms, with different
  rates, accuracies and failures. That is the drift S2 and S3 exist to stop.
- Every fix would cross the bridge as JSON, with B4's logging exposure.
- More Java to keep in step with Capacitor.

**What we take from it:** the screen-off path keeps the native acquirer, and its timing rule becomes
the shared one.

### Rejected 2: gate the callers and leave Capacitor's chrome client alone (the audit's C10, applied as written)

**Why it loses:**
- In the app, `permissions.query` cannot see Android's grant (P8), so a caller cannot know whether
  its call will raise the OS dialog.
- `resume()` and the Distress route are legitimate ambient callers (the person did choose to
  share), so they would still raise it when a one-time grant lapses (P1, P2).
- It leaves P5, P6 and P9 in place.

**What we keep from it:** the browser half of the door is exactly this.

---

## 5. Risks

**R — robustness**
- **R1.** Upgrading Capacitor could change `BridgeWebChromeClient`'s constructor or its prompt
  handling under the override. Pin it with the androidTest in §7 (P2-T), which fails if any dialog
  appears at launch.
- **R2.** Xiaomi's power management can end the service without any signal (B3). S2 must age the
  last fix, and the app must not claim "sharing" past `status()`'s check (`NavcomSharingPlugin.java:278-281`).
- **R3.** A wrong phone clock still decides `at` on both paths. The edge rule makes the error
  consistent, not zero. The receiver-side bound is S2's (perspective 08).

**E — error handling and reporting.** One state vocabulary, which the browser fills in part and the
app fills completely:

| State | Browser can tell | App can tell |
|---|---|---|
| not asked | `prompt` | `ask` |
| refused once | denied, code 1 | `ask` with rationale |
| blocked | code 1 with no prompt (LIKELY) | `blocked` |
| approximate | accuracy > 1 km (inferred) | `approximate` |
| location off | no, only silence | `off` |
| no fix | codes 2 and 3 | `no-fix` |

- **Each state says itself on screen and never borrows another's words.** P5 is the live example
  of a borrowed word.
- `blocked` is the one that needs an action: the Settings button (P7).

**X — edge cases**
- **X1.** Distress over the lock with a lapsed one-time grant (P2). The door removes it. Until then
  it is a Tier 1 candidate for the fix lane, owner's call (§9).
- **X2.** A clock far behind GPS gets a stale cached fix inside `maximumAge` (A4). Bounded by
  `maximumAge ≤ 30 s` on send paths.
- **X3.** The approximate downgrade restarts the process mid-patrol (P10). `resume()` handles it.
  The S2 consequence: the self blip goes back to *no fix yet*, never to the last value as if fresh.
- **X4.** With Chromium's approximate feature on, `enableHighAccuracy:false` fails in the app while
  FINE is held (A2). `locateOnce` would always return `null` in the app. If D10 shows it, the
  app's one-shot asks with `enableHighAccuracy:true` and coarsens itself.
- **X5.** A wall-clock jump moves RTC alarms (B2). Low.
- **X6.** A mock-location app on the phone. Only the app's path can see it (`Location.isMock()`,
  API 31). Do not branch behaviour on it, because the browser cannot match. At most, tell the
  person themselves.

---

## 6. Cost

| Line | Estimate | How it was reached |
|---|---|---|
| Root console script (60 kB budget, at 58.5 kB per CLAUDE.md) | about +0.2–0.4 kB gz for the gate: `permissions.query`, plus the in-app probe through `window.Capacitor` (the `native/bridge.ts` pattern, about 40 lines) | LIKELY; `npm run verify` decides it. **It must fit in 1.5 kB of headroom** |
| Terminal chunk | about +1–1.5 kB gz for `RawFix`, `freshness`, `toWire`, hysteresis and the move test, moved into core; it replaces two `gridFor` functions | LIKELY |
| `android-app` chunk | +0.2 kB for `askLocation` and `locationState` | LIKELY |
| Java | about 150 lines: the chrome client, two plugin methods, ages from elapsed realtime. No new permission; `check-manifest.mjs`'s `ALLOWED` list does not change | LIKELY |
| Data on the wire | 0, unless S3 decides to send `accuracy_m`: about 15 bytes a position, before sealing | estimate |
| Battery | screen off: unchanged (B5). Screen on: unchanged by this design. The 2·√ move test cuts **sends**, not GPS time (A2) | D12 measures it |
| Time on the floor device | per-fix normalising: microseconds | estimate |
| Hosting | 0 | — |

---

## 7. The measurement that will prove it

**Tests against the built artifact.** Each names the class it closes.

- **P1-T (web, Playwright, built site).**
  - `addInitScript` wraps `getCurrentPosition` and `watchPosition` and counts calls made while
    `navigator.userActivation.isActive` is false and permission is not `granted`.
  - Visit `/`, `/terminal/`, `/terminal/map/` and `/terminal/distress/`, signed on with exact sharing
    and no grant.
  - **Assert 0.** Then tap *Sort by distance* and assert exactly 1.
  - **Why it was missed:** every e2e that touches location pre-grants it (`journey.spec.ts:563`,
    `journey-night.spec.ts:72`, `journey-two-holders.spec.ts:113`, `com-distress.spec.ts:266`), so
    the `prompt` state has never been tested. That is the class.
- **P2-T (app, androidTest beside `InstalledAppTest`).**
  - Revoke both permissions and clear their flags.
  - Launch normally, and separately with `app.navcom.DISTRESS`.
  - Wait 10 s and assert that no window from the package that owns
    `android.permission-group.LOCATION`'s grant UI (`permissioncontroller`) is focused.
  - Then invoke `askLocation()` from a test tap and assert exactly one dialog.
- **S2-T (core, property test).**
  - Generate a phone-clock skew in ±10 min, an age in [0, 2 h] and a source.
  - The app path's `at` is within 1 s of `deviceNow − age`. The web path's `at` is never above
    `deviceNow`. `freshness()` returns the same state for the same `(at, now)` whichever path
    produced it.
- **S3-T (core, property test).**
  - For any accuracy and either permission, `toWire().precision_m ≥ accuracy_m` rounded up to a
    grid (closes V1).
  - Over 1,000 fixes at a cell edge with accuracy-sized noise, the cell changes at most once, and
    the boundary has an offset nobody else knows.
- **B4-T.** A `check-config` assertion beside `check-manifest.mjs`: `loggingBehavior` is `"none"`.

**Device runs I need (scripts in the appendix):**

| # | Measures | Settles |
|---|---|---|
| D1 | permission flags (`USER_SET`, `USER_FIXED`) and the WebView version | the state the Redmi is in now |
| D2 | dialogs per launch and per client-side navigation, with *Don't allow* | P3, P4 |
| D3 | the JS error code after a Back dismissal | P5 |
| D4 | `Date.now() − pos.timestamp` with a correct and a 5-minute-slow clock | A1, A4 |
| D5 | `permissions.query` in the app with the grant held | P8 |
| D6 | the location request with the screen off | A8 |
| D7 | errors when location is switched off mid-watch | A8, LC3 |
| D8 | a dialog over Distress with a lapsed one-time grant | P2 |
| D9 | raw fixes in logcat (count only) | B4 |
| D10 | low-accuracy one-shot with FINE held | A2, X4 |
| D11 | Xiaomi background state | B3 |
| D12 | battery for a 30-minute screen-on patrol, exact against roughly | B5 |

**Most needed first: D1, D2, D3, D8 and D9.**

---

## 8. Doctrine notes

- **This is not a new rule.** It makes the field-native manifest's own comment true: *"asked for
  only when somebody chooses to share"* (`AndroidManifest.xml:110`). It also makes S3's wording
  true. Per CLAUDE.md: prefer the existing idea restated over a new rule.
- **Distress is in a layer nothing covers (com.md §4); invariant 2 is its reason.** P2 is the OS
  breaking that layer, and the page cannot defend against it, because the dialog is not the page's.
  So it belongs at Tier 1 in the fix lane. **Owner question:** confirm Tier 1. The fix is small:
  the chrome-client override alone closes it.
- **Invariant 5.** Logcat sits outside the Wipeable tier and outside burn. A raw position written
  there survives both (B4). Release builds are not debuggable, but the owner's phone runs a debug
  build.
- **Invariant 7.** In the browser, "location off" can only be shown by age (A8). That makes S2's
  `at` the honest source for your own blip too (LC3), not just for peers.
- **The default is Alone.** The door must not make an Alone visitor's map worse:
  - silent where the grant is already held;
  - one tap where it is not;
  - the region picker as an equal (`+page.svelte:268-272`).
- **`declined.md`, "clock unverified".** No skew field on the wire. The app's two-way clock check
  warns at the point of writing, which is the decline's *"what is built instead"*.
- **The install prompt.** Nothing here pitches the app. The browser gets the same door, built from
  what the browser has.
- **Sideloaded build.** No Play policy applies (`AndroidManifest.xml:122`). Play would require the
  Location Button for apps targeting API 37 that only need session location ([location button][lb]).
  That does not bind NavCom, and it is noted for the research team only.

## 9. Confidence

- **High** on everything marked VERIFIED, about two thirds of this document: the manifests, the
  Capacitor and Chromium code paths, the plugin's clocks, and the V-table divergences.
- **Medium** on the device behaviours marked LIKELY: P2, P5, P8, A2's flag, A8 and B4. Each has a
  device run that settles it.
- **The recommendation does not depend on any single LIKELY.** The door is justified by P1, P3,
  P6 and P7, which are all VERIFIED.

---

## Appendix: device scripts (the owner runs these; nothing below prints coordinates)

`PKG=app.navcom`. **D2, D3, D4, D8 and D9 change state.** Each ends by restoring it.

```sh
# D1 — read-only
adb shell dumpsys package $PKG | grep -E "android.permission.(ACCESS_FINE_LOCATION|ACCESS_COARSE_LOCATION|POST_NOTIFICATIONS): "
adb shell dumpsys webviewupdate | grep -iE "current webview package"
adb shell getprop ro.build.version.sdk

# D2 — dialogs per launch (debug build: Capacitor logs BridgeWebChromeClient.java:248)
for p in ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION; do
  adb shell pm revoke $PKG android.permission.$p
  adb shell pm clear-permission-flags $PKG android.permission.$p user-set user-fixed
done
for i in 1 2 3; do
  adb logcat -c; adb shell am force-stop $PKG
  adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1 >/dev/null; sleep 8
  echo "launch $i: asks=$(adb logcat -d | grep -c onGeolocationPermissionsShowPrompt) dialog=$(adb shell dumpsys window | grep -c GrantPermissionsActivity)"
  read -r -p "Tap Don't allow, then press Enter " _
  adb shell dumpsys package $PKG | grep -E "ACCESS_FINE_LOCATION: "
done
# Also: once, navigate / -> /terminal/ -> / inside the app and repeat the asks= count (P4).
# Expected (LIKELY): dialog=1, then 1, then 0; USER_FIXED after the second.
# Restore: the clear-permission-flags lines above.
```

**D3.** In `chrome://inspect`, on the app's landing page, with the flags cleared, run:

```js
navigator.geolocation.getCurrentPosition(p => console.log('ok', Math.round(p.coords.accuracy)), e => console.log('err', e.code, e.message))
```

Press **Back** on the dialog. P5 predicts `err 2 application does not have sufficient geolocation
permissions.`; a correct implementation gives `err 1`.

**D4.** Outdoors, with the grant held, run:

```js
let n = 0; const id = navigator.geolocation.watchPosition(p => { console.log('age_ms', Date.now() - p.timestamp, 'acc', Math.round(p.coords.accuracy)); if (++n >= 20) navigator.geolocation.clearWatch(id); }, e => console.log('err', e.code), { enableHighAccuracy: true, maximumAge: 0 })
```

Then turn off automatic date and time, set the clock 5 minutes slow, and repeat. A1 predicts
`age_ms ≈ −300000` on GPS fixes. Then run `getCurrentPosition` with `maximumAge: 60000` 3 minutes
after the last fix, and record `age_ms` (A4). **Restore automatic time.**

**D5.** In the app, on a freshly loaded page with the grant held:
`(await navigator.permissions.query({name:'geolocation'})).state`. P8 predicts `prompt`.

```sh
# D6 — with an exact watch running in the app
adb shell dumpsys location | grep -c -i "$PKG"
adb shell input keyevent KEYCODE_POWER; sleep 60
adb shell dumpsys location | grep -c -i "$PKG"; adb shell input keyevent KEYCODE_WAKEUP

# D7 — with D4's watch running, without clearWatch
adb shell cmd location set-location-enabled false; sleep 120; adb shell cmd location set-location-enabled true
# record which error callbacks arrived, and when
```

**D8.** Do not press Distress at any point. Steps:
1. Clear the flags (D2).
2. Sign on with exact sharing and answer **Only this time**.
3. Lock the phone for 3 minutes.
4. Open the Distress tile.
5. Run `adb shell dumpsys window | grep -E "mCurrentFocus|GrantPermissionsActivity"`.

P2 predicts a permission dialog in focus over Distress.

```sh
# D9 — counts only, then clears the log
adb logcat -c
adb shell am start -n $PKG/.MainActivity --ei app.navcom.debug.SHARING_MINUTES 1
# signed on with sharing: tap Share on Status, wait 3 minutes for a tick
adb logcat -d | grep -c accuracy_m       # B4 predicts >= 1
adb logcat -c
adb shell am start -n $PKG/.MainActivity --ei app.navcom.debug.SHARING_MINUTES 0
```

**D10.** In the app, with **precise** granted:

```js
navigator.geolocation.getCurrentPosition(p => console.log('ok'), e => console.log('err', e.code, e.message), { enableHighAccuracy: false, maximumAge: 0, timeout: 15000 })
```

`Cannot generate approximate location.` confirms X4.

```sh
# D11 — read-only
adb shell dumpsys deviceidle whitelist | grep -c "$PKG"
adb shell cmd appops get $PKG RUN_ANY_IN_BACKGROUND; adb shell cmd appops get $PKG RUN_IN_BACKGROUND

# D12
adb shell dumpsys batterystats --reset
# 30 min screen-on patrol, exact; then:
adb shell dumpsys batterystats $PKG | grep -iE "gps|location|wake" | head
# repeat with roughly
```

[loc]: https://developer.android.com/reference/android/location/Location
[req]: https://developer.android.com/training/permissions/requesting
[rt]: https://developer.android.com/develop/sensors-and-location/location/permissions/runtime
[gpc]: https://developer.android.com/reference/android/webkit/GeolocationPermissions.Callback
[fgs]: https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start
[lrb]: https://developer.android.com/reference/android/location/LocationRequest.Builder
[sc]: https://developer.android.com/reference/android/os/SystemClock
[lb]: https://developer.android.com/guide/topics/permissions/private-alternatives/location-button
[fudger]: https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/services/core/java/com/android/server/location/fudger/LocationFudger.java
[w3c]: https://www.w3.org/TR/geolocation/
[tag]: https://tag-github-bot.w3.org/gh/w3ctag/design-reviews/1131
[dkma]: https://dontkillmyapp.com/xiaomi

All sources were read on 2026-12-22. The Chromium files cited by path (`LocationProviderAdapter.java`,
`LocationProviderAndroid.java`, `LocationProviderFactory.java`, `location_api_adapter_android.cc`,
`permission_decision_auto_blocker.cc`) are on `chromium.googlesource.com/chromium/src/+/main/`,
under `services/device/geolocation/android/…` and `components/permissions/`.
