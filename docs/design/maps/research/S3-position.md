# S3 research: position — coarsening that resists inference, and a permission asked on a person's act

**Stage R of foundation S3** ([`map-program-2026-12-22.md`](../../map-program-2026-12-22.md) §4A).
Read 2026-12-22 by the research team (scout, analyst, synthesist). Five research passes ran in
parallel: platforms and permissions, the literature and messengers, and three on storage that feed
[`S4-storage-kit.md`](S4-storage-kit.md). The synthesist re-read the load-bearing primary sources
before writing (marked **re-read**).

**Conventions.**
- **(claim)** marks a vendor's statement about its own product.
- **derived** marks arithmetic done here.
- **unconfirmed** marks a number no primary source gave.
- No search named the project, the owner or anything private.
- Sources with their URLs, read dates and licences are at the end.

**What S3 decides** (§4A):
- raw fixes stay local and are coarsened only at send;
- cells with hysteresis;
- accuracy drives the ring and the "moved" threshold;
- a location permission is asked only on a person's act.

It absorbs LC6, LF6, LF13, LF14 and LC claim 11.

**Where the code is today** (read, not run):
- `coarsen()` in `web/src/lib/terminal/position.svelte.ts` rounds to the **nearest** point of a fixed
  500 m latitude/longitude lattice. There is no offset and no hysteresis.
- `gridFor()` widens the grid to 2, 5 or 10 km when the phone's stated accuracy is worse than 500 m.
  Nothing here does that better: Chrome's own code does the same check, below.
- `fixDue()` in `session.svelte.ts`:
  - **coarse:** sends on any cell change, or every 240 s;
  - **exact:** sends past 15 m.
- The watch runs with `maximumAge: 30_000`. A cell change therefore reaches the watch within seconds
  of the moment it happened.
- `locateOnce()` (`web/src/lib/console/position-once.ts`) is called on every mount of the landing
  page (`+page.svelte:445`). That call is LC6.

---

## Findings that change a decision

1. **The leak is the moment a cell changes, not the size of the cell.**
   - **AOSP's coarse-location code names our exact defect** (re-read, Oreo):
     > The goal of the random offset is to prevent the application from determining that the device
     > is on a grid boundary… It just needs to be large enough to stop information leakage as we
     > cross grid boundaries.
   - The newer source says it directly:
     `Without a random offset it is possible to detect a user's position quite accurately when they
     cross a grid boundary.`
   - **Telegram's "People Nearby"** shows what an attacker does with such transitions. It shared
     distance classes with a declared 500 m privacy radius, and the transitions between classes were
     binary-searched to **10 m** (Caprolu et al.). Telegram removed the feature on 6 Sep 2024.
   - **Bumble floored distances to whole miles**, and the flip points gave exact trilateration.
   - **In geo-indistinguishability terms** (derived), a deterministic grid has no finite ε at all:
     two points 1 m apart on either side of an edge always land in different cells.
   - LF13 is not a quirk. It is the textbook failure.

2. **Redrawing a random offset every session makes it worse, not better.**
   - Dhondt et al. (CCS 2022) recovered Strava's *randomised* privacy zones: **85%** at a 200 m
     radius, **55%** at 1 km.
   - They found that regenerating a zone **"may actually improve our attack's efficacy"**, because each
     new zone adds new crossing points.
   - AOSP's answer is the opposite of a per-session redraw:
     - the offset is secret, Gaussian with **σ = grid/4**;
     - it drifts only **3% an hour** (`CHANGE_PER_INTERVAL = 0.03`, `CHANGE_INTERVAL_MS = 1 hour`);
     - it lives as long as the system process does.
   - The audit's owner option, *"coarse cells chosen once per sign-on with an offset"* (C10), is the
     weaker branch of its own choice.

3. **Independent noise on every 15 s report averages away within the hour, and every platform that
   coarsens also slows down.**
   - **Planar Laplace** (derived): at the paper's ε = ln 4 / 200 m, the per-axis σ is about 250 m.
     240 independent reports (one hour at 15 s) average to **σ ≈ 16 m**. The budget composes
     linearly, as nε.
   - **Android** rate-limits coarse location to **one fix per 10 minutes**: `MIN_COARSE_INTERVAL_MS`,
     and `FASTEST_INTERVAL_MS` on Oreo.
   - **Apple** recomputes approximate location **about four times an hour**.
   - **Location Guard** holds one noisy point for **10, 30 or 60 minutes**.
   - A coarse position sent within seconds of each change, as the code does now, gives away the one
     thing coarseness was meant to hide.

4. **On the floor device, our own coarsening is the only coarsening there is.**
   - Chrome for Android **stopped at version 138 for Android 8 and 9**: "Chrome version 138 is the last
     release that will support Android Oreo and Android Pie", chromium-dev, 18 Jun 2025 (re-read).
     On Android 7–9 the WebView is built into Chrome, so the shell's WebView stops there too
     (inferred).
   - Missing on that phone:
     - Chrome's approximate mode (`accuracyMode`, Chrome Android 153);
     - the `<geolocation>` element (Chrome 144);
     - Android 12's approximate/precise dialog;
     - Android 11's "Only this time" option.
   - A web page on that phone gets a precise fix or nothing.

5. **The audit's LC6 fix does not work in the Android shell.**
   - The audit proposes gating on `navigator.permissions.query`. Android WebView has **no Permissions
     API** (browser-compat data: `false`).
   - Capacitor's `BridgeWebChromeClient` turns **any** geolocation call from the page into a native
     request for COARSE and FINE location. That is exactly how one unasked `locateOnce()` raises the
     Android dialog at launch.
   - The check has to be native: the plugin's `checkPermissions()`, which never prompts. Or the page
     simply never calls geolocation until a person presses something.

6. **An unasked prompt is not free: it can cost the capability for a week, or for good.**
   - **Chrome** embargoes a site after **3 dismissals or 4 ignores**, for **7 days**:
     `kDefaultDismissalsBeforeBlock = 3`, `kDefaultEmbargoDays = 7`. On Android the quiet UI blocks
     after **2 ignores**.
   - **Android 11+** treats a second Deny as "don't ask again".
   - A volunteer who swipes away the launch prompt three nights running has lost location in Chrome
     for a week, and nothing on our screen would say why.

7. **500 m is a guard against a screen, not against someone who keeps a log.**
   - **Krumm (2007):** to stop home inference from GPS traces took **5 km** rounding, **5 km** noise or
     deleting everything within **2 km** of home. At 500 m rounding, inference still succeeded.
   - **Golle & Partridge:** the median anonymity set of a home/work pair is **21** at census-tract
     level and **1** at block level.
   - **de Montjoye:** uniqueness falls only as about the **1/10 power** of resolution.
   - This confirms the doctrine in `visibility.md`: no history, and recipients limited to the watch and
     paired peers, carry more weight than the grid size does. Where a session starts and ends is the
     home signal:
     - Krumm's best algorithm was "Last Destination";
     - Strava hides the first and last **200 m** by default (claim).

