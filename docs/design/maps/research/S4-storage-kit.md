# S4 research: storage and the night kit

**Stage R of foundation S4** ([`map-program-2026-12-22.md`](../../map-program-2026-12-22.md) §4A).
Read 2026-12-22 by the research team (scout, analyst, synthesist), in three parallel passes:
browser storage, offline map products, and service-worker updates with streaming verification.
The synthesist re-read the load-bearing Chromium sources before writing them down (marked **re-read**).

Conventions:
- **(claim)** marks a vendor's statement about its own product.
- **derived** marks arithmetic done here.
- **inferred** marks a reading of source code that a measurement on the device should confirm.
- **unconfirmed** means no primary source gave the number.
- No search named the project, the owner or anything private.

**What S4 decides (§4A):**
- a keep-list across releases, tested by enumeration;
- `persist()`;
- quota checks;
- "saved" computed truthfully across overlapping areas;
- bundled assets count as saved.

It absorbs LC1, LF1, LF15–LF19, and items 1.2 and 4.1–4.3.

**Where the code is today** (read, not run):
- **Saving.** `saveArea()` in `web/src/lib/map/tiles.ts` does `fetch`, then `arrayBuffer()`, then a
  one-shot SHA-256, then `cache.put`. The expected `bytes` and `sha256` for each area are compiled into
  `STREET_AREAS`. That is the right trust anchor, the same one Organic Maps uses.
- **Lookup.** `areaAt()` picks the bounding box a point is deepest inside (LF1).
- **Forgetting.** `forgetStreets()` deletes the whole cache, and nothing calls it.
- **Releases.** The service worker carries the saved areas and map assets across releases
  (`carryAreasForward`, `keepMapAssets`; LC1 fixed in `e899032c`, with `worker-keeps.test.ts`).
- **Persistence.** `askToKeep()` (`web/src/lib/terminal/persist.ts`) is called once, at callsign
  creation. Its result is thrown away. Its comment says "Chromium grants it silently".

---

## Findings that change a decision

1. **The floor device's browser has been frozen since mid-2025, and so has the shell's WebView.**
   - The chromium-dev announcement (18 Jun 2025, **re-read**) says: "Chrome version 138 is the last
     release that will support Android Oreo and Android Pie." Version 139 requires Android 10.
   - On Android 7–9 the WebView is built into Chrome (Chromium WebView FAQ), so the shell is capped at
     138 too. This is inferred: no Google statement names the WebView.
   - **What follows:**
     - Test the kit against Chrome 138 exactly.
     - Anything shipped after 138 never reaches the floor device: streaming `digest()`,
       `accuracyMode`, `<geolocation>`.
     - The floor device runs a browser that has had no security fixes since about August 2025. That
       belongs in `delivery.md`'s account of the floor, which today mentions only storage and
       bandwidth.

2. **In the Android shell, `persist()` is always refused, so nothing the WebView stores can be
   protected from eviction.**
   - `aw_permission_manager.cc` (**re-read**) answers `PERSISTENT_STORAGE` with
     `PermissionStatus::DENIED`, for both a request and a status check.
   - Storage Buckets opened with `persisted: true` are created non-persistent without any error.
   - The WebView uses the same content-layer quota manager as Chrome, with no override (inferred).
   - **What follows:**
     - In the shell, the only saved streets that cannot be evicted are the ones bundled in the APK
       (LF18, item 4.2), or files kept by native code in the app's own storage.
     - "Bundled maps count as saved" stops being a convenience. It is the only durable copy the shell
       has.

3. **On a phone with 400 MB free, Chrome is already over its eviction line, and an eviction takes the
   whole origin: maps, directory, and the persona with them.**
   - **The threshold.** Chromium keeps `should_remain_available = min(2 GB, 10% of disk)` free
     (`quota_settings.cc`, **re-read**).
   - **The evictor.** Every 30 minutes it computes
     `amount_to_evict = max(usage − 0.7·pool, shortage)`. The shortage term counts once Chrome's total
     best-effort usage reaches half the shortage (`quota_temporary_storage_evictor.cc`, **re-read**).
   - **What goes.** It removes non-persistent buckets, oldest last access first. MDN: "all of its
     data … at the same time".
   - **Derived, 16 GB phone with 400 MB free:**
     - the shortage is 1.6 GB − 0.4 GB = 1.2 GB;
     - eviction is armed once all sites together hold 0.6 GB.
   - **Derived, 8 GB phone:** armed at 0.2 GB. Our six extracts alone come to 138 MB.
   - A kit saved on Tuesday's wifi and not opened until Friday may be the oldest origin on the phone.
     What protects it is a *granted* `persist()`, nothing else.

4. **`persist()` is asked at the worst moment, and its answer is thrown away.**
   - Chromium decides silently. It grants only if the site is an **installed** web app, or is in the
     top **10** "important" sites (`kMaxImportantResults = 10`;
     `persistent_storage_permission_context.cc`, **re-read**).
   - "Important" is scored on engagement, bookmarks, home-screen install and notification permission.
   - Callsign creation is the moment of lowest engagement the site will ever have, so the request is
     probably denied (inferred).
   - Firefox shows a prompt for it, which is why `persist.ts` waits for a deliberate moment.
   - **Better:** ask again on **"Save for tonight"**, a deliberate act that also explains Firefox's
     prompt, and say what `persisted()` answered in the readiness readout.

5. **`estimate()` cannot see the 400 MB, by specification.**
   - The Storage Standard says quota "must not be a function of the available storage space".
   - Chrome 138 reports 60% of *total* disk. The static-quota feature is disabled in tag 138.
   - A write can pass the quota check and still fail on a full disk.
   - **What follows:**
     - The audit's "check the quota before saving" (C4) cannot protect the floor device.
     - The save has to treat a failed write as a normal outcome.
     - In the shell, native code can read the real free space.

6. **A streamed save avoids the 130 MB peak, but only from the page and only without `tee()`.**
   - **How Chromium stores the body.** Blink's `Cache.put` builds a blob from the streamed body, which
     pages to disk beyond about 1% of RAM. It then streams to the disk cache in 512 KiB chunks
     (inferred from source; profile it).
   - **Hash as it passes.** Do it in a `TransformStream`. `tee()` and `clone()` queue unread data
     "without any limit" (MDN). `fetch()`'s `integrity` option reads the whole body before returning.
   - **Not in a service-worker event.** Chromium's `kRequestTimeout` is **5 minutes** (**re-read**).
     Derived: at 0.8 Mbps, Queens takes about 434 s and Brooklyn about 299 s.
   - **Background Fetch is not a foundation.** It is absent from the WebView, Firefox and Safari, and
     Chrome has proposed deprecating it (blink-dev intent, 24 Nov 2025, Chrome 146).

7. **Every product that lost saved maps lost them to its platform, not to its own code.**
   - **OsmAnd:** storage under `Android/obb` was wiped by Play Store updates (issue #13404; one report
     lost 12 GB).
   - **Gaia GPS:** iOS 5 purged `Caches`.
   - **Organic Maps:** the storage path broke in a May 2022 release.
   - **Our LC1** is the same failure. SvelteKit's own documented service-worker example deletes every
     cache except the current build's (`if (key !== CACHE) await caches.delete(key)`), so any copy of
     that example brings LC1 back.
   - **Workbox** deletes only caches whose names contain `-precache-`.

