# Delivery

How NavCom reaches the people who use it. The documents around this one describe what the
system *is*; this one describes how it arrives on a device, and what that constrains.

---

## The root console's search index, and where it stops

**Measured 2026-09-03, at 1,405 records.** The console inlines a search index into
`index.html`, so unlike the field terminal it grows with the directory: 72.8 kB in the
morning, 87.2 kB after the first seed, **94.0 kB of a 120 kB budget** by the evening.

Trimming was tried three ways before concluding anything:

| | Index | Ceiling |
|---|---|---|
| As shipped — id, name, type, region, regionName | 27.9 kB gz | ~2,700 records |
| Drop the repeated region name | 27.2 kB | ~2,800 |
| Strip the region prefix from each id | 26.3 kB | ~2,880 |
| One-character source flag as well | 26.1 kB | ~2,900 |
| **No id at all** | **16.4 kB** | **~4,600** |

**Every field-level optimisation buys about 7%.** Gzip already collapses the repetition — 43 kB
of duplicated region names compress to almost nothing — and what remains is the eight-character
hash in each id, which is irreducible entropy. The obvious optimisation is worthless, and the
only one that helps costs the console its direct link to a record page.

Even that reaches **~4,600 records**. Full US coverage is 10,000 or more, which is 117 kB of
index by itself: the entire page budget before a single byte of HTML or script.

**So an all-records instant index cannot hold a national directory, and no amount of tuning
changes that.** What changes it is what the console searches:

- **Regions rather than records.** 380 metro areas is roughly 8 kB and scales indefinitely. The
  record-level search already exists one click deeper — the region page's narrowing input, which
  asks nobody and works offline
- **Or a sharded index fetched on demand.** Keeps record search on the front page, at the cost
  of a network round trip for the first query, which the public site can afford in a way the
  field terminal cannot

The first is simpler and matches how somebody arrives: they know what city they are in. The
second keeps the front page's most compelling behaviour.

**Both were taken, and the directory went national.** The console embeds `[slug, name]` pairs
for every region — search works on the first keystroke with nothing fetched — and fetches one
region's records on demand from `/console-index/<region>.json` once the visitor searches or picks
a region. A location fix alone fetches nothing — it places the visitor, and its region loads when
they search [`grid.md`](design/grid.md) §1. So the front page kept record search *and* stopped carrying
the corpus.

The directory now holds **9,635 records across 1,912 regions** and the console page measures
94.5 kB of its 120 kB budget. The 4,600 ceiling was real and is gone; this section is kept
because the analysis that produced both options is what made choosing between them cheap.

## navcom.app — three surfaces

| Surface | For | Notes |
|---|---|---|
| **The Field Terminal** | Operators | Runs at the URL. Installing is optional, not an upgrade |
| **The public directory** | Anyone | No app, no account. Outreach, medics, mutual aid |
| **Docs and status page** | The Skeptic, the Journalist | The auditable surface the design promised |

The site is not a download page for the app. **The app runs there.**

## Progressive commitment, not capability tiers

An operator can try NavCom instantly by opening the URL, operate from the browser
permanently, or install it. The web surface is **complete** — nothing is withheld to
create pressure.

This serves specific people rather than being a fallback. The Skeptic won't commit
anything to his phone before inspecting it. The Ghost refuses installs on principle. The
Convert has 400MB free and one more installed app is a real cost. All three are full
operators [C1, principle 6].

**Installing and not installing run the same application.** An installed PWA and the same
site in a browser tab share one origin storage — installing adds a launcher and removes
browser chrome. It does not move keys, add features, or change what the app can see.

### What native actually adds — three things, none of them blocking

Deferred deliberately, and the list is shorter and more accurate than it used to be. This
page previously said `Distress` from a locked screen was *"categorically"* impossible on
iOS. **That has not been true since iOS 18**, which lets a third-party app put a Control on
the Lock Screen that fires an action without opening the app. Correcting it here because a
stale impossibility is how a real option gets ruled out for years without anyone rechecking.

- **`Distress` from a locked screen.** [`spec/signals.spec.md`](spec/signals.spec.md) makes
  it a MUST. Achievable natively on both platforms; not achievable in a web app on either
- **A phone holding the watch overnight.** Android only, via a foreground service. iOS will
  not run an app indefinitely in the background whatever you do — so the always-on watch
  stays the box's job, and that is the box's honest remaining pitch
- **Silent SMS fallback when Dark.** Android only. iOS never lets an app send a message
  without the person tapping send