8. **The spec changed what `accuracy` means.**
   - The W3C Geolocation draft now defines `accuracy` as the **68% confidence radius (1σ)**, changed
     from 95%. MDN still says 95%. Android's `Location.getAccuracy()` uses 68% as well.
   - A ring drawn at the reported accuracy misses the person about a third of the time.
   - Assuming a circular normal error (derived), a 95% ring is about **1.6×** the reported figure.
   - This bears on S3's "accuracy drives the ring and the moved threshold", and on LF14, where 15 m
     sits inside urban GPS wander.

---

## Part A. Systems studied

Each system fills the template in §4:
1. problem and for whom;
2. interaction;
3. numbers;
4. stack and data;
5. privacy model;
6. failures;
7. licence;
8. take, surpass, forbid. Field 8 is gathered in Part B.

### A1. Android coarse location: AOSP `LocationFudger`

1. **Problem and for whom.** An app holding only `ACCESS_COARSE_LOCATION` must never receive a fine
   fix. The javadoc says the aim is "just to prevent applications with only the coarse location
   permission from receiving a fine location". It has existed since Android 4.2 (2012), so **Android 8
   has it**.
2. **Mechanism, in steps.**
   1. Return the cached result if the same fine fix arrives again.
   2. If an hour has passed, drift the offset.
   3. Strip bearing, speed, altitude and extras.
   4. Add the latitude and longitude offsets, in metres.
   5. Snap latitude to the grid, then snap longitude using the snapped latitude. Our `coarsen()` does
      the same.
   6. Report accuracy as `max(grid, fix accuracy)`.
3. **Numbers** (Oreo re-read, main read by the team):
   - **Grid:**
     - `DEFAULT_ACCURACY_IN_METERS = 2000.0f`;
     - `MINIMUM_ACCURACY_IN_METERS = 200.0f`;
     - on newer Android, `DEFAULT_COARSE_LOCATION_ACCURACY_M = 2000.0f` through the Secure setting
       `LOCATION_COARSE_ACCURACY_M`.
   - **Offset:**
     - Gaussian, `mStandardDeviationInMeters = mGridSizeInMeters / 4.0` (500 m at the default), drawn
       from SecureRandom;
     - drift `CHANGE_INTERVAL_MS = 60 * 60 * 1000` with `CHANGE_PER_INTERVAL = 0.03`;
     - the new offset = `sqrt(1−0.03²)·old + 0.03·fresh`, which keeps σ constant.
   - **Rate:** `MIN_COARSE_INTERVAL_MS = 10 * 60 * 1000`. Oreo: `FASTEST_INTERVAL_MS = 10 minutes`.
   - **Poles:** latitude is clamped 1 m short of 90°. If cos(lat) = 0 the longitude step falls back to
     0.0001.
   - **Published (claim):** "accurate to within about 3 square kilometers". A 2 km grid gives 4 km²
     cells, so the documentation and the code disagree.
   - **Android 17:** an S2-cell, population-density mode behind `density_based_coarse_locations`,
     with `LocationFudgerCache` `MAX_CACHE_SIZE = 20`. The Android Developers Blog (26 Mar 2026)
     says it "replaces this fixed grid with a dynamically-sized area based on local population
     density". No thresholds are published.
4. **Stack.**
   - Runs in system_server.
   - One offset per provider, held in memory and shared by every app on the device.
   - The coarsening inside Play services' Fused Location Provider is closed (unconfirmed).
5. **Privacy model.** On the device. Nothing leaves because of it.
6. **Failures.**
   - Mozilla's Martin Thomson, at a W3C breakout (2025-03-26): "Any of the methods I'm aware of to
     fuzz geolocation fail from a privacy perspective… particularly when location is provided over
     time."
   - Nick Doty raised the case of somebody who repeatedly sits near the border between two cells.
7. **Licence.** Apache-2.0.

**The design comments, verbatim** (Oreo, re-read):
- "This is the primary means of obfuscation" (snap-to-grid);
- "gives nice consistent results and is very effective at hiding the true location";
- "So we choose a random offset and then very slowly move it, to make both approaches very hard."

### A2. IETF `draft-thomson-geopriv-location-obscuring-03` (2011, expired)

1. **Problem.** Obscuring a moving target's reported location.
2. **Mechanism.** A **hidden trigger**, which is hysteresis with randomness. A new report goes out only
   after the target has moved a random 0.5–1.5× the obscuring distance, and the trigger itself is
   offset by up to half that distance.
3. **Numbers.**
   - Grid = 8× the obscuring distance.
   - In the worst case, movement "reveals a location within 66.0%" of the area.
4. **Stack.** None; it is a design note.
5. **Privacy.** The sender obscures before sending.
6. **Failures.** It warns that a **fixed** offset applied with no grid lets one known point reveal the
   whole track.
7. **Licence.** IETF Trust.
- **Its conclusion:** obscuring "is not a substitute for withholding location information".
- **Why it matters:** this is the only source found that designs hysteresis for privacy. It
  randomises the trigger distance, and does not use a fixed band.

### A3. Apple approximate location (iOS 14+)

1. **Problem.** A person grants an app location without precision.
2. **Interaction.**
   - The person turns off the **Precise** switch in the prompt, and the app sees
     `CLAccuracyAuthorization.reducedAccuracy`.
   - An app may ask for reduced accuracy by default: `NSLocationDefaultAccuracyReduced`, or
     `kCLLocationAccuracyReduced` per manager.
   - To upgrade for a moment, `requestTemporaryFullAccuracyAuthorization(withPurposeKey:)` takes a
     purpose string. It **fails outright from the background** or when the key is missing.
3. **Numbers.**
   - "reduced in both space and time using approaches like selecting a nearby point of interest and
     updating the location at most a few times per hour… usually within 1–20 kilometers".
   - WWDC20 session 10660:
     - "a couple of kilometers" in dense cities, "10 kilometers or a bit more" in rural areas;
     - typical radius "around five kilometers";
     - "recomputed about four times per hour".
4. **Stack.** CoreLocation. Region monitoring needs full accuracy.
5. **Privacy.** Quantised on the device. Apple's design reasoning:
   > Simply adding some random noise on top of the user's true location is actually not that
   > secure… it's better to think of… a quantization.
6. **Failures.**
   - The approximate point can land in a neighbouring city.
   - **Safari and WKWebView under reduced accuracy: unconfirmed.** WebKit bug 312748 (approximate
     geolocation) is open, and notes WebKit "keeps a single shared position per page".
7. **Licence.** Proprietary.

### A4. Geo-indistinguishability and the planar Laplace mechanism

Source: Andrés, Bordenabe, Chatzikokolakis and Palamidessi, CCS 2013.

1. **Problem.** One person releases an approximate location to an untrusted service, with a formal
   guarantee and noise added on their own device.