8. **Truth about what is saved comes from the data, not from boxes.**
   - Organic Maps maps a point to a region by polygon, and the first match wins. That works only
     because its border polygons do not overlap.
   - A PMTiles archive can answer "do you hold the tile at z/x/y" from its own directory (inferred from
     the format and the JS client).
   - So "saved here" (LF1) can be computed by asking the saved archives, not by guessing from
     overlapping bounding boxes.

---

## Part A. Systems studied

Each system fills the template in §4:
1. problem and for whom
2. interaction
3. numbers
4. stack and data
5. privacy model
6. failures
7. licence
8. take, surpass, forbid

Field 8 is gathered in Part B.

### Platform: where the kit lives

#### A1. Chromium quota and eviction

1. **Problem.** Best-effort data for every origin in Chrome for Android, including the kit.
2. **Interaction.**
   - The evictor first runs 5 minutes after start-up, then every 30 minutes.
   - It also runs on a disk-full write error, at most once every 15 minutes.
   - It removes non-persistent buckets in order of `last_accessed`, each bucket whole.
3. **Numbers** (verbatim):
   - `"PoolSizeRatio", 0.8` and `kDefaultPerStorageKeyRatio = 0.75`. Each origin gets **60% of total
     disk**.
   - `"ShouldRemainAvailableBytes", 2048 * kMBytes` and `"ShouldRemainAvailableRatio", 0.1`, combined
     with `std::min` (**re-read**).
   - `"MustRemainAvailableBytes", 1024 * kMBytes` and `"MustRemainAvailableRatio", 0.01`, combined with
     `std::min` (**re-read**). What "must remain" does at the boundary was not read: unconfirmed.
   - `kUsageRatioToStartEviction = 0.7` and `kDiskSpaceShortageAllowanceRatio = 0.5` (**re-read**).
   - `kStoragePressureThresholdRatio = 0.02` (Chrome's own "free up space" notice).
   - Candidate query: `SELECT … FROM buckets WHERE persistent = 0 ORDER BY last_accessed`, with the
     comment `// Only the default bucket is persisted by navigator.storage.persist().`
   - Incognito: the pool is 15–20% of physical memory and each origin gets a third of it.
4. **Stack.** `storage/browser/quota/`, a SQLite table of buckets.
5. **Privacy.** Local. Quota comes from *total* disk on purpose, so it cannot be used to fingerprint.
6. **Failures.**
   - The quota check does not cap a write at free disk for ordinary origins.
   - The name of the error a disk-full Cache Storage write throws is unconfirmed.
   - A bucket with 3 or more errors is skipped by the evictor.
7. **Licence.** BSD-style.

#### A2. Android WebView storage (the shell)

1. **Problem.** Storage for Capacitor shell users.
2. **Interaction.** The WebView uses the same quota manager as Chrome, and
   `AwContentBrowserClient` does not override its settings (inferred).
3. **Numbers.**
   - **Persistent storage is always refused.** `PERSISTENT_STORAGE` → `DENIED` in
     `aw_permission_manager.cc` (**re-read**).
   - **No origin is ever special.** `GetSpecialStoragePolicy()` returns `NULL`, with the comment
     `// Intentionally returning NULL as 'Extensions' and 'Apps' not supported.`, so no origin is
     persistent or unlimited.
   - **This has not changed in years.** A WebView maintainer wrote in 2017 that apps would need a
     callback to grant persistence and "we don't have that right now". In September 2025 the same
     maintainer replied "No, nothing has changed here."
4. **Stack.** Everything lives in the app's own data directory. "Clear storage" wipes it. Whether
   "Clear cache" touches the WebView's Cache Storage is unconfirmed.
5. **Privacy.** Local, inside the app sandbox.
6. **Failures.**
   - `persist()` resolves `false`.
   - A Storage Bucket asked for `persisted: true` is created non-persistent without any error.
   - Whether the evictor runs inside the WebView is not confirmed. Nothing found disables it.
7. **Licence.** BSD-style.

#### A3. Chrome and WebView on Android 8

1. **Problem.** The device floor.
2. **What happened.**
   - The last release for Android 8 and 9 is "Chrome version 138". "Version 139 is the first release
     which sets the minimum Android SDK version to Android 10 (API level 29)" (18 Jun 2025, **re-read**).
   - The build sets `default_min_sdk_version = 29` with no WebView override.
3. **What 138 does have:**
   - OPFS on Android (109+), including `createWritable` and sync access handles;
   - Storage Buckets (122);
   - Background Fetch (74, not in the WebView);
   - `estimate()` with `usageDetails`;
   - real 60%-of-disk quota reporting.
4. **What 138 does not have:**
   - streaming `digest()`;
   - `accuracyMode` (153);
   - `<geolocation>` (144).
6. **Failures.**
   - No security fixes after 138. Whether Google backported any to 138 is unconfirmed.
   - Chrome Help says Chrome needs "Android 10 and up" (claim).
7. **Licence.** BSD-style.

#### A4. Firefox

- **Best-effort limit:** the smaller of 10% of disk and a **10 GiB** group limit.
- **Persistent limit:** **50% of disk, capped at 8 TiB** (`capacityLimit = diskCapacity / 2LL`;
  `maxAllowedCapacity = 8LL * teraByte`).
- **Eviction:** least recently used, by origin, skipping persisted and in-use origins.
- **`persist()`:** shows a **prompt**.
- **`estimate().quota`:** returns the group limit.
- **Background Fetch:** none.
- **Licence:** MPL-2.0.
- **Lesson:** ask from the Save press, so the prompt has a reason the person can see.

#### A5. Safari/WebKit and the 7-day rule

1. **Problem.** iPhone users of the PWA.
2. **Quotas** (WebKit blog, 10 Aug 2023, Safari 17):

   | | Per origin | Overall |
   |---|---|---|
   | Browser apps | up to 60% of disk | 80% |
   | Other apps (embedding a web view) | up to 15% | 20% |
   | Home-screen web apps | as browser apps | as browser apps |

   - `persist()` is granted "based on heuristics like whether the website is opened as a Home Screen
     Web App".
   - `estimate()` is available from Safari 17.
3. **The 7-day rule** (ITP, Safari 13.1, 24 Mar 2020):
   - After **seven days of Safari use with no interaction** with the site, Safari deletes **all
     script-writable storage**: IndexedDB, LocalStorage, and service-worker registrations and their
     caches.
   - Interaction is "click, tap, or keyboard entry"; "Scrolling is not considered user interaction."
   - Home-screen web apps are exempt.
   - Whether `persist()` exempts an origin is **unconfirmed**.
6. **Failures.** An operator who saved Manhattan in Safari, not from the home screen, can lose it a
   week later.
7. **Licence.** Not applicable; read from the blog and docs.

#### A6. `StorageManager`: `persist()`, `persisted()`, `estimate()`

1. **Problem.** Ask the browser to keep data, and find out how much there is.
2. **Spec** (WHATWG Storage, updated 21 Dec 2026):
   - Modes are `"best-effort"` and `"persistent"`. "The user agent cannot clear storage marked as
     persistent without involvement from the origin or user."
   - Usage "cannot be an exact amount".
3. **Numbers.**
   - **Chromium's grant rule:**
     - top-level origins only;
     - refused for session-only cookies;
     - granted if the site is an installed domain, or one of the top 10 important domains (**re-read**).
   - **Opaque-response padding:** `kPaddingRange = 14431 * 1024`, uniform random, about 7 MiB on
     average per opaque response.
   - **First versions:**

     | | Chrome | Firefox | Safari |
     |---|---|---|---|
     | `persist` | 55 | 57 | 15.2 |
     | `estimate` | 61 | 57 | 17 |
5. **Privacy.** The grant uses only local signals.
6. **Failures.**
   - Asked once at the lowest engagement, so likely refused (inferred).
   - `estimate()` cannot see free disk.
   - `QuotaExceededError` is raised only against quota.
7. **Licence.** BSD-style.

#### A7. Storage Buckets

1. **Problem.** Let parts of a site's data be evicted separately.
2. **Interaction.** `navigator.storageBuckets.open(name, {persisted, durability, quota, expires})`.
3. **Numbers.**
   - Shipped in Chrome **122** on desktop, Android and WebView.
   - `durability` is `'relaxed'` (the default) or `'strict'`.
   - Expired buckets are deleted in each 30-minute eviction round.
   - `persisted` is applied only if `PERSISTENT_STORAGE` is granted.
   - Firefox is "positive" but has not implemented it. WebKit has no position; issue #181 is open.
4. **Stack.** Holds IndexedDB and Cache Storage. OPFS is unconfirmed.
6. **Failures.**
   - Chrome only.
   - In the WebView, `persisted` is silently false.
7. **Licence.** BSD-style.
- **Use here:**
  - A **`maps` bucket apart from the default bucket**, which holds the persona and the directory,
    means an eviction can take the maps without taking the person.
  - LRU order cannot be steered, so this is an option to test, not a guarantee.
  - **Never set `expires`.**

#### A8. Origin Private File System (OPFS)

1. **Problem.** Streamed writes and true random-access reads of 13–43 MB archives.
2. **Interaction.**
   - Writing: `getFileHandle`, then `createWritable()`, then `pipeTo`, then `close()`. Writes are not
     visible until close: "User agents try to ensure that no partial writes happen".
   - Reading: `getFile().slice(a, b)`, or `createSyncAccessHandle().read(buf, {at})` inside a worker.
3. **Numbers** (browser-compat data):

   | | Chrome | Chrome Android | WebView | Firefox | Safari |
   |---|---|---|---|---|---|
   | `getDirectory` | 86 | 109 | 109 | 111 | 15.2 |
   | `createWritable` | 86 | 109 | 109 | 111 | **26** |
   | `createSyncAccessHandle` | 102 | 109 | 109 | 111 | 15.2 |

4. **Stack.** The same quota and eviction as Cache Storage, and cleared with site data.
6. **Failures.**
   - Sync handles work only in workers.
   - Safari had no `createWritable` before 26.
   - Whether OPFS writes go through a temporary swap file is unconfirmed.
- **Use here:**
  - Resume from an offset: `createWritable({keepExistingData})` combined with HTTP `Range`.
    `Cache.put` rejects 206 responses (spec §5.4.5).
  - Native range reads without a 206 shim.

#### A9. Background Fetch

1. **Problem.** Downloads that outlive the tab.
2. **Interaction.**
   - Call `backgroundFetch.fetch(id, reqs, {downloadTotal, title, icons})`.
   - The browser shows a progress notification that cannot be dismissed while active.
   - The service worker gets `backgroundfetchsuccess`, `fail`, `abort` and `click` events.
3. **Numbers.**
   - Chrome 74+.
   - Not in the **WebView**, Firefox or Safari.
   - At most `kRegistrationLimitPerStorageKey = 5u`.
   - Quota is checked only against `downloadTotal`.
   - Spec: WICG draft, 21 Apr 2021.
   - **Chrome intent to deprecate:** 24 Nov 2025, for Chrome 146, with one LGTM seen.
5. **Privacy.** The spec warns that a changing IP address during the download "could be used to track
   the user's location over time".
6. **Failures.**
   - Two copies on disk until the private cache is cleared (inferred).
   - Not available in the shell.
7. **Licence.** BSD-style.

#### A10. Cache API: streaming, Range and service-worker lifetime

**Streaming a body into the cache.**
- Blink `Cache.put` loads the body with `CreateLoaderAsBlobHandle`, then the browser writes blob to
  disk cache in `kBufferSize = 1024 * 512` chunks.
- **Android in-memory blob limit:** `memory_size / 100`, so a 43 MB body is file-backed on a 2–3 GB
  phone (inferred).
- **Blob disk budget:** 6% of disk.
- **Transient disk** is about **2×** the archive while the blob and the cache entry both exist
  (inferred).

**What `put` rejects and when it commits.**
- It rejects status **206**, `Vary: *`, and bodies that are disturbed or locked.
- It commits only after "reading all bytes". A body that errors rejects the `put` and leaves any
  existing entry untouched.
- No per-entry size limit was found.

**Range requests.**
- A cached response ignores `Range`.
- Workbox's range plugin does `blob()` then `slice()` and returns a synthetic 206.

**Service-worker lifetime** (**re-read**).
- `kRequestTimeout = base::Minutes(5)`
- `kTimeoutTimerDelay = base::Seconds(30)`

**Licence.** BSD-style; Workbox is MIT.

#### A11. Service-worker updates that keep what people saved

1. **Problem.** A new build must not break pages that are open, or delete what people saved.
2. **Mechanism.**
   - **Waiting.** The new worker waits "until the existing worker is controlling zero clients".
   - **`skipWaiting()` risk.** It means old pages run under the new worker: "If this might break
     things, don't use skipWaiting()" (web.dev).
   - **Updates may skip versions.** "You may not be updating from the previous version. It may be a
     service worker many versions old." (web.dev).
   - **Update checks.** The worker script is compared byte for byte. A registration is stale after
     86,400 s. `updateViaCache` defaults to `"imports"`.
3. **Numbers.**
   - **Workbox** `deleteOutdatedCaches` removes a cache only if all of these hold:
     - its name contains `-precache-`;
     - its name contains the scope;
     - it is not the current cache.
   - **SvelteKit:**
     - `version.name` defaults to `Date.now()`;
     - `version.pollInterval` is 3,600,000 ms on `main`, but **0 in 2.20.0**. Check the installed
       version;
     - on a failed route-chunk load the client calls `updated.check()` and then does a full reload.
   - **Vite** `vite:preloadError` arrived in 4.4.0 (June 2023).
   - **Hosts (claims):**
     - Vercel skew protection: 12 h on Pro, 1 day on Enterprise;
     - Cloudflare keeps Worker versions and Pages deployments **30 days** (since 2026-11-19), and
       recommends shipping older releases' hashed assets inside each new release;
     - Netlify pins a session to a deploy.
6. **Failures.**
   - SvelteKit's example deletes all but the current cache (the LC1 pattern).
   - Hosts that delete old `/_app/immutable/chunks/` files cause chunk 404s (sveltejs/kit #12104;
     our LF19).
   - Hosts that answer a missing chunk with HTML produce a MIME-type error instead of a 404.
   - An Android WebView that never closes may hold an old worker in `waiting` indefinitely
     (unconfirmed).
   - **`Clear-Site-Data: "storage"`** in Chromium wipes Cache Storage, IndexedDB, OPFS, service
     workers and Background Fetch. `"cache"` is the HTTP cache only.
7. **Licence.** SvelteKit, Vite and Workbox: MIT.

#### A12. Streaming hashes

**WebCrypto.**
- MDN: `digest` "does not support streaming input".
- Issue w3c/webcrypto#73 is open. **PR #390** accepts async iterables in `digest` and is open; its
  last commit was 2026-08-06.
- Standards positions: **WebKit "support"** (2026-09-02), **Mozilla "positive"** (2026-09-14).
- No Chrome intent was found.
- It will never reach Chrome 138.

**hash-wasm** (MIT).
- `createSHA256()` with `update`, `digest`, and **`save()`/`load()`** to resume a hash part-way.
- The SHA-2 module is about **7 kB** gzipped.
- 426 MB/s on desktop (claim).

**@noble/hashes** (MIT, audited by Cure53 in 2022).
- Pure JavaScript, incremental.
- 515 MiB/s on desktop (claim).

**Low-end Android.**
- No published SHA-256 benchmark exists.
- The team estimates 40–85 MB/s in WASM, which would hash 43 MB in under a second. **Measure.**

**Option with no library.** WebCrypto's one-shot `digest()` applied **per piece**, as below in A13,
gives:
- native-speed streamed verification;
- piece-level resume;
- no added bytes, which matters against the budget.

#### A13. Verifying in pieces, and diffs between builds

**BitTorrent v2 (BEP 52).**
- A SHA-256 merkle tree over **16 KiB** blocks.
- Pieces are powers of two, each verifiable as it arrives.

**zchunk** (BSD-2-Clause).
- A header checksum, then a checksum per chunk.
- Fetch only the chunks that changed, over HTTP ranges.

**casync** (LGPL-2.1).
- Content-defined chunks: 16 KiB minimum, 64 KiB average, 256 KiB maximum.
- SHA-512/256 by default.

**Kiwix `.meta4`.**
- Whole-file MD5, SHA-1 and SHA-256.
- **80 SHA-1 piece hashes of 4 MiB** each for a 333 MB file, plus 7 mirrors.

**martin `mbtiles diff` / `apply-patch`** (MIT/Apache-2.0).
- Verifies `agg_tiles_hash` before and after a patch, in one transaction.
- MD5 over z, x, y and data.

**RFC 9530** (`Repr-Digest`, `Content-Digest`, February 2024).
- `sha-256` and `sha-512`.
- Useful as a cross-check only. Trust comes from the app's own manifest.

**Subresource Integrity on `fetch()`.**
- It reads the whole body before returning ("Fully read response's body"). **Do not use it here.**

**PMTiles.**
- The docs say an archive cannot be updated "without re-writing the entire file".
- **Item 4.3** therefore means a tile-level diff applied to produce a new file, or whole files.

#### A14. PMTiles v3 and its JavaScript client

1. **Problem.** One file of tiles, read by range.
2. **Format.**
   - A **127-byte header**, then a root directory, metadata, leaf directories and tile data.
   - The header plus the compressed root directory fit in **16,384 bytes**.
   - Each entry holds a Hilbert TileID, an offset, a length and a run length; a run length of 0 marks a
     leaf directory.
   - **No checksum or ETag field.** Tiles are de-duplicated ("70%+").
3. **Client.**
   - `Source.getBytes(offset, length, signal?, etag?)`.
   - `FileSource` slices a `File`/`Blob`. The first read is `getBytes(0, 16384)`.
   - The directory cache holds **100** entries, keyed `getKey()|etag|offset|length`.
   - `Protocol.add(p)` registers the source under `getKey()`.
4. **Serving a saved archive.**
   - Read it from `caches.match(key)` as a `blob()` and wrap it in a custom `Source` that uses
     `blob.slice`.
   - A Cache Storage body in Chromium "streams from the disk_cache::Entry", so slices read from disk
     (inferred).
7. **Licence.** Code BSD-3 (© Protomaps LLC); spec public domain or CC0.

### Products: how others carry maps

#### A15. ⚠ Google Maps offline areas (all claims)

1. **Problem.** Maps without data, for travellers and drivers.
2. **Interaction.**
   - Choose Offline maps, then "Select your own map", adjust the box, and Download.
   - Areas can be renamed or deleted.
   - An "Update offline maps" notice offers "Update now".
3. **Numbers.**
   - **"Offline maps expire 1 year after you download them"**, previously 30 days.
   - Updates run automatically when an area expires "in 15 days or less" and Wi-Fi is on.
   - The area limit (120,000 km² as of 2017) and a cap of about 1.5 GB are unconfirmed.
   - SD-card storage needs Android 6 or later, and moving storage means downloading again.
5. **Privacy.**
   - Offline maps are not available in Incognito.
   - "Recommended maps" are drawn from trips found in Gmail.
6. **Failures.**
   - A map that is old but still usable is deleted on a timer.
   - No transit or walking directions offline.
   - Some countries refuse offline maps.
7. **Licence.** Proprietary.

#### A16. Organic Maps

1. **Problem.** Offline maps for travellers and hikers, as one `.mwm` file per region.
2. **Interaction.**
   - A region tree, shipped inside the app, with per-region progress.
   - Cancel, retry, delete.
   - A region that has a newer version shows `OnDiskOutOfDate` and "Update" with the total size.
3. **Numbers** (code, master):
   - **Catalogue.** `countries.json` carries `"v": 261110` and, for each region, `"s"` (bytes) and
     `"h"` (hash).
   - **Region sizes.** New York 125 MB; Greater London 164 MB.
   - **Free space.** `kDownloadSpaceReserve = 10 * 1024 * 1024`, on top of the full size, with **no
     credit for the file being replaced**. The comment explains why: the outdated map stays on disk
     until the new one is swapped in.
   - **Chunks and resume.** 512 KiB chunks; resume state saved every **10** chunks.
   - **Retries.** `kAutoRetryCounterMax = 3`, 20 s apart. Permission to use cellular lasts 1 hour.
   - **Staleness.** It **restricts editing** after about 3 or 6 months. It never deletes anything.
   - **Data cadence.** Roughly monthly in 2026 (claim).
4. **Stack.**
   - **Write path:** download to `.downloading` plus `.resume`, verify **BLAKE3** against `"h"`, then
     rename to `.mwm`. A mismatch deletes the file (`FailedIntegrityCheck`).
   - **Diffs:** bsdiff plus zlib. **`DIFF_LIST_URL ""` in the public build, so open builds never
     request diffs.**
   - **Folders:** one per version, named YYMMDD. Start-up cleans up only *older* version folders.
5. **Privacy.**
   - The metaserver request carries the data version, the app version and the language.
   - Each file request reveals the IP address and the region name.
   - The diff-list POST, if enabled, would send the **whole on-device inventory**.
   - No user ID was found.
6. **Failures.**
   - A May 2022 release made downloaded maps disappear. The fix required changing the storage
     location.
   - 2026 release notes mention "Not Enough Free Space" on updates and inflated update sizes.
   - Point-to-region lookup returns the first polygon that matches, with no overlap check.
7. **Licence.** Code Apache-2.0. Data ODbL, CC BY-SA 4.0 and CC BY 4.0.

#### A17. ⚠ OsmAnd

1. **Problem.** Offline navigation, as `.obf` region files.
2. **Interaction.**
   - Regions grouped by continent, each with its size.
   - A Local tab shows storage use.
   - Live updates can be hourly, daily or weekly, morning or night. The default is **hourly, at night**.
   - Maps can be moved to a backup folder instead of deleted.
3. **Numbers.**
   - **Retries.** `TRIES_TO_DOWNLOAD = 15`, 8,000 ms apart.
   - **Free space.** The check refuses only if the size exceeds free space: **no margin**.
   - **Live updates.** Allowed only if they need 40% of free space or less.
   - **Delta size (claim).** Live deltas are about **2–4% of the full map per month**, and were
     advised to be reset after 5–6 months (2016).
4. **Stack.**
   - Resume with `Range`.
   - Integrity is a **byte count only, no hash**.
5. **Privacy.**
   - Index requests carry days since install, the number of launches, and a random **`aid`** UUID that
     rotates every 3 months, **on by default**.
   - After each download it posts `file_name`, `file_size` and `download_time` to
     `osmand.net/api/check_download`.
6. **Failures.**
   - **Issue #13404:** maps kept under `Android/obb` were deleted by Play updates. One report lost
     12 GB. Reports ran through 4.3.12, and a maintainer wrote "Should be fixed by #27675" on
     2026-12-22.
7. **Licence.** Code GPL-3.0. Artwork CC-BY-NC-ND 4.0.

#### A18. Gaia GPS (claims; the help centre refused automated fetches)

- **Interaction.** Choose a layer, draw a box, and set Max Zoom (1:12,000 to 1:1,536,000).
- **Failures.**
  - In 2011, iOS 5 purged `Caches` and "files will start randomly disappearing".
  - The 2026.7 notes say "Downloaded maps load more reliably when cell service is spotty", which
    implies a weak network used to stall saved maps.
  - In 2025.3, Delete became Archive.
- **Privacy.** The App Store label lists Location and Identifiers, "used to track you".
- **Licence.** Proprietary.

#### A19. ATAK data packages (ATAK-CIV, GPL-3.0; repository archived 2024-10-18)

- **Format.** A ZIP containing `MANIFEST/manifest.xml` (`<MissionPackageManifest version="2">`).
  Its settings include `uid`, `name`, `onReceiveImport`, `onReceiveDelete` and `deleteWithPackage`.
- **Integrity.**
  - The manifest carries **no hash**.
  - `HashingUtils.verify(file, size, sha256)` checks against values from the transfer announcement,
    outside the package.
- **Retries.**
  - `DEFAULT_DOWNLOAD_RETRIES = 10`.
  - **If any bytes arrived before a failure, the retry count resets to 1** (`PROGRESS_MADE_STATUS_CODE`).
  - Resume uses `offset`.
- **Gaps.** No free-space check, and extraction overwrites files of the same name.

#### A20. Kiwix (kiwix-android, GPL-3.0)

- **Catalogue.** OPDS entries carry `length`, a stable `name` and an `updated` date.
- **Free space.**
  - The size must fit in free space minus what queued downloads still need. No margin.
  - Files over 4 GiB are refused on FAT32.
- **Verification.**
  - Sidecar files: `.sha256` and `.meta4` (4 MiB pieces and mirrors).
  - **Each ZIM file embeds its own MD5**, so it can be checked offline.
  - 4.0.0 (2026-11-17) added a manual integrity checker.
  - No automatic hash check after download was found.
- **Failures** (release notes): resume about a minute late after reconnecting; background downloads not
  working; cancel and resume broken; crashes deleting large files.

#### A21. Flight-bag currency (claims; ForeFlight and faa.gov refused automated fetches)

- **Cycle.** AIRAC revisions run on a **28-day** cycle (56 for a double cycle). Cycle 2612 took effect
  26 Nov 2026.
- **ForeFlight (claims).**
  - It downloads chosen data types for chosen areas, and updates on Wi-Fi when new data is issued.
  - **"Pack"** gathers everything a single flight needs.
- **Lesson.** Currency is a validity window, and a readout can honestly say "current through ..." or
  "superseded on ...".

---

## Part B. The surpass sheet

### B1. Per system

| System | Best at | Lesson of its failure | NavCom takes | NavCom surpasses it by | Doctrine forbids copying |
|---|---|---|---|---|---|
| Chromium quota (A1) | Eviction rules that are fully readable | It evicts the whole origin, oldest first, on any phone short of space | Re-check what is saved **on every open**, not once at save time | A readout that says *kept* or *may be cleared* by what `persisted()` actually answered | — |
| WebView (A2) | — | `persist()` never works there | — | Treating **bundled extracts as saved** (4.2), and holding the shell's saved areas in native storage outside Chromium's quota (an option) | — |
| Chrome 138 freeze (A3) | — | The floor device is frozen and unpatched | Pin the kit's API set to 138. Run the end-to-end test on 138 | Saying so in `delivery.md` | — |
| Safari ITP (A5) | — | Seven days without a tap and saved data is gone | — | On iOS, say "kept only from the Home Screen app" | Nagging people to install (the install-prompt doctrine): state the fact once, where the kit is |
| `StorageManager` (A6) | — | Silent refusal. `estimate()` cannot see free disk | `persist()` on the Save press. `persisted()` shown | A save that **expects** the write to fail and says what failed | A prompt on load |
| Storage Buckets (A7) | Eviction per bucket | Chrome only. Not persistent in the WebView | A `maps` bucket apart from the persona (to test) | — | `expires` on a map |
| OPFS (A8) | Streamed writes and true random reads | Safari had no `createWritable` before 26 | The resume path if the field shows dropped downloads | — | — |
| Background Fetch (A9) | Downloads that outlive the tab | Not in the WebView. Deprecation proposed | — | — | Building a foundation on it |
| Service-worker updates (A11) | Workbox's narrow cleanup rule | SvelteKit's example *is* LC1 | Caches named by purpose. An enumeration test. An **upgrade test from several builds back** | Hashed chunks kept in a cache that spans versions, pruned by "named by the last N builds" (LF19) | `Clear-Site-Data: "storage"` or `"*"`, ever |
| Streaming hashes (A12, A13) | BEP 52 and `.meta4` piece hashes. hash-wasm's resumable state | — | Verify **while** saving. Pieces verifiable on arrival | Per-piece native `digest()` against a piece list hashed into the build: no library bytes | SRI on large fetches (it buffers the whole body) |
| PMTiles (A14) | One file, range-read, de-duplicated | No internal checksum. No in-place update | The hash from our manifest (we have it). A **content-addressed key** that doubles as `getKey()` | "Saved here" answered by the archive's own directory | — |
| ⚠ Google Maps (A15) | Update on Wi-Fi before expiry | **Deletes an old but usable map on a timer** | Auto-update only when it is cheap and the person allowed it | **Never deleting by age**: show "streets as of 3 Nov 2026" (invariant 7's spirit) | Expiry that deletes. Suggestions drawn from private mail |
| Organic Maps (A16) | Hash and size in a catalogue shipped with the app. Temp name, verify, rename. Keep the old file until the new one is verified. Size plus 10 MiB reserve | Its diff list would send the whole inventory. The first matching polygon wins | All of the "best at" column. Non-overlapping polygons (LF1) | Coverage computed from the data (B2-e). A **2× transient** budget on a 400 MB phone | Inventory telemetry |
| ⚠ OsmAnd (A17) | Hourly deltas (claim) | **Data in a location the store may clear.** Telemetry on by default | Delta size as a benchmark for 4.3 | — | A unique ID, download pings, file names reported home |
| Gaia GPS (A18) | Layer and zoom choice | Saved maps stalled by a weak network | **Read the saved copy first, always** | — | Tracking identifiers |
| ATAK (A19) | Hash and size carried outside the package. Retry count reset on progress | No free-space check | **Reset retries when bytes arrive** (suited to a congested cell) | — | — |
| Kiwix (A20) | Files that verify themselves. Piece hashes. Mirrors | Fragile resume and cancel | Piece hashes. A manual "check my kit" | — | — |
| Flight bags (A21) | Currency as a validity window | — | "Streets as of …". A **Pack** for one outing | A readout that says what is missing, not only a green light | — |

### B2. What the research says about each S4 decision

These are the research team's readings for the S4 loop to test. They are not decisions.

**S4-a. A keep-list across releases, tested by enumeration.**
- Keep `navcom-streets` and the map-assets cache by **purpose**, never by build, and never with
  `-precache-` in the name.
- Add an **upgrade test from builds several versions back**, not only the previous one (web.dev).
  `worker-keeps.test.ts` covers the previous build today.
- For LF19, keep `/_app/immutable/*` chunks in a cache that spans versions, pruned to what the last N
  builds name. Add `vite:preloadError` with **a reload once per session**, guarded so it cannot loop.
  Confirm SvelteKit's `pollInterval` in the installed version.
- **Never** send `Clear-Site-Data: "storage"` or `"*"`. Add a test on the built headers.

**S4-b. `persist()`.**
- Ask on **"Save for tonight"**, the deliberate act, as well as at callsign creation.
- Keep the answer and show it.
- Per platform:
  - **Chrome:** often silently refused until the app is installed.
  - **Firefox:** a prompt.
  - **Safari:** granted to home-screen apps.
  - **WebView:** always refused.
- **The readout** says "kept" or "may be cleared if the phone runs short of space", and nothing more.
  One line, no nag.

**S4-c. Quota and space checks.**
- `estimate()` cannot see free disk (A6). Use it only for the origin's own usage.
- Require **size + 10 MiB**, and **2× the size** while a streamed save is in flight (inferred).
- On an update, keep the old file until the new one is verified (Organic Maps).
- Treat a failed write as a normal outcome, with its own sentence on screen.
- **In the shell**, read real free space natively. **Measure on the floor device** how a full disk
  surfaces in Chrome 138: which error is thrown, and when.

**S4-d. The save pipeline** (LF15 and LF16). In order:
1. Ask `persist()`. Take the expected size, the SHA-256 and optionally the piece hashes from the
   compiled manifest.
2. Run the save **from the page**, never in a service-worker event (the 5-minute limit).
3. `fetch` with an `AbortController` (**cancel**) and no `integrity`.
   - Require a 200 status, a `Content-Length` that matches, and **no `Content-Encoding`** on
     `.pmtiles`. Otherwise the byte count is decoded and progress lies (Archibald, 2025).
4. `body.pipeThrough(hashing TransformStream)` into
   `cache.put('/tiles/<id>-<sha256>.pmtiles', new Response(stream))`. **No `tee()`, no `clone()`.**
5. A mismatch errors the stream, so `put` rejects and nothing is committed. If any check fails after
   commit, `cache.delete(key)`.
6. Re-read the first 127 bytes: check the `PMTiles` magic and version 3.
7. **Record the index last.** Delete the previous build's key only after the new one is verified.
8. **Progress** is bytes counted against `Content-Length`, shown with time remaining at the measured
   rate.
   - Derived, at 0.8 Mbps:

     | Area | Time |
     |---|---|
     | Staten Island | 2.2 min |
     | New Jersey | 2.5 min |
     | Bronx | 2.6 min |
     | Manhattan | 3.6 min |
     | Brooklyn | 5.0 min |
     | Queens | 7.2 min |
     | All six (138 MB) | 23 min |

9. **Retries** reset when bytes arrived (ATAK). Retry automatically at most 3 times (Organic Maps).
- **Resume across a dropped connection** (optional, if the field shows it is needed):
  - fixed 1–4 MiB pieces;
  - `Range` requests written to OPFS at an offset;
  - per-piece `digest()`.

**S4-e. "Saved" computed truthfully** (LF1, LF17).
- Replace "deepest inside a box" with one of two things:
  1. **non-overlapping polygons**, as Organic Maps does; or
  2. **ask the saved archives.** A point is saved if any saved archive's directory holds its tile at
     the working zoom.
- Option 2 is truth from the data, costs one directory lookup per archive, and needs no new geometry.
- Read each saved area's **header once per mount**, not the whole archive twice (LF17).

**S4-f. Bundled assets count as saved** (4.2, LF18).
- **This is the only durable copy the shell has** (A2).
- Needs `noCompress 'pmtiles'`, so range reads from APK assets work. Capacitor's asset range
  behaviour is unconfirmed; verify on the device.
- Saving an area that is already bundled must be a no-op, not a second copy (LC13).

**S4-g. Smaller updates** (4.3).
- PMTiles cannot be patched in place.
- Organic Maps ships diffs in its code but not in its public builds.
- OsmAnd claims deltas of about 2–4% of a full map per month.
- **Measure before building:**
  - compare the tile-content hashes of two of our builds of one borough, a month apart;
  - if under about 30% of bytes change, a tile-level patch that rebuilds a new file is worth costing;
  - otherwise whole files at 13–43 MB are the honest answer.

**S4-h. The "ready for tonight" readout** (4.1). What the research says it must contain:
- **Streets:** for each area, *saved · as of 3 Nov 2026 · 21.6 MB*, checked at open by key presence and
  size.
- **The directory region** and **the engine and glyphs**: present or not.
- **Kept:** "kept" or "may be cleared", from `persisted()`. On iOS, "kept only from the Home Screen
  app". In the shell, "bundled" for areas in the APK.
- **What is missing**, named, not only a light: the "Pack" model.
- **Re-checked on every open**, because Chrome's evictor runs every 30 minutes.

### B3. What doctrine forbids, across S4

- **Deleting a map on a timer** (Google Maps). Show its age instead (invariant 7's rule, applied to
  data that ages).
- **Telling anyone what an operator saved.** No inventory upload, no download ping, no unique ID
  (OsmAnd, Organic Maps' diff list).
  - A request for `/tiles/brooklyn-….pmtiles` tells the host an IP and a borough.
  - The doctrine for grid relays ("no grid relay keeps a record of who reads it") should be read
    across to the tile host: **no access log keyed to IP and file**.
  - Fetching a whole city's areas together, or using the bundled copy, reveals less than one borough.
- **A prompt nobody pressed for** (`persist()` on load), and an install nag, even on iOS where
  installing is what keeps the kit. State that once, where the kit is.
- **A "ready" that is not true** (the audit's LC1 handling line). The readout re-checks; it never
  remembers.

---

## Part C. The numbers, collected

| Quantity | Value | Source |
|---|---|---|
| Floor browser | Chrome 138 (last for Android 8/9); WebView likely the same | chromium-dev (re-read); WebView FAQ |
| Chrome per-origin quota | 60% of total disk | Chromium |
| Chrome keeps free | min(2 GB, 10% of disk); must keep min(1 GB, 1%) | Chromium (re-read) |
| Eviction armed | usage ≥ 0.5 × (keep-free − free) or usage > 0.7 × pool | Chromium (re-read) |
| Eviction cadence | 5 min after start, then every 30 min | Chromium |
| Firefox | best-effort min(10%, 10 GiB); persistent 50%, up to 8 TiB | Firefox source, MDN |
| Safari 17 | origin 60% (browser) / 15% (embedding apps); overall 80% / 20% | WebKit blog |
| ITP | 7 days of Safari use with no tap on the site → script storage deleted; home-screen apps exempt | WebKit |
| `persist()` grant (Chrome) | installed, or top 10 important domains | Chromium (re-read) |
| WebView `persist()` | always DENIED | Chromium (re-read) |
| Opaque padding | up to 14,431 KiB, mean about 7 MiB | Chromium |
| SW request timeout | 5 min (timer every 30 s) | Chromium (re-read) |
| Blob in memory (Android) | 1% of RAM, then disk | Chromium (inferred) |
| Cache write chunk | 512 KiB | Chromium |
| Background Fetch | Chrome 74+, not WebView; deprecation proposed for 146 | BCD, blink-dev |
| OPFS on Android | Chrome and WebView 109+ | BCD |
| Storage Buckets | Chrome 122+ | BCD |
| Streaming `digest()` | PR #390 open; WebKit support, Mozilla positive | GitHub |
| hash-wasm SHA-256 module | about 7 kB gzipped | README |
| PMTiles | 127-byte header; first read 16,384 B; no checksum | Spec |
| Organic Maps | reserve 10 MiB; 512 KiB chunks; resume every 10; 3 retries at 20 s; BLAKE3 | Code |
| OsmAnd | 15 tries at 8 s; no margin; Live ≤ 40% of free; deltas 2–4% a month (claim) | Code, docs |
| ATAK | 10 retries, reset on progress | Code |
| Kiwix pieces | 4 MiB SHA-1, 80 for 333 MB | `.meta4` |
| Google Maps | 1-year expiry (was 30 days); auto-update within 15 days on Wi-Fi (claims) | Help centre |
| Our extracts | 13.1–43.4 MB; 138.4 MB together | `tiles.ts` |
| Save time at 0.8 Mbps | 2.2–7.2 min each; 23 min for all six | derived |

## Part D. Unconfirmed, and what to measure on the device

**Unconfirmed:**
- **The WebView on Android 8:** whether it is really capped at 138; whether its evictor runs; whether
  "Clear cache" touches its Cache Storage.
- **Chromium behaviour:**
  - the JavaScript error a disk-full `cache.put` throws on 138;
  - what "must remain available" does at the boundary;
  - whether a cached response's blob is disk-backed.
- **Safari:** whether `persist()` exempts a site from the 7-day rule.
- **Capacitor:** range reads from APK assets.
- **SHA-256 on the floor device:** throughput in WASM and in WebCrypto.
- **Products:** Google Maps' area and size limits; most of Gaia GPS; flight-bag indicators.

**To measure** (device lane; this machine runs no builds or browsers):
1. **Memory.** Peak tab memory during a streamed save against today's save, on the floor device. The
   audit's ~130 MB is LIKELY, not measured.
2. **Eviction.** Fill the phone to 400 MB free, save two areas, leave it a day: are they still there,
   and what did `persisted()` say?
3. **The 138 upgrade path.** Install the build from N releases ago with saved areas, upgrade to
   today's, and enumerate the caches.
4. **Diffs.** Tile-content overlap between two builds of one borough (S4-g).

---

## Sources

All read 2026-12-22. Licence is given where code is read.

**Re-read by the synthesist (Chromium, BSD-style):**
- https://chromium.googlesource.com/chromium/src/+/main/storage/browser/quota/quota_settings.cc
- https://chromium.googlesource.com/chromium/src/+/main/storage/browser/quota/quota_temporary_storage_evictor.cc
- https://chromium.googlesource.com/chromium/src/+/main/android_webview/browser/aw_permission_manager.cc
- https://chromium.googlesource.com/chromium/src/+/main/chrome/browser/storage/persistent_storage_permission_context.cc
- https://chromium.googlesource.com/chromium/src/+/main/content/browser/service_worker/service_worker_version.h
- https://groups.google.com/a/chromium.org/g/chromium-dev/c/vEZz0721rUY

**Chromium (BSD-style):**
- https://chromium.googlesource.com/chromium/src/+/main/storage/browser/quota/quota_features.cc
- https://chromium.googlesource.com/chromium/src/+/refs/tags/138.0.7204.183/storage/browser/quota/quota_features.cc?format=TEXT
- https://chromium.googlesource.com/chromium/src/+/refs/tags/138.0.7204.183/storage/browser/quota/quota_manager_impl.cc
- https://chromium.googlesource.com/chromium/src/+/main/storage/browser/quota/quota_manager_impl.cc
- https://chromium.googlesource.com/chromium/src/+/main/storage/browser/quota/quota_database.cc
- https://chromium.googlesource.com/chromium/src/+/main/chrome/browser/engagement/important_sites_util.cc
- https://chromium.googlesource.com/chromium/src/+/main/android_webview/browser/aw_content_browser_client.cc
- https://chromium.googlesource.com/chromium/src/+/main/android_webview/browser/aw_browser_context.cc
- https://chromium.googlesource.com/chromium/src/+/HEAD/android_webview/docs/faq.md
- https://chromium.googlesource.com/chromium/src/+/main/storage/common/quota/padding_key.cc
- https://chromium.googlesource.com/chromium/src.git/+show/lkgr/content/browser/cache_storage/README.md
- https://chromium.googlesource.com/chromium/src/+/main/content/browser/cache_storage/cache_storage_cache.cc
- https://chromium.googlesource.com/chromium/src/+/main/content/browser/cache_storage/cache_storage_blob_to_disk_cache.cc
- https://chromium.googlesource.com/chromium/src/+/main/third_party/blink/renderer/modules/cache_storage/cache.cc
- https://chromium.googlesource.com/chromium/src/+/main/storage/browser/blob/blob_memory_controller.cc
- https://chromium.googlesource.com/chromium/src/+/main/storage/browser/blob/README.md
- https://chromium.googlesource.com/chromium/src/+/main/content/browser/blob_storage/chrome_blob_storage_context.cc
- https://chromium.googlesource.com/chromium/src/+/main/content/browser/buckets/bucket_manager_host.cc
- https://chromium.googlesource.com/chromium/src/+/main/content/browser/background_fetch/background_fetch_context.cc
- https://chromium.googlesource.com/chromium/src/+/main/content/browser/browsing_data/clear_site_data_utils.cc
- https://chromium.googlesource.com/chromium/src/+/main/build/config/android/config.gni
- https://groups.google.com/a/chromium.org/g/blink-dev/c/CpXXaJh5Rq8 (Background Fetch deprecation)
- https://groups.google.com/a/chromium.org/g/blink-dev/c/wuJBA0CB7Ko (Storage Buckets)
- https://groups.google.com/a/chromium.org/g/chromium-discuss/c/AWMgYFD_gJs

**Firefox (MPL-2.0):**
- https://raw.githubusercontent.com/mozilla-firefox/firefox/main/dom/quota/ActorsParent.cpp

**Specifications:**
- https://storage.spec.whatwg.org/
- https://streams.spec.whatwg.org/
- https://fetch.spec.whatwg.org/#main-fetch
- https://fs.spec.whatwg.org/
- https://w3c.github.io/ServiceWorker/
- https://wicg.github.io/background-fetch/
- https://github.com/WICG/storage-buckets/blob/gh-pages/explainer.md
- https://w3c.github.io/webappsec-subresource-integrity/
- https://w3c.github.io/webappsec-clear-site-data/
- https://www.rfc-editor.org/rfc/rfc9530.html
- https://www.bittorrent.org/beps/bep_0052.html

**MDN and browser-compat data:**
- https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria
- https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/estimate
- https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist
- https://developer.mozilla.org/en-US/docs/Web/API/Cache/put
- https://developer.mozilla.org/en-US/docs/Web/API/ReadableStream/tee
- https://developer.mozilla.org/en-US/docs/Web/API/Response/clone
- https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/digest
- https://developer.mozilla.org/en-US/docs/Web/API/File_System_API/Origin_private_file_system
- https://developer.mozilla.org/en-US/docs/Web/API/FileSystemWritableFileStream
- https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Clear-Site-Data
- Browser-compat data (CC0), all at https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/:
  `StorageManager.json`, `FileSystemFileHandle.json`, `FileSystemSyncAccessHandle.json`,
  `StorageBucketManager.json`, `BackgroundFetchManager.json`

**Google developer docs (claims unless confirmed above):**
- https://web.dev/articles/storage-for-the-web
- https://web.dev/articles/persistent-storage
- https://web.dev/articles/origin-private-file-system
- https://web.dev/articles/service-worker-lifecycle
- https://web.dev/articles/offline-cookbook
- https://web.dev/articles/pwa-with-offline-streaming
- https://web.dev/articles/streams
- https://developer.chrome.com/docs/workbox/understanding-storage-quota
- https://developer.chrome.com/docs/workbox/modules/workbox-precaching
- https://developer.chrome.com/docs/workbox/modules/workbox-range-requests
- https://developer.chrome.com/blog/storage-buckets
- https://developer.chrome.com/blog/background-fetch
- https://developer.chrome.com/blog/fresher-sw

**WebKit:**
- https://webkit.org/blog/14403/updates-to-storage-policy/
- https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/
- https://webkit.org/tracking-prevention/
- https://github.com/WebKit/standards-positions/issues/181
- https://github.com/WebKit/standards-positions/issues/705

**Frameworks and libraries (MIT unless noted):**
- Workbox:
  - https://raw.githubusercontent.com/GoogleChrome/workbox/v7/packages/workbox-precaching/src/utils/deleteOutdatedCaches.ts
  - https://raw.githubusercontent.com/GoogleChrome/workbox/v7/packages/workbox-range-requests/src/createPartialResponse.ts
- SvelteKit:
  - https://svelte.dev/docs/kit/service-workers
  - https://svelte.dev/docs/kit/configuration
  - https://raw.githubusercontent.com/sveltejs/kit/main/packages/kit/src/runtime/client/client.js
  - https://github.com/sveltejs/kit/discussions/12104
- Vite:
  - https://vite.dev/guide/build
  - https://github.com/vitejs/vite/pull/12084
- WebCrypto streaming digest:
  - https://github.com/w3c/webcrypto/issues/73
  - https://github.com/w3c/webcrypto/pull/390
  - https://github.com/mozilla/standards-positions/issues/1442
- Hashing libraries:
  - https://raw.githubusercontent.com/Daninet/hash-wasm/master/README.md
  - https://raw.githubusercontent.com/paulmillr/noble-hashes/main/README.md
- https://jakearchibald.com/2025/fetch-streams-not-for-progress/
- zchunk (BSD-2-Clause): https://raw.githubusercontent.com/zchunk/zchunk/main/zchunk_format.txt
- casync (LGPL-2.1): https://raw.githubusercontent.com/systemd/casync/main/README.md
- PMTiles (BSD-3 code; spec CC0):
  - https://raw.githubusercontent.com/protomaps/PMTiles/main/spec/v3/spec.md
  - https://raw.githubusercontent.com/protomaps/PMTiles/main/js/src/index.ts
  - https://docs.protomaps.com/pmtiles/
- martin (MIT/Apache-2.0): https://maplibre.org/martin/mbtiles-diff/

**Hosts (claims):**
- https://vercel.com/docs/skew-protection
- https://developers.cloudflare.com/workers/versions-and-deployments/version-skew/
- https://developers.cloudflare.com/changelog/post/2026-11-19-workers-pages-version-retention/
- https://www.netlify.com/changelog/skew-protection/

**Products:**
- Google Maps (claims):
  - https://support.google.com/maps/answer/6291838?hl=en&co=GENIE.Platform%3DAndroid
  - https://support.google.com/built-in/answer/11013995?hl=en
  - https://support.google.com/maps/answer/9430563?hl=en
- Organic Maps (Apache-2.0):
  - code at https://raw.githubusercontent.com/organicmaps/organicmaps/master/:
    - `libs/storage/` (`storage.cpp`, `storage_helpers.cpp`, `diff_scheme/*`)
    - `libs/platform/` (`http_request.cpp`, `chunks_download_strategy.cpp`)
    - `libs/mwm_diff/diff.cpp`
    - `libs/coding/blake3.cpp`
    - `private.h`
    - `data/countries.json`
  - https://organicmaps.app/news/2022-06-05/
- OsmAnd (GPL-3.0):
  - code at https://raw.githubusercontent.com/osmandapp/OsmAnd/master/:
    - `OsmAnd/src/net/osmand/plus/download/` (`DownloadFileHelper.java`, `DownloadIndexesThread.java`)
    - `liveupdates/`
  - https://github.com/osmandapp/OsmAnd/issues/13404
  - https://docs.osmand.net/docs/user/personal/maps-resources
  - https://osmand.net/blog/osm-live
- Gaia GPS (claims):
  - https://blog.gaiagps.com/how-to-download-an-entire-state-map/
  - https://blog.gaiagps.com/ios5-breaks-data-storage-and-crushes-my-soul/
  - https://apps.apple.com/us/app/gaia-gps-mobile-trail-maps/id1201979492
- ATAK-CIV (GPL-3.0):
  - code at https://raw.githubusercontent.com/deptofdefense/AndroidTacticalAssaultKit-CIV/main/:
    `atak/ATAK/app/src/main/java/com/atakmap/android/missionpackage/`
    (`file/MissionPackageManifest.java`, `http/MissionPackageDownloader.java`,
    `http/datamodel/FileTransfer.java`)
- Kiwix (GPL-3.0):
  - code at https://raw.githubusercontent.com/kiwix/kiwix-android/main/:
    - `core/.../downloader/`
    - `app/.../zimManager/libraryView/AvailableSpaceCalculator.kt`
  - https://lb.download.kiwix.org/zim/wikipedia/wikipedia_en_100_2026-08.zim.meta4
  - https://raw.githubusercontent.com/openzim/libzim/main/src/fileimpl.cpp
- Flight bags (claims):
  - https://foreflight.com/products/foreflight-mobile/
  - https://en.wikipedia.org/wiki/Aeronautical_Information_Publication