Nothing else justifies a native build. In particular, *"it feels more like a real app"*
does not.

### The Android shell, begun 2026-11-01

At the owner's direction, for their own tablet first: **`apps/android`**, the site's own static
build bundled by Capacitor (8.5.3, pinned) and served from the device, so it opens with no network.
Sideloaded over USB — `npm run apk`, then `npm run install-apk` in that folder, with JDK 21 on the path
(Capacitor 8 refuses 17) — with no store listing, and nothing on the web app pitches it. It is the shell the three gains above are built into,
and the offline form the Old Net → New Net brief asks of NavCom. Kept outside the npm workspaces, so a
deploy never installs or builds it.

**The first gain is wired, 2026-11-04: `Distress` from a locked screen.** A Quick Settings tile
(`DistressTile.java`), which Android shows on the lock screen, and the icon's long-press shortcut open
the app on the Distress screen, over the lock. They open it; the hold sends, as everywhere (invariant 3).
Over the lock the app is that screen and nothing else: any other page puts it back behind the lock, and
unlocking ends the exemption, so a locked phone shows nobody the rest. The other two are not built.

**Where you are, to the watch, with the screen off (2026-12), built and not yet run on a device.** A
browser freezes at its last fix once the screen is off, so a member sharing roughly is a blip that stops
moving the moment their phone is in a pocket. In the app, a tap on Status, after the words saying what it
does, starts a foreground service of type location (`app.navcom.sharing`). Android shows its
notification, *Sharing with your watch*, the whole time, with **Check in** and **Stop** on it. Once an
interval, the lead before the next check-in falls due, it takes one fix and hands it to the page. The page
rounds it as the person chose at sign-on, seals it to the watch's holders and sends it as a `position`:
the same signal the page's own fix beat sends, never a check-in. A phone sending a fix proves the phone,
not the person, and a missed check-in still raises nothing by itself (invariant 3). No key and no sealing
lives in Java, and no place is written to disk. A restart never starts it again; swiped away, it ends; both
leave a note saying so. It is an optional extra: the browser and an hourly tap stay complete without it.

**A join link opens the app** when it is installed: `https://navcom.app/terminal/join/` only, with its
fragment and nothing else. Android opens it without asking once navcom.app serves the app's
`assetlinks.json`, which is a deploy, so until then a member turns it on once under the app's *Open by
default*.

**A team's map pack is kept in the app's own storage** (`app.navcom.pack`), a sealed chunk a file in its
no-backup folder: Android never evicts it, a backup never copies it, and a panic wipe deletes it. The page
registers it as the area's `PackStore`; the chunks stay sealed, and no key reaches the app's Java.

**Nothing goes into a backup** (`allowBackup="false"` and data extraction rules): the page's storage holds
the keys, and Auto Backup would have copied it to a cloud account. A panic wipe and a burn reach the
app's own side too (`app.navcom.device`). `npm run apk:release` builds without the saved street tiles of
one city, for people who do not patrol there, and refuses to build unsigned; its key lives outside every
repository. `npm test` in `apps/android` checks the manifest as it ships.

Two things differ from the site, and both are said here so nobody mistakes them for bugs:

- **Its own storage.** An installed app is not the browser, so it does not share the browser's
  origin storage the way an installed PWA does. A persona is carried into it as into another
  device: Backup, shown as a code on one and scanned on the other, or copied across as text
- **Its prerendered pages.** Capacitor's on-device server answers a path with no extension with the
  root page, as a single-page app wants; `PrerenderedPages.java` serves each page's own
  `index.html` instead, for the page and its service worker alike

**What the web app already does on both platforms**, and which was underrated here: it
installs to the home screen, runs full screen, works entirely offline, and — since iOS
16.4 — **receives push notifications**. Push is a real paging channel for an on-call
operator, on an iPhone, with no app store involved.

The honest cost of staying web-only on iOS is not capability so much as **discovery**:
Android browsers offer an install prompt, and iOS has none. Somebody has to already know
about Share → Add to Home Screen. That is the strongest argument for eventual store
presence, and it is a distribution argument rather than a technical one.

### The install prompt is the hazard

A try-then-install path is precisely where banners, nudges, and withheld features re-enter
a product whose strongest rules forbid all three [C5, principle 13].

**The only permitted pitch is the true one, stated once, where it is relevant:** installing
adds lock-screen `Distress` and SMS fallback. No banner, no interstitial, no repeat, and
nothing degraded on the web to manufacture a reason.