2. **Mechanism.**
   - **The guarantee:** K(x)(Z) ≤ e^{ε·d(x,x′)}·K(x′)(Z). Read it as "ε·r privacy within r".
   - **Sampling, in polar form:**
     - θ ~ U[0, 2π);
     - r = −(1/ε)(W₋₁((p−1)/e) + 1), with p ~ U[0, 1), where W₋₁ is the −1 branch of the Lambert W
       function.
   - **Grid and truncation:** snap the result to a grid with unit u. The guarantee then holds only up
     to r_max, and only if the sampler runs at a smaller ε′ (Theorem 4.1). Truncating to a finite area
     keeps ε (Theorem 4.2).
3. **Numbers.**
   - Running example: ℓ = ln 4 within r = 200 m, so ε ≈ 6.93/km.
   - Distance between the reported and the true point:
     - within about 1 km with probability 0.992;
     - within 690 m at 0.95;
     - within 390 m at 0.75.
   - Derived:
     - mean displacement is 2/ε ≈ 289 m;
     - per-axis σ = √3/ε ≈ 250 m;
     - **240 reports average to σ ≈ 16 m**.
   - Composition: n reports cost nε. The authors call this "satisfactory when the number of queries…
     remains fairly low".
4. **Stack.** A pure function. Location Guard (A5) is the deployed implementation.
5. **Privacy.** Only the noisy point leaves the device.
6. **Failures.**
   - Repeated and correlated reports, as above.
   - Floating-point weakness (A7).
7. **Licence.** Paper on arXiv (1212.1984).

### A5. Location Guard (browser extension)

1. **Problem.** Stop websites reading a precise position through HTML5 geolocation.
2. **Mechanism.**
   - Noise: `epsilon = st.epsilon / st.levels[level].radius`, then `pl.addNoise`. The reported
     accuracy is inflated by the 0.9-quantile radius.
   - **Cache:** if the cached position for the current level is younger than `cacheTime`, the cached
     point is returned even after the person has moved.
   - A "fixed location" mode reports one predefined point.
3. **Numbers** (code defaults):
   - epsilon = 2;
   - Low: 200 m, cached 10 min;
   - **Medium (default): 500 m, cached 30 min**;
   - High: 2,000 m, cached 60 min.
   - Derived: the likelihood ratio at the level's radius is at most e² ≈ 7.4.
4. **Stack.** JavaScript. The random source is **`Math.random()`**, which is not cryptographic. Output
   is not snapped to a grid.
5. **Privacy.** "never stores your real location" (claim).
6. **Failures.**
   - No published attack found.
   - The weak random source and the absence of snapping are this team's reading of the code.
7. **Licence.** MIT/X11 or CeCILL-B.
- **The lesson in its FAQ:** reusing one point avoids generating "too many fake locations which would
  be centered around the real one".

### A6. The predictive mechanism for traces

Source: Chatzikokolakis, Palamidessi and Stronati, PETS 2014.

1. **Problem.** Independent noise on every point of a trace costs nε.
2. **Mechanism.**
   - A "parrot" prediction repeats the last released point.
   - A private test accepts it if the true point is within l + Lap(ε_θ) of it.
   - Only a failed test releases a fresh noisy point.
   - Elapsed time × an assumed top speed can skip the test.
3. **Numbers.**
   - ε = ln 10 / 100 m.
   - Average error **down by up to 40%**, budget spent **down by up to 64%**.
   - It breaks even at about a 46% prediction rate. On taxi data it is *worse* than independent noise
     once the jump probability reaches 0.7 or more.
6. **Failures.** How to reset the daily budget is left open.
7. **Licence.** Paper (arXiv 1311.4008).
- **Lesson:** for a person walking slowly and sampled often, most updates should repeat the last point.

### A7. Floating-point attacks on Laplace noise, and the snapping fix

Source: Mironov, CCS 2012.

- **The attack.**
  - Textbook floating-point Laplace (λ·ln U) produces a "porous" set of outputs: some are possible
    from one input and impossible from its neighbour.
  - It broke all four systems tested: PINQ, Airavat, Fuzz and GUPT.
  - An 18,000-record database was rebuilt in fewer than 1,000 queries.
- **The fix.**
  - Clamp, add the noise, then **snap the final output** to a power-of-two lattice Λ ≥ λ.
  - Rounding *before* adding the noise is a "false start".
  - The noise must use a uniform drawn over all doubles in (0, 1).
- **For JavaScript, in practice:**
  - use `crypto.getRandomValues`;
  - snap the *final* noisy coordinate to the coarse lattice;
  - in the plane, apply Andrés's ε′ adjustment.

### A8. ⚠ Strava's endpoint privacy zones

Source: Hassan, Hussain and Bates, USENIX Security 2018 (with Dhondt et al., CCS 2022).

1. **Problem.** Fitness apps hide the stretch of a route inside a fixed circle around home.
2. **Attack.**
   - For each pair of activity endpoints and each permitted radius, solve for the circle's centre, then
     vote across activities.
   - Dhondt et al. add the road network and leaked distances.
3. **Numbers.**
   - **Hassan et al.:**
     - 2.36M zone activities from 432,022 athletes;
     - **84%** of zone users located, **95.1%** of those with three or more such activities;
     - fuzzing endpoints by F = 200 m cut success to **15% or less** at r = 0.25 mi;
     - a Laplace-shifted centre was still broken **36–45%** of the time, against 0.25–6.2% for random
       guessing.
   - **Dhondt et al.:**
     - **85%** at 200 m, **55%** at 1 km, *against the randomised zones now in use*;
     - rounding the leaked distances to about **500 m** defeated the attack;
     - noisy distances "get averaged out".
   - **Strava's current settings (claim):** the first and last 200 m hidden by default, an address hidden
     "within a 1-mile radius", and the admission that this "does not mean it would be impossible for
     someone to deduce a hidden location".
4. **Stack.** Server-side truncation of public activities.
5. **Privacy.** Public by default. This is the opposite of our recipients-only rule.
6. **Post-mortem.**
   - The 2018 global heatmap (27M users) exposed military bases and patrol routes.
   - After disclosure, Strava randomised the centre of each zone (claim), and that randomised design
     was then broken in 2022.
7. **Licence.** Proprietary. Dhondt et al. 2022 is CC BY 4.0.

### A9. ⚠ Trilateration against rounded or snapped values

1. **Problem.** Showing "how far" without showing "where".
2. **Mechanism, case by case.**
   - **Tinder** (Include Security, 2014): a 15-decimal `distance_mi` let three spoofed observers place a
     person "within 100ft". Tinder now **snaps users to 1×1 mile cells and uses the cell centre**, which
     defeats the attack (Dhondt et al., USENIX Security 2024).
   - **Grindr:**
     - 2018: "6 to 16 feet" (secondary);
     - 2019 (Pen Test Partners): a house or building;
     - 2024: rounds to 3 decimals on the device, about 111 m, and that square is still found.
   - **Bumble** (Heaton, 2021): floored whole miles, then stepped the spoofed position until the value
     flipped. Each flip sits exactly on an integer distance. Reported 15 Jun, fixed 18 Jun.
   - **Telegram People Nearby** (Caprolu et al., WiSec 2024):
     - distance classes of 500 m and 1 km, with a declared 500 m privacy radius;
     - transitions binary-searched to **10 m**;
     - maximum error from about 400 m (equator) to about 128 m (poles);
     - **removed on 6 Sep 2024**.
3. **The general rule** (from all of these):
   - Any deterministic function of an exact position leaks wherever its output changes.
   - The fixes that held quantise the **input** before anything else is computed.
   - For a moving target, every change of output places that person on a line.
5. **Privacy.** Server-computed distances to strangers.
7. **Licence.** Proprietary. Dhondt et al. 2024 is a USENIX paper.

### A10. Spatial cloaking under movement

- **Gruteser and Grunwald** (MobiSys 2003): k-anonymous quadtree cloaking, median resolution 125 m. They
  concede that "an adversary gains information from tuples overlapping in time and space".
- **Ghinita et al.** (ACM GIS 2009), velocity-based linkage:
  - two consecutive cloaked regions plus a known top speed narrow where the person is;
  - the defence makes every point of the next region reachable from every point of the last;
  - no numbers were read.
- **Lesson:** the release rule must be defined over *consecutive* releases. The time a cell changes,
  plus walking speed, is itself a position fix.

### A11. Re-identification from coarse traces

| Study | Data | Finding |
|---|---|---|
| de Montjoye et al. 2013 ("Unique in the Crowd") | 1.5M users, 15 months, about 6,500 antennas, hourly | **4 points identify 95%**; 2 identify more than 50%; uniqueness ∝ about resolution^(−1/10) |
| Golle and Partridge 2009 | US census | Median anonymity of a home/work pair: **1** (block), **21** (tract), **34,980** (county) |
| Zang and Bolot 2011 | 30 billion call records, 25M users | Top 2–3 locations give small anonymity sets at cell or sector level |
| Krumm 2007 | 172 subjects, 2 or more weeks of GPS | Home found to a **median of about 60 m**. Stopping it took **5 km** rounding, 5 km noise, or a **2 km** deletion radius. At 500 m rounding it still succeeded. Sampling every 4 min instead of every 1 min cut home identification from **85% to 40%** (Hoh et al., cited) |

The 2018 and 2019 NYT location-data investigations were not retrieved, because the site refused the
fetch.

### A12. Live-location sharing: messengers and family apps

| System | Durations | Encryption | What remains after it stops | Notes |
|---|---|---|---|---|
| WhatsApp | 15 min, 1 h, 8 h (third-party guides; the official FAQ does not list them) | Sender keys, as for groups. Whitepaper v10 (30 Oct 2026): **D-dimensional chain keys, D ∈ {1, 2, 4, 8, 16, 32}**, so receivers of high-volume, lossy updates can jump ahead without long ratchets | A static thumbnail of the **initial** point, and the last updated point (claim) | Primary devices only |
| Signal | — | — | — | A one-off location sent as a map snapshot. No live location. No official reason was found |
| Telegram | 15 min, 1 h, 8 h (2017). "Until I turn it off" appears only in bug reports | Not stated | — | The API carries `accuracy_radius` and **`proximity_notification_radius`** |
| Apple Find My | One hour, end of day, indefinitely, or a custom period (claim) | With iOS 17 on both sides, "not accessible to Apple" (claim) | Locations kept up to 24 h (claim) | — |
| **Apple Check In** (iOS 17) | Until arrival, or a timer | End-to-end (claim) | "might continue to be shared … for a short time" | Shares **nothing** until a timer passes *and* the person has not responded. Then **Limited** (location, signal, battery) or **Full** (adds the route and last unlock) |
| Google Maps | Unconfirmed | Unconfirmed | — | "may also include where you've recently been" (claim) |
| Snap Map | Ghost Mode for 3 h, 24 h or until turned off | — | — | In Ghost Mode, "location will still be shared with Snap". Hidden from friends after 24 h without opening the app |
| Zenly (closed 2023) | — | — | — | Its precise, fuzzy and frozen modes are unconfirmed |
| ⚠ **Life360** | — | **Server-readable** | — | The Markup (6 Dec 2021): about 12 data partners, **$16M from location data in 2020, about 20% of revenue**; data "not fuzzed or aggregated", reaching partners in about 20 min. It then stopped selling to some brokers, but not all (claim) |

### A13. Android's runtime-permission model

1. **Problem.** Ask in context, and respect a refusal.
2. **Interaction** (developer.android.com):
   - "Wait for the user to invoke the task or action".
   - If `shouldShowRequestPermissionRationale()` is true, explain, with a cancel option.
   - Then request, then degrade gracefully: "Don't link to system settings in an effort to convince the
     user."
3. **Numbers.**
   - **Android 11 (API 30):**
     - Deny "more than once" means don't ask again;
     - "Only this time" is offered for location;
     - the one-time grant ends `ONE_TIME_PERMISSIONS_TIMEOUT_MILLIS = 1 minute` after the app leaves
       the foreground.
   - **Auto-reset of unused apps:** `DEFAULT_UNUSED_THRESHOLD_MS = 90 days`, checked every 15 days.
     Backported to Android 6–10 through Play services from December 2021 (claim). This does reach
     the floor device.
   - **Android 12 (API 31):**
     - the dialog offers Precise or Approximate;
     - "Don't request the `ACCESS_FINE_LOCATION` permission by itself";
     - Google advises COARSE alone where it is enough;
     - downgrading to approximate restarts the app's process.
   - **Background location** must be requested separately. Requested together with foreground
     location, "the system ignores the request".
   - **Android 17 (API 37):** a system **location button** (`USE_LOCATION_BUTTON`,
     `onlyForLocationButton`) gives precise access for one session, from an icon and label the system
     draws.
   - **Play policy (claim):** "coarse instead of fine, foreground instead of background". A rule
     effective 27 Jan 2027 reads "Use coarse location when sufficient".
4. **Stack.** Grants are per app, per UID.
6. **Failures.** Asking too early spends the person's two denials.
7. **Licence.** AOSP, Apache-2.0.

### A14. Web Geolocation and the Permissions API

1. **Problem.** Location for web pages, with the user agent in charge of permission.
2. **Interaction.** The page calls `getCurrentPosition` or `watchPosition`. The user agent runs
   "request permission to use". A page that is not a secure context gets PERMISSION_DENIED.
3. **Numbers.**
   - Status: W3C Candidate Recommendation Draft; Editor's Draft dated 22 Dec 2026.
   - Defaults: `enableHighAccuracy = false`, `timeout = 0xFFFFFFFF`, `maximumAge = 0`.
   - **`accuracy` = "the 68% confidence level in meters (1 standard deviation)"**, changed from 95%.
   - The spec "urges user agents to limit the lifetime to a single browsing session by default".
   - **No user-activation requirement** is in the spec.
   - **`accuracyMode: "approximate"`:**
     - PR #195, which proposed returning "the exact same, cached approximate position… e.g. 15
       minutes", was closed 2026-09-28;
     - PR #233 is open;
     - shipped only in Chrome Android **153**.
   - **`permissions.query({name: 'geolocation'})`:**
     - Chrome 43, Firefox 46, Safari 16;
     - **Android WebView: not supported**;
     - Safari's `change` event never fires (bug 259432);
     - WebKit reports the true state only after the page has used geolocation (bug 293089).