Priced honestly at that moment, two things genuinely are better installed: the home-screen
entry can carry a discreet name and icon, and browsers may evict a non-installed site's
cached storage under pressure. On a phone with 400MB free, that second one is the
difference between the directory being there at 2am and not.

## What a box is actually for

Three jobs used to justify one. Two of them have moved:

| Job | Needs a box? |
|---|---|
| Hold the list of who is out | **No.** Peers derive their own view from presence events; the watch keeps a board only for the operators signed on to *it*, for overdue detection |
| Wake somebody up on a `Distress` | **No.** A `20911` is visible on the relays without being readable, so a **keyless pager** can do it — several, run by anyone, learning nothing |
| **Answer questions, and tell the operator what is happening** | **Yes.** Both need the key, and one needs a person |

So the box is not infrastructure somebody has to run before anyone can be watched. **It is
the support-class operator's station** — what "the guy in the chair" physically is. The
Oracle in [the roster](research/ecosystem-roster.md) has wanted exactly this from the start:
board time that counts as service, from someone who cannot be in the field.

**Standing one up is the Stationkeeper's role** ([roster entry](research/ecosystem-roster.md)),
and it is smaller than the table above implies: only the third row needs the key on hardware
that Stationkeeper personally controls. A relay and a directory host can be somebody else's —
see [`build-order.md`](build-order.md), Milestone 9, for the split.

Off-grid is where hardware earns its place again: a LoRa mesh needs a bridge, a web app
cannot talk to a radio, and a station that already exists is the natural place to put one.
Deferred until there is hardware to put it in.

## Holding watch is a mode of the app, not a second application

**Reversed on 2026-08-19.** This page previously said the Console must be served from the
box and never from `navcom.app`. The reasoning was: signals are encrypted to a key that
lives on the box and never leaves it, so a Console served from a public origin could never
decrypt anything.

That reasoning was sound and its premise was not. **It assumed there is a box.** A squad of
four RLSH has no box, no spare machine and nobody who wants to run one — and requiring one
meant those squads could not have a watch at all. Remove the box and the rule dissolves with
it: the field app already generates a private key in the browser and never transmits it, and
a watch view does exactly the same thing.

So there is **one application**, and holding watch is something you take up in it. The
person at home on the sofa with a phone is the watch that night; somebody else is the watch
tomorrow. See [`spec/bootstrap.spec.md`](spec/bootstrap.spec.md) for where the key lives in
each arrangement.

**The box does not go away — it becomes optional.** Run one and the watch is up all night.
Don't, and the watch is up while somebody is awake and holding it. Same app, same protocol,
same wire format.

### What this costs, said plainly

- **Everyone in a squad can read every signal**, on watch or off, because the payload must
  be readable by whoever picks up the watch next. Acceptable inside a squad that already
  knows who is out. Not acceptable for a wider network, and the box arrangement remains the
  answer there
- **Dark becomes the common case.** A phone-held watch is asleep most of the night. That
  puts the weight on the offline directory and on what a lone operator can do without a
  watch, which is where it belongs anyway
- **The field view must not drift into a dispatch console.** Two applications enforced that
  by accident of architecture; one application enforces it by discipline. There is still no
  verb that assigns anyone to anything

### What does not change

Nothing is served from `navcom.app` that was not already: it delivers code, never keys. An
operator's key and a phone-held Watchtower key are both made in the browser and stay there,
so there is still nothing at the hosting provider to subpoena.

## One shared core

Signal, crypto and board logic live in **one library**, with thin shells over it — web,
Android, iOS. A payload change is then one edit rather than three.

Decide and build this before the first client, not after the second. Retrofitting it means
rewriting every client that already exists.

## Static hosting has a clock problem, and it is handled explicitly

A static site computes staleness **once, at build time, and freezes it into HTML.** Left
alone, a page built today will still say a fact was checked recently long after it wasn't —
and it will keep showing a value whose window has closed. That is the confident wrong
answer [principle 9] arriving by a side door, and it is worse than usual because the page
is wrong *about its own freshness*.

Three things together make it honest:

- **Absolute dates are the primary rendering.** *"checked 14 Aug 2026"* is true whenever it
  is read. *"3 days ago"* is only true while the build is fresh, so it appears as a
  secondary hint and never alone
- **A staleness margin.** Confidence is computed against `now + STALENESS_MARGIN_DAYS`, so
  a field reads **call first** a day early rather than a day late. Erring toward call-first
  is the safe direction, and it makes a stale build fail safe instead of fail confident