5. **Privacy.** Coordinates go to the page's origin, and from there wherever the page sends them.
6. **Failures.** W3C TAG review #1131: "Requesting several times an approximate location could lead to
   disclosing the real location" unless results are cached or rate-limited. That is finding 3 again.
7. **Licence.** W3C document licence.

### A15. Browser prompt policy: Chrome, Firefox, Safari

1. **Problem.** Spammy prompts.
2. **Guidance.** web.dev: "Never ask on page load or without user interaction."
3. **Numbers.**
   - **web.dev telemetry:** 77% of desktop prompts carry no intent signal. 12% of those are allowed,
     against **30%** after a user interaction.
   - **`permission_decision_auto_blocker.cc`:**
     - `kDefaultDismissalsBeforeBlock = 3`;
     - `kDefaultIgnoresBeforeBlock = 4`;
     - `kDefaultEmbargoDays = 7`;
     - with the quiet UI: 1 dismissal or 2 ignores;
     - on Android, `kClapperIgnoresBeforeBlock = 2`.
   - **Gesture gating:** `kPermissionsGestureGatedPrompts` is off by default. When on, a geolocation
     request without a gesture shows the quiet prompt.
   - **One-time grants:** "Allow this time" in Chrome 116 desktop. It lasts until the page is closed or
     navigated away, 16 hours, or 5 minutes in the background. On Android stable: unconfirmed.
   - **Chrome approximate on Android:**
     - user-facing since 5 May 2026 (claim), using Play services `setGranularity(COARSE)`;
     - a guard in the source reads: `if we detect a precise location leak (accuracy < 2000m) despite
       requesting coarse location, report a position error`.
   - **Firefox** (`PermissionUI.sys.mjs`):
     - the geolocation prompt does **not** require user input; only notifications do;
     - a temporary permission expires after `3600 * 1000` ms;
     - Firefox 115 desktop makes geolocation one-time by default (secondary).
   - **Safari:** one-time until navigation, with a 24-hour option on desktop (secondary).
5. **Privacy.** Some prompt-prediction features may consult Google services. How much they send is
   unconfirmed.
6. **Failures.** Three dismissals mean seven days of silent blocking.
7. **Licence.** Chromium BSD-style; Firefox MPL-2.0.

### A16. The `<geolocation>` element and Android's location button

1. **Problem.** Tie the prompt to an unmistakable click.
2. **Interaction.** A control the browser draws. A click prompts for permission, or recovers it from a
   block.
3. **Numbers.**
   - The `<permission>` origin trial ran in Chrome 126–143.
   - **`<geolocation>` shipped in Chrome 144** on desktop and Android. It is **not supported in
     Android WebView**.
   - WICG draft, 26 Feb 2026:
     - a click counts only after a 500 ms "blocker delay";
     - contrast of at least 3;
     - fewer than 3 elements per permission type.
   - Origin-trial results (claims): +20% successful flows; **54.4%** recovered from a blocked state.
   - Positions: Gecko positive, WebKit no signal.
4. **Stack.** Capacitor Geolocation v9 adds `<os-location-button>`, which reports `system`
   (Android 17+), `compat` or `unavailable`.
6. **Failures.** It does nothing on the floor device or in the WebView.
7. **Licence.** W3C CG licence. The Capacitor plugin is MIT.

### A17. Capacitor and Android WebView geolocation

1. **Problem.** Location inside the Android shell.
2. **Interaction.**
   - The WebView needs three things:
     - `setGeolocationEnabled` (the default);
     - an **app-level** COARSE or FINE grant;
     - an `onGeolocationPermissionsShowPrompt` override, answering with
       `Callback.invoke(origin, allow, retain)`.
   - **Capacitor's `BridgeWebChromeClient` asks for COARSE and FINE whenever the page calls
     geolocation**, and passes `retain = false`.
3. **Numbers.**
   - Plugin v9 defaults: `enableHighAccuracy` false, `timeout` 10,000 ms, `maximumAge` 0,
     `minimumUpdateInterval` 5,000 ms.
   - `enableHighAccuracy` "will be ignored if users didn't grant ACCESS_FINE_LOCATION".
   - The README says coarse is "usually around 2 kilometers".
4. **Stack.** Fused Location Provider, falling back to LocationManager.
5. **Privacy.** The OS fudger (A1) applies if only COARSE is granted.
6. **Failures.**
   - The WebView has no Permissions API and no `<geolocation>` element.
   - Declaring FINE lets a person grant precise location without meaning to.
7. **Licence.** MIT.

---

## Part B. The surpass sheet

### B1. Per system: the best at, the failure, take, surpass, forbid

| System | Best at | Lesson of its failure | NavCom takes | NavCom surpasses it by | Doctrine forbids copying |
|---|---|---|---|---|---|
| AOSP fudger (A1) | A stable grid plus a hidden, slowly drifting offset, and a 10-minute rate limit. Enforced below the app | Its own docs and code disagree on the size (3 vs 4 km²). Fixed 2 km everywhere, until Android 17 | Snap as the main defence. A secret offset with σ = grid/4 and slow drift. A rate limit on coarse releases. Snap longitude from the *snapped* latitude (we already do) | A smaller cell (500 m) made safe by the time quantum and hidden trigger below. Saying the real cell size on the screen (`precision_m`), not a rounded marketing area | — |
| IETF hidden trigger (A2) | Hysteresis designed for privacy, with a random trigger | Expired. Its own verdict is that obscuring is no substitute for withholding | A random trigger distance, 0.5–1.5× | Pairing it with a time quantum and recipients-only sharing | — |
| Apple approximate (A3) | Density-scaled quantisation (1–20 km), recomputed about 4 times an hour | Can place the person in the neighbouring city | Quantisation over noise. A slow cadence | Saying the precision chosen, and its age, on both ends | — |
| Planar Laplace (A4–A6) | A formal guarantee for each release | Linear composition: averaging at 15 s defeats it | Only with reuse (cache or predictive), a cryptographic random source, and a snapped output | Not adopting it as the main mechanism. The grid with offset and a time quantum gives the stability its users had to bolt on | `Math.random()` for anything protective |
| ⚠ Strava zones (A8) | — | Fixed, then randomised, zones both found from where tracks cross them | Hide where a session starts and ends | Live only, never a track, recipients only (`visibility.md`). No public trace to attack | A public trace of any kind (`visibility.md`: "no setting that publishes it") |
| ⚠ Trilateration cases (A9) | Tinder's 1-mile cell centre, which held | Rounding *after* computing on the exact point | Quantise the input, then compute everything (distance, arrow) from the quantised value **for others' screens** | Own display uses the raw fix (LF6). Peers' distances are computed only from what they were sent | A "nearby" lookup or a distance to strangers. Position goes only to the watch and paired peers |
| Re-identification studies (A11) | Quantify what coarse still reveals | — | 500 m is a guard, not anonymity | Holding no history at all: each fix replaces the last | Persisting the board for history (anti-pattern) |
| WhatsApp (A12) | Sender keys with D-dimensional chains for lossy, high-volume updates | The initial and last points stay on recipients' devices | Time-boxed sharing. A lossy-update-friendly ratchet if position ever leaves NIP-17 | On stand-down, the recipient's picture goes hollow, then to a dated last-known mark, then away. **What remains on others' phones is stated** | — |
| Apple Check In (A12) | Nothing shared until it is needed. Limited vs Full tiers | — | Tiers of detail chosen by the sender | — | **Sharing triggered by a missed timer**: invariant 3 (duress never inferred from missed windows) and the anti-pattern "escalate on a missed check-in" |
| Telegram (A12, A9) | An API with an accuracy radius | People Nearby was trilaterated and then removed | `accuracy_radius` as a field | Never offering discovery by distance | `proximity_notification_radius`: an alert that demands attention |
| ⚠ Life360 (A12) | — | Server-readable precise location became a product | — | Nothing readable reaches a server (CLAUDE.md) | Any server-side position at all |
| Android permission model (A13) | Ask on the task. Two denials is final. Approximate is the user's choice | Ask early, lose it for good | Ask only from the press. Ask for COARSE alone when the operator chose coarse (option S3-c) | Saying on the screen which of off, denied and unavailable is true (already in `position.svelte.ts`) | Linking to settings to persuade (Android's own rule, and the install-prompt doctrine) |
| Web Geolocation and Permissions (A14) | — | `accuracy` was 95% and is now 68%. The Permissions API is missing in WebView and broken in Safari | Read state without prompting where possible | A ring and a "moved" threshold that use the 68% definition (S3-d) | — |
| Chrome prompt policy (A15) | Embargo protects people from spam | It also locks out a person who dismissed by reflex | Never prompt without a press | — | A prompt on load (LC6) |
| `<geolocation>`, location button (A16) | The browser or OS draws the control, so the click is unmistakable | Missing on the floor device and in the WebView | Progressive enhancement over a plain button | — | — |

### B2. What the research says about each S3 decision

These are the research team's readings for the S3 loop to test. **They are not decisions.**

**S3-a. Raw fixes stay local; coarsened only at send.**
- Every platform coarsens at a boundary below the consumer: system_server, CoreLocation.
- Here the app is both the sensor and the sender, so the boundary is the send function.
- **Take:**
  - The raw fix lives in memory only, never in storage (Wipeable or otherwise).
  - It drives the operator's own distance, arrow and ring (LF6).
  - Everything sent, *and everything computed for another person's screen*, comes from the coarsened
    value.
- **Supported unanimously.**

**S3-b. Cells with hysteresis.** The evidence says hysteresis alone is not enough.
- A fixed band moves the leak from "on the line" to "a fixed distance past it" (derived). No source
  evaluates plain hysteresis. The one design that uses it, the IETF draft, randomises the trigger.
- The combination the sources support has four parts:
  1. **A secret offset per device**, drawn from `crypto.getRandomValues`:
     - Gaussian with σ = cell/4, drifting slowly, never redrawn per sign-on (A1, A8);
     - stored in the **Wipeable** tier, so a panic wipe destroys it;
     - **Open question:** how long it lives. A per-boot lifetime like AOSP's is not available to a web
       page. Weekly is a candidate.
  2. **A randomised hidden trigger:**
     - the released cell changes only once the offset point is a random 0.5–1.5× the cell's half-width
       past the edge (A2);
     - this replaces "any change of cell".
  3. **A time quantum:**
     - coarse releases go at most every T, on a fixed cadence whether or not the cell changed, so the
       crossing time is known only to within T;
     - **derived:** at walking pace (about 1.4 m/s), T = 5 min is about 420 m of path, comparable to
       the cell itself;
     - Android uses 10 min and Apple about 15 min;
     - the heartbeat's freshness (S2) still runs at its own cadence; only the coordinates wait.
  4. **No independent noise per report.** If noise is ever added, it is reused (A5, A6), drawn from a
     cryptographic source and snapped (A7).
- **Test** (property-based, D1):
  - a seeded walk along a cell edge, recorded by a hostile recipient;
  - the boundary-location error is scored against the cell size;
  - the current code's score is the baseline.

**S3-c. Mapping the operator's precision choice to the OS permission** (shell only; an option, not a
finding).
- If the operator chooses **coarse**, the shell could request **COARSE only**. The OS fudger then
  applies a 2 km grid, a hidden offset and a 10-minute limit beneath anything the page does. That is
  a guarantee a compromised page cannot undo.
- **The cost:** coarse becomes about 2 km, not 500 m. `gridFor()` already labels it honestly as 2 km.
- Choosing **exact** later needs a FINE upgrade: a second prompt on Android 12+, from a press.
- **An owner question** (positioning trade-off), carrying these numbers.

**S3-d. Accuracy drives the ring and the "moved" threshold.**
- Read accuracy as the 68% radius.
- Draw the uncertainty ring at about 1.6× (95%, derived), or label it as 68%.
- **"Moved" for exact sharing:**
  - about `max(15 m, k × accuracy)`, with k chosen in the sweep;
  - **trails and "moved" only from fixes of 25 m or better** (the audit's C6 handling line);
  - Hoh's finding (A11) adds a privacy reason to send less often, not only a battery reason.

**S3-e. Where a session starts and ends.**
- These are the home signal: Krumm's "Last Destination", Strava's 200 m (A8, A11).
- Position runs only while signed on (`visibility.md`), so signing on at home sends home's cell. Two
  options for the loop:
  1. coarse sharing begins only after the first hidden-trigger change or after N minutes;
  2. the first release is held for one quantum.
- **The cost:** the watch sees no position for those minutes.
- What a Distress sends is invariant 2's to decide, and out of scope here.

**S3-f. Density.**
- Apple (1–20 km) and Android 17 scale the cell by population. A 500 m cell in Manhattan is a crowd;
  in a rural county it can be one house (Golle and Partridge: median set of 1 at block level).
- A floor by density needs an offline density grid.
- **This is a bytes-and-data question for S4 and the owner.** It is listed, not recommended.

**S3-g. The permission, asked only on a person's act** (LC6).
1. **Delete the unasked call.**
   - The landing page's `locateOnce()` on mount goes.
   - "Nearest" runs from a control a person presses, labelled with what happens: "Find what's near
     me · asks for your location once".
2. **To use a permission already held without prompting:**
   - **Chrome:** `permissions.query`.
   - **Shell:** the plugin's native `checkPermissions()`. The Permissions API does not exist in the
     WebView.
   - **Safari:** treat `prompt` as unknown, and do not call.
3. **A press is the only path to the OS dialog.** Where available, enhance it with `<geolocation>`
   (Chrome 144+) or `<os-location-button>` (Android 17+), over a plain button.
4. **After a denial**, say so in our own words: denied ≠ off ≠ unavailable, which the code already
   distinguishes. Never deep-link to settings to persuade.
5. **Test against the built shell:**
   - a cold launch with no location grant must show **zero** OS permission dialogs;
   - asserted on the device, because that is where LC6 was seen (`granted=false` on both).

### B3. What doctrine forbids, across S3

- **A position history** on the device or a recipient's device, at any precision (`visibility.md`;
  the anti-pattern "persist the board").