- ~~**A daily rebuild**, in `.github/workflows/web.yml`~~ — **that workflow was deleted on
  2026-08-24** with CI (build order 9.9). There is no scheduled rebuild. Deploys happen on
  push, and nothing else

**The scheduled rebuild was load-bearing, and removing CI removed it.** That consequence was
not noticed at the time: `.github/workflows/README.md` records what the decision cost and
lists *"nothing now notices a dependency going bad"* — it does not mention that
`STALENESS_MARGIN_DAYS = 1` is sized for exactly the cadence that went with it.

**What this actually costs.** Confidence for the zero-JS public site is computed once, at
build time, and frozen into HTML. The margin makes a field read *call first* a day early, on
the assumption the page is never more than a day old. With deploys only on push, a page can
be a week old or a month, and a field that crossed its window six days ago will still be
showing its value to somebody reading `/directory/`. **The Field Terminal escapes this and
does** — it recomputes every verdict against the operator's real clock on hydration — so the
exposure is exactly the surface with no JavaScript, which is the one a stranger reaches from
a search engine.

Two honest ways out, and it is a decision rather than a fix: **restore a cadence** by some
means that is not a dead GitHub workflow, or **widen the margin to the cadence that actually
happens** and accept reading call-first earlier. What is not honest is the current state,
where the number assumes a schedule nobody is running.

Meanwhile the page does say how old it is — *"Printed from a page published …, if that is long
ago treat everything here as out of date"* — which is a real mitigation and is not the same
thing as computing the verdict correctly.

**The Field Terminal escapes this problem, and does.** It is a running application, so it
recomputes every verdict against the operator's real clock on hydration — a cached directory
page opened three weeks later does not still claim three-week-old confidence. It also shows
how old the cached copy itself is, which is the age no record carries and no rebuild fixes.

## Deploying from a workspace

`vercel.json` at the repo root carries the build settings, so they are diffable rather than
living only in a dashboard. **Vercel's Root Directory must be the repository root, not
`web/`** — the site imports `@navcom/core`, which npm resolves through the workspace, and an
install scoped to `web/` cannot see it.

The build command is `npm run verify --workspace navcom-web`, so a deploy that breaks a
display rule or the bundle budget fails instead of shipping.

### What a deployment weighs

**The page budget is not the only size that matters.** Vercel keeps the build output of every
deployment it retains, and that storage is the account's hard limit — 10 GB on Hobby, past
which unprotected deployments are deleted immediately rather than after their retention
period. What fills it is output size × deployments retained × how long each is kept, so a
build that is merely large becomes a deploy that will not go out on the night it matters.

Measured 2026-09-19, before and after:

| | Raw | Compressed | Files |
|---|---|---|---|
| Before | 288 MB | 61 MB | 29,067 |
| After | 158 MB | 43 MB | 17,514 |

Four things were being shipped twice or not at all:

- **`__data.json` on the public site.** SvelteKit writes one beside every prerendered page with
  a server `load`, so its client router can fetch the next page's data. The public site sets
  `csr = false` and has no router: 11,546 files, 15 MB, that nothing could request. Deleted
  after the build by `scripts/prune-data.mjs`
- **Hydration markers and template indentation in the directory**, inert on pages that never
  hydrate — `scripts/slim-html.mjs`, about 8%
- **The machine-readable export.** `JSON.stringify(…, null, 2)` was 12 MB of indentation in a
  28 MB file. A consumer that wants it readable pipes it through a formatter
- **The terminal's region pages.** The records reached them twice: once as markup, once as the
  data that markup was made from. St. Louis shipped 390 kB of HTML around 33 kB of data. The
  list is built in the browser now and that surface went from 98 MB to 22 MB — see the `byType`
  gate, which is deliberately the list and not the page, because the claims a fresh visitor is
  promised have to stay in the artifact `capabilities.test` reads

**The multiplier is how often it deploys, not what a page weighs.** At roughly 170 deployments
a month against a 30-day retention, 61 MB a deployment is 10.4 GB and 43 MB is 7.5 GB — the
first is over the cap and the second is not comfortably under it. Vercel stores one copy of a
file that has not changed, so a data-only change costs less than the totals above; a change to
the app's code rewrites every page's asset URLs and costs the lot. Retention and deploy
frequency are the levers that move this. Page weight only slows the climb.

## Budgets

Budgets get numbers, and the numbers get a derivation. The old one — *"initial JS under
100KB gzipped"*, justified by a prepaid Android 8 — was never measured, disagreed with the
140KB the build actually enforced, and was measuring the wrong axis. Both are replaced.

**Measured 2026-08-20** — [`research/device-floor.md`](research/device-floor.md) has the
method and the market data:

| | |
|---|---|
| **Design point** | 0.8 Mbps, 6× CPU penalty — a congested LTE cell on a cheap phone |
| **Target** | interactive within **4 s**, cold, first load |
| **Measured cost** | ~1540 ms fixed, plus ~1050 ms per 100 kB |
| **Hard limit** | **220 kB** of JavaScript, worst terminal page, gzipped |
| **Ratchet** | **160 kB** — prints `WARN`, does not fail |

Three things that decided the shape:

- **Bandwidth dominates, not the device.** Doubling the CPU penalty costs 250 ms; halving
  bandwidth costs seconds. The device floor is still real — it is about **storage**, and it
  is why this is a PWA with nothing to install — but it never governed bundle size
- **The cost is paid once.** A repeat visit is ~300 ms on any network and identical offline.
  This number governs a first install, not a night on patrol
- **A budget at 99% forces a crisis rather than a decision**, which is how the last raise
  happened silently. The ratchet fires with room left to think

### A fourth budget, on files no page ever loads

Every budget above measures what one reader downloads on one page. None of them was watching a
file nothing links — and on **2026-10-04** the artifact that threatened the account this site is
served from was `/directory.json`, a 25 MB export in production that no page has ever referenced.
It appeared, it grew with the directory, and the only thing positioned to notice was a bill.

| | |
|---|---|
| **Ceiling** | **1 MB** raw, any single file in `build/` |
| **Named exceptions** | `directory.json` 20 MB · `_ipfs/navcom-directory.car` 8 MB · `sitemap.xml` 2 MB |
| **Measured** | 15.7 MB · 5.2 MB · 1.06 MB |
| **Enforced by** | `scripts/budget.mjs`, which fails the build |

**Raw rather than gzipped, deliberately.** A client that omits `Accept-Encoding` pays the
uncompressed size and a hand-rolled consumer routinely does: the export is 15.7 MB raw against
1.3 MB gzipped, and only the raw number makes that twelvefold difference visible.

An artifact over the ceiling is not forbidden — it has to be **named with a reason and a number**,
so outgrowing one is a decision somebody makes rather than something that happens. The exceptions
sit close enough to today's sizes that the directory growing by a fifth forces the conversation
again.

The root console (`navcom.app/`) carries a third, deliberately much smaller budget: **60 kB**
JS / **120 kB** page total, gzipped, measured at 49.7/66.8 kB the day it shipped. It is a
sibling of the terminal, not nested under it, so it never inherits the identity/storage/relay
stack that gives every terminal screen its floor — and its budget is sized for what it
actually is: a real search over the directory plus the network's own derived state, not the
full application.

The public site's budget is unchanged and is not a size: **zero JavaScript**, failing on the
first byte.
- **The public directory prerenders and works with JavaScript disabled.** Not purity: it is
  the fastest option on a slow phone, the most auditable one for the Skeptic, and the most
  reliable on one bar of signal for the Outpost
- No third-party scripts, no analytics, no fonts from a CDN. Every network call must be
  explainable to someone pointing a proxy at it [H8]

## What the site must never become

A public web presence grows these by default. None of them ship:

- **A directory of Watchtowers.** [`spec/bootstrap.spec.md`](spec/bootstrap.spec.md) is
  explicit — *"a list of Watchtowers is a list of where operators are."* Any "find your
  local watch" feature is forbidden
- **A credential delivery service.** Endorsements are passed operator to operator; the
  system never holds or delivers them [`product/identity.md`](product/identity.md)
- Accounts, signup, waitlists, contact capture
- Analytics, engagement telemetry, or behavioural tracking [H8]

## Known gap: flagging on the public site

Display rule 4 in [`product/directory-schema.md`](product/directory-schema.md) says anyone
can flag a wrong entry in one tap. A static site with no backend has nowhere to put that
write, and every workaround is worse than the gap — `mailto:` leaks an address, a form
service adds a third-party dependency, a code-host issue needs an account.

**Resolution: the public directory is read-only, and flagging lives in the app**, where
corrections already queue offline [C17]. The site says so plainly rather than implying the
rule is met.