- **Position to anyone but the watch and paired peers.** No discovery, no "nearby", no distance to
  strangers (`visibility.md`).
- **Inferring anything from a position's silence** (invariant 3). Check In's automatic share on a
  missed timer is out.
- **A prompt nobody asked for** (the install-prompt doctrine, applied to permissions; `persist.ts`
  already reasons this way).
- **A mechanism nobody can reach.** The offset's rotation and the precision choice must be visible
  where the operator sets sharing (`verification.md`).

---

## Part C. The numbers, collected

| Quantity | Value | Source |
|---|---|---|
| Android coarse grid | 2,000 m (minimum 200 m) | AOSP (re-read) |
| Android offset | Gaussian, σ = grid/4, drifting 3% an hour | AOSP (re-read) |
| Android coarse rate | 1 per 10 min | AOSP |
| Android published size | "about 3 km²" (claim) against 4 km² in the code | developer.android.com, AOSP |
| Apple approximate | 1–20 km, typically about 5 km, about 4 updates an hour | Apple docs, WWDC20 10660 |
| Location Guard | 200 / 500 / 2,000 m, cached 10 / 30 / 60 min | Code |
| Planar Laplace example | ε = ln 4 / 200 m: 95% within 690 m | Andrés et al. |
| Averaging at 15 s | σ 250 m → about 16 m in 1 h | derived |
| Hidden trigger | 0.5–1.5× the obscuring distance | IETF draft |
| Endpoint hiding | 200 m by default (claim) | Strava |
| Home inference, protective level | 5 km rounding or noise; 2 km deletion | Krumm 2007 |
| Home/work anonymity | 1 / 21 / 34,980 (block / tract / county) | Golle and Partridge |
| Transitions resolved | 10 m | Caprolu et al. (Telegram) |
| Chrome embargo | 3 dismissals or 4 ignores → 7 days (Android quiet UI: 2 ignores) | Chromium |
| Android denials | 2 → final (Android 11+) | developer.android.com |
| Android auto-reset | 90 days unused | AOSP |
| One-time grant | 1 min after leaving (Android); 16 h or 5 min in background (Chrome desktop) | AOSP, Chrome blog |
| `accuracy` meaning | 68% (1σ), formerly 95% | W3C ED |
| Floor browser | Chrome 138 (last for Android 8/9) | chromium-dev (re-read) |
| `accuracyMode` / `<geolocation>` | Chrome Android 153 / Chrome 144; neither in WebView | BCD, Chrome blog |
| `permissions.query` | Chrome 43, Firefox 46, Safari 16; **not in WebView** | BCD |
| Capacitor coarse | "usually around 2 kilometers"; 10 s timeout default | Plugin docs |

## Part D. Unconfirmed, and what to measure on the device

- **Behaviour under reduced accuracy:** Safari and WKWebView pages under iOS reduced accuracy; Chrome
  Android one-time grants on stable.
- **Android 8 itself:** what `accuracy` it reports for a COARSE-only grant in the shell. Measure on the
  floor device.
- **Missing figures:** Zenly's fuzzy mode; Google Maps sharing durations; WhatsApp's durations from a
  first-party page; Apple Check In's delay before alerting.
- **Papers not read:** the 2018/2019 NYT investigations; Xu and Cai; de Montjoye's α (Table S1).
- **To measure** (this machine is not used for builds or browsers; the device lane does it):
  1. cold launch of the shell with no grant: count the OS dialogs (LC6);
  2. a walk along a seeded cell edge, current code against the S3-b scheme: what a recorder learns;
  3. accuracy readings in a street canyon on the floor device, to set k in S3-d.

---

## Sources

All read 2026-12-22. Licence is given where code or a paper licence applies.

**Re-read by the synthesist:**
- AOSP Oreo `LocationFudger.java`:
  https://android.googlesource.com/platform/frameworks/base/+/refs/heads/oreo-release/services/core/java/com/android/server/location/LocationFudger.java
  (Apache-2.0)
- chromium-dev, Android 8/9 support ending at Chrome 138:
  https://groups.google.com/a/chromium.org/g/chromium-dev/c/vEZz0721rUY

**Platforms (AOSP, Apache-2.0):**
- https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/services/core/java/com/android/server/location/fudger/LocationFudger.java
- https://raw.githubusercontent.com/aosp-mirror/platform_frameworks_base/main/services/core/java/com/android/server/location/fudger/LocationFudger.java
- `LocationFudgerCache.java`, `SystemSettingsHelper.java` and `LocationProviderManager.java` (same mirror)
- https://android.googlesource.com/platform/frameworks/base/+/refs/heads/oreo-release/services/core/java/com/android/server/LocationManagerService.java
- https://android.googlesource.com/platform/frameworks/base/+/refs/heads/jb-mr1-release/services/java/com/android/server/location/LocationFudger.java
- https://android.googlesource.com/platform/packages/modules/Permission/+/refs/heads/main/PermissionController/src/com/android/permissioncontroller/permission/utils/Utils.java
- https://android.googlesource.com/platform/packages/modules/Permission/+/refs/heads/main/PermissionController/src/com/android/permissioncontroller/hibernation/HibernationPolicy.kt

**Android developer documentation and policy:**
- https://developer.android.com/develop/sensors-and-location/location/permissions
- https://developer.android.com/develop/sensors-and-location/location/permissions/runtime
- https://developer.android.com/training/permissions/requesting
- https://developer.android.com/about/versions/11/privacy/permissions
- https://developer.android.com/topic/performance/app-hibernation
- https://developer.android.com/guide/topics/permissions/private-alternatives/location-button
- https://developer.android.com/reference/android/webkit/WebChromeClient
- https://developer.android.com/reference/android/webkit/GeolocationPermissions.Callback
- https://android-developers.googleblog.com/2026/03/location-privacy.html (claim)
- https://android-developers.googleblog.com/2021/09/making-permissions-auto-reset-available.html (claim)
- https://support.google.com/googleplay/android-developer/answer/16909972 (policy)
- https://support.google.com/googleplay/android-developer/answer/9799150 (policy)
- https://support.google.com/chrome/answer/95346?co=GENIE.Platform%3DAndroid (claim)

**Apple:**
- https://developer.apple.com/videos/play/wwdc2020/10660/
- https://developer.apple.com/tutorials/data/documentation/corelocation/kcllocationaccuracyreduced.json
- https://developer.apple.com/tutorials/data/documentation/corelocation/cllocationmanager/requesttemporaryfullaccuracyauthorization(withpurposekey:completion:).json
- https://bugs.webkit.org/show_bug.cgi?id=312748
- https://bugs.webkit.org/show_bug.cgi?id=275479

**W3C, WICG and IETF:**
- https://www.w3.org/TR/geolocation/
- https://w3c.github.io/geolocation/
- https://github.com/w3c/geolocation/pull/195
- https://github.com/w3c/geolocation/pull/233
- https://github.com/explainers-by-googlers/approximate-geolocation (CC-BY-4.0)
- https://tag-github-bot.w3.org/gh/w3ctag/design-reviews/1131
- https://www.w3.org/2025/03/26-approximate-geolocation-minutes.html
- https://wicg.github.io/PEPC/permission-elements.html
- https://github.com/WICG/PEPC/blob/main/geolocation_explainer.md
- https://datatracker.ietf.org/doc/html/draft-thomson-geopriv-location-obscuring-03

**Chromium (BSD-style):**
- https://chromium.googlesource.com/chromium/src/+/main/components/permissions/permission_decision_auto_blocker.cc
- https://chromium.googlesource.com/chromium/src/+/main/components/permissions/features.cc
- https://chromium.googlesource.com/chromium/src/+/main/services/device/geolocation/android/java/src/org/chromium/device/geolocation/LocationProviderGmsCore.java
- https://developer.chrome.com/blog/one-time-permissions
- https://developer.chrome.com/blog/geolocation-html-element
- https://developer.chrome.com/blog/permissions-chip
- https://web.dev/articles/permissions-best-practices
- https://groups.google.com/a/chromium.org/g/blink-dev/c/GL0BkdkCIGc
- https://groups.google.com/a/chromium.org/g/blink-dev/c/Txa2H8yu0Yk
- https://blog.google/products-and-platforms/products/chrome/approximate-location-chrome-on-android/ (claim)

**Firefox and browser-compat data:**
- https://raw.githubusercontent.com/mozilla-firefox/firefox/main/browser/modules/PermissionUI.sys.mjs (MPL-2.0)
- https://raw.githubusercontent.com/mozilla-firefox/firefox/main/browser/modules/SitePermissions.sys.mjs (MPL-2.0)
- https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/Permissions.json (CC0)
- https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/PermissionStatus.json (CC0)
- https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/Geolocation.json (CC0)
- https://caniuse.com/mdn-api_geolocation_getcurrentposition_options_accuracymode_parameter

**Capacitor (MIT):**
- https://raw.githubusercontent.com/ionic-team/capacitor/main/android/capacitor/src/main/java/com/getcapacitor/BridgeWebChromeClient.java
- https://capacitorjs.com/docs/apis/geolocation
- https://github.com/ionic-team/capacitor-geolocation

**Papers and tools:**
- Andrés et al., CCS 2013: https://ar5iv.arxiv.org/html/1212.1984
- Location Guard (MIT/X11 or CeCILL-B):
  - https://github.com/chatziko/location-guard
  - `src/js/common/laplace.js`, `src/js/common/browser_base.js`, `src/js/content/content.js`
  - FAQ: https://www.lix.polytechnique.fr/~kostas/showroom-demo/faq.html
- Chatzikokolakis, Palamidessi and Stronati, PETS 2014: https://ar5iv.labs.arxiv.org/html/1311.4008
- Mironov, CCS 2012: https://www.microsoft.com/en-us/research/wp-content/uploads/2012/10/lsbs.pdf
- Hassan, Hussain and Bates, USENIX Security 2018: https://www.usenix.org/system/files/conference/usenixsecurity18/sec18-hassan_0.pdf
- Dhondt et al., CCS 2022 (CC BY 4.0): https://lepoch.at/files/epz-inference-attacks-ccs22.pdf
- Dhondt et al., USENIX Security 2024: https://lepoch.at/files/dating-apps-usesec24.pdf
- Gruteser and Grunwald, MobiSys 2003: https://www.usenix.org/legacy/events/mobisys03/tech/full_papers/gruteser/gruteser_html/paper.html
- Ghinita et al., ACM GIS 2009: https://docs.lib.purdue.edu/ccpubs/119
- Caprolu et al. (Telegram People Nearby): https://ar5iv.labs.arxiv.org/html/2310.13528
- de Montjoye et al. 2013 (CC BY-NC-ND 3.0): https://pmc.ncbi.nlm.nih.gov/articles/PMC3607247/
- Golle and Partridge 2009: https://crypto.stanford.edu/~pgolle/papers/commute.html
- Zang and Bolot 2011: https://api.openalex.org/works/doi:10.1145%2F2030613.2030630
- Krumm 2007: https://www.microsoft.com/en-us/research/wp-content/uploads/2016/12/inference-attack-refined02-distribute.pdf
- Hoang et al. 2016: https://arxiv.org/abs/1604.07850

**Incident write-ups:**
- Include Security (Tinder): https://blog.includesecurity.com/2014/02/how-i-was-able-to-track-the-location-of-any-tinder-user/
- Heaton (Bumble): http://robertheaton.com/bumble-vulnerability/
- Pen Test Partners 2019: https://www.pentestpartners.com/security-blog/dating-apps-that-track-users-from-home-to-work-and-everywhere-in-between/
- Fortune 2018 (secondary): https://fortune.com/2018/09/17/grindr-exposing-users-locations-personal-information/
- Threatpost 2021 (secondary): https://threatpost.com/telegram-triangulation-users-locations/162762/
- Durov on removing People Nearby: https://t.me/durov/343?embed=1

**Messengers and family apps (claims):**
- WhatsApp:
  - https://www.whatsapp.com/security/WhatsApp-Security-Whitepaper.pdf
  - https://faq.whatsapp.com/6780014865351544/
  - https://blog.whatsapp.com/share-your-live-location
- Signal: https://www.github.com/signalapp/Signal-Android/issues/12723
- Telegram:
  - https://telegram.org/blog/live-locations
  - https://core.telegram.org/api/live-location
- Apple:
  - https://support.apple.com/en-us/105104
  - https://support.apple.com/guide/iphone/iphc143bb7e9/ios
  - https://www.apple.com/newsroom/2023/06/ios-17-makes-iphone-more-personal-and-intuitive/
  - https://www.apple.com/legal/privacy/data/en/find-my/
- Google Maps: https://support.google.com/maps/answer/7326816
- Snap:
  - https://values.snap.com/privacy/privacy-by-product
  - https://help.snapchat.com/hc/articles/7012322854932
- Strava: https://support.strava.com/hc/en-us/articles/115000173384
- Zenly: https://zen.ly/
- The Markup (Life360): https://themarkup.org/privacy/2021/12/06/the-popular-family-safety-app-life360-is-selling-precise-location-data-on-its-tens-of-millions-of-user
