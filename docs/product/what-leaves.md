# What Leaves Your Phone

Everything this app sends, what an observer sees of it, and what never leaves at all.

Written because it was true and unreadable. The facts were correct and spread across
[`signals.spec.md`](../spec/signals.spec.md), [`watch-state.spec.md`](../spec/watch-state.spec.md),
[`visibility.md`](visibility.md), `refusals.ts` and half a dozen docblocks — so an operator
deciding whether to trust this had to read a specification, and nobody does that at 11pm.
Nothing here is new behaviour. It is the same behaviour, in one place, in order.

**Adjacent RLSH research proposes a tool that audits what is findable about your persona on
the open internet. That is [declined](../declined.md)** — its own queries create the trail it
looks for. This is the half NavCom can honestly do: an exact account of what *this app*
emits.

---

## The three keys, which is the whole design

Almost everything below follows from this. Your phone holds more than one key, and they are
kept apart on purpose.

| Key | Signs | Why separate |
|---|---|---|
| **Operational** | Signals, `Distress`, the *inner* peer-presence message, your post-quantum key bundle, endorsement withdrawals | Your identity as an operator. Anything signed with it is linkable to everything else it signs |
| **Contact** | Your card, public presence, corrections, places you add, missions you take part in | So that **publishing costs no operational exposure**. Somebody watching the directory learns nothing about when you are out |
| **Throwaway** | The *outer* wrapper of peer presence, invites, and a mission claim or report sealed to its poster — one per message, never stored | So the outside of each names who it is for and never who sent it. It does not stop them being grouped: the relay carrying them sees which connection sent each one, and the wraps of one heartbeat all carry the same timestamp |

The separation is the point. A correction you file at a door and a `Distress` you raise an
hour later are signed by different keys, and nothing in either event ties them together.

**What the separation does not hide** (corrected 2026-10-07): a relay that carries both kinds
of traffic from one phone sees them arrive over the same connection, from the same address.
The events cannot be tied together; the phone sending them can. No setting keeps them apart.
With a watch, its relays carry every `Distress` and, beside it, everything this phone publishes
except what you seal to a mission's poster, which goes only to the inbox NavCom's release pins for
that poster. Without one, the relays that carry your card and corrections also carry the requests
that name your operational key.

## What goes out, exactly

`sealed` means NIP-44 to the recipients and unreadable by a relay. Tags are **always in the
clear** — that is how a relay routes anything at all.

| | Kind | In the clear | Sealed | Signed by |
|---|---|---|---|---|
| Signal (`Query`, `Assist`, routine, sign-on, stand-down) | `20910` | Watchtower pubkey, signal *type* | Everything else — your area, position, question | Operational |
| `Distress` | `20911` | Watchtower pubkey | Everything else. **No type tag**, so a subscriber filtering types cannot miss one | Operational |
| Peer presence | `20913` | **The recipient's pubkey** | Callsign, area, position, until | Throwaway |
| Invite | `1910` | The recipient's pubkey | Everything else | Throwaway |
| Your card | `10911` | Region, **where you say you are** (Earth unless you choose a nation, state, city, Zone or Sector), **what you do**, **where else to find you** | *Nothing* — a card is public by definition | Contact |
| Public presence | `20914` | Region | Nothing; the content is deliberately **empty** | Contact |
| An observation | `1911` | **All of it** — what you saw, when, how you know, your callsign or `anonymous`, and a ±20 km area | Nothing — an observation is evidence, and evidence nobody can read is not evidence | Contact |
| Its refinement | `1911` | The same, with **exact coordinates**, published 48 hours later | Nothing | Contact |
| Correction | `30911` | The record id | Nothing — a correction is meant to be read | Contact |
| A place you add | `30915` | Place id, region | Nothing | Contact |
| Taking part in a mission, for everyone | `1985` | The mission's address, `claimed` or `released`, and when the claim ends — at most a day away. **Its time is the second you took part**, and *Still on it* sends a fresh claim beside a withdrawal of the old one, so a renewal shows as a renewal | Nothing — it says that this card took this mission, and when | Contact |
| Taking part, for the poster only | `1059` | **The poster's pubkey**, and a time after which a relay may drop it: three days after the wrap's own time, which is itself moved up to two days back at random — so never before the claim inside has ended, and saying nothing of when it was sent that the blurred time does not. A sealed report carries no such time, so its presence says *claim or release* rather than *report* | Everything else: which mission, the claim's exact end, that it is a claim rather than a release, and that it is yours | Throwaway outside, Contact inside |
| A report of your work, for everyone | `1912` | The mission's address and which of its objectives you did | Nothing — your callsign, the day (never a time) and counts of what you handed out are in the content, for anybody to read. No free text anywhere | Contact |
| A report, for the poster only | `1059` | **The poster's pubkey** | Everything else | Throwaway outside, Contact inside |
| Saying you were there, or challenging a report | `1985` | The report's id, the mission's address, and `witnessed` or `challenged` | Nothing — and there is no text to it. It is signed by the key your claims and reports use, and a reader puts a name to it only from a card you published, or from an open report that key filed on the same mission. With neither, it reads as eight characters of the key, and the screen says so before you sign | Contact |
| Withdrawing an open claim or report | `5` | The claim's or report's id, **under the key that signed it** — so the request is public too: it confirms the original was yours, and dates when you changed your mind. Copies already taken stay, and so does any settlement, witness or challenge naming it | Nothing | Contact |
| Post-quantum key bundle | `10912` | Your public KEM key. **No tags at all** | Nothing to seal — it is a public key | **Operational** |
| Endorsement withdrawal | `30914` | The credential id | Nothing | **Operational** |
| Watch state | `10910` | All of it | Nothing | Watch key, if you hold the watch |
| Response | `20912` | Recipient, the signal answered | The answer | Watch key, if you hold the watch |

**Two of those rows are worth reading twice.** A key bundle and an endorsement withdrawal
are the only routine things signed by your **operational** key that are also public and
unencrypted. Neither says anything about a night — a bundle is a public key and nothing else,
a withdrawal names only a credential id — but both put that key on a relay under its own
name, where a card or a correction never does. A bundle is published only once somebody
exists to talk to, which is the difference between advertising and answering. It carries the
moment it was made, and Status makes one as it opens, which is where a sign-on lands: so while
a sign-on is held near where it was made, none goes, and it follows the sign-on once the hold
ends (2026-12-22, S3's departure rule).

**Credentials are not on this list, and that is not an omission.** A credential
(`30912`) and its claim (`30913`) are **never published**. They are handed over however the
two of you already talk. Nothing indexes them, so no graph of who vouched for whom exists to
breach.

## What a relay operator can actually learn

Stated as capability rather than intent, because you do not get to choose who runs the relay.

**Which relays a watch's traffic reaches** (2026-11-04): a watch started on a phone names four in its
code, relay.damus.io, nos.lol, offchain.pub and relay.snort.social, and every phone that scans it sends
there. Each can learn what follows about that watch's traffic, and no more; the last keeps nothing past
a restart [relay-lists.md]. Everything else an operator sends goes to the first three.

**They can see:**

- That an operator pubkey sent a signal to a particular Watchtower, and its type — but not
  the area, the position, or the question
- That a `Distress` occurred, addressed to a Watchtower — but nothing inside it
- **Who receives peer presence, and how often.** The recipient is in the clear. Somebody
  reading one relay learns that a given pubkey is being kept updated by *somebody*, on a
  rhythm — and every wrap in one heartbeat carries the same timestamp, so they can group the
  recipients of one beat together
- **Which peers you have, and who holds your watch with you** (corrected 2026-10-07). Over the
  one connection your phone keeps to each relay, it asks for its own presence inbox, publishes
  your key bundle, asks for your peers' bundles by name and sends a wrap to each peer. The
  throwaway key hides you from other readers of the relay, not from the relay carrying the
  connection. The request that names your watch and its holders goes only to the watch's own
  relays — so they can see who holds it with you, and no other relay is asked
- Everything about your card, public presence, corrections and places — all public by
  design, and none of it signed by your operational key
- **Everything in an observation, and the pair of them together.** An observation publishes at
  ±20 km immediately and its exact position 48 hours later, which defeats *"that operator is
  standing there now"* and does not defeat pattern reconstruction from many observations over
  time — the second threat is answered by dropping them after 90 days, not by the delay. And
  `anonymous` omits a callsign without severing a history: every observation filed under it
  shares one contact pubkey. **Anonymous means no name. It does not mean no history.**
- **Any social handle on your card, beside your callsign.** This is the one thing here that
  bridges a persona to a named account somewhere else, and it is worth its own line: a relay
  operator, or anyone who can read the same relay, can build a callsign-to-account map for a
  metro from cards alone. It is opt-in, off by default, and per platform — and once
  published it cannot be recalled, because relays keep what they were given. `declined.md`
  records unmasking as a documented, strongly-evidenced harm here; this is the one feature
  that makes it easier, and it exists only because an operator asked for it about themselves
- **Which pubkeys endorsed you**, if they watch your subscription filters. Named here rather
  than buried: it is the one place standing is not private, and it is priced in `standing.ts`
- **Every mission you take part in openly, as a history.** An open claim, a report, a witness, a
  challenge and a withdrawal are each a dated statement under your card's key naming a mission —
  and so a place — and a report names a day as well. From public relays alone that reads as: this
  key took the heat-relief mission in California on Tuesday at 13:00:00, let it go at 13:01:10,
  took it again, worked Tuesday and Wednesday, filed a report and withdrew it eight minutes later.
  Each renewal (*Still on it*) is a fresh claim beside a withdrawal of the old one, so even the
  renewals show. Choosing *only the poster* hides which mission, and that it is yours, one claim
  or report at a time; it does not hide that you wrote to that poster
- **Which missions you reported on in the open, when you open Your missions.** To show where your
  reports stand, the phone asks the relays operators use, and The Record and its mirror, for the
  labels on each mission it reported on whose reports have not yet settled for good — one request
  per mission, so a busy one cannot hide the rest. It asks by mission and never by report, but a
  few missions asked about in a row over one connection are close to a list of where you worked
  this week
- **That you are waiting on the poster's word about a mission you reported on sealed** — The
  Record and its mirror only. For a report sealed to its poster, Your missions asks only them, and
  only for the poster's own settlements on its mission: nobody else knows a sealed report's id, so
  nobody else can have said anything about it. The relays operators use, and the inbox the seal
  went to, are never asked about its mission — unless you also reported on it in the open. If the
  poster also takes sealed messages on The Record, it can pair the request with the wrap

**They cannot see:**

- Anything sealed, which is every operational payload — unless they also hold the key it is sealed
  to. Mecha Jono's old key was exposed on 2026-09-28, so whoever holds its secret, relay or not, can
  open every claim and report sealed to it, and show which card sent each. Since 2026-10-18 nothing
  is sealed to a key whose secret leaked: the sealed choice is off on those missions, and says why.
  What was sent before is said on its row in Your missions, and on Status
- Who holds a Watchtower with you, unless they are one of its relays
- Which mission a claim or report sealed to its poster is for, or that it is yours — except The
  Record and its mirror, as the line above says, for a sealed report you are waiting to see settled

## What it asks anyone else, only when you choose

Everything above goes to relays. On the landing page two things ask somebody else, each only once you
choose it, and nothing else there does; on the terminal's live map, one more (2026-11-03), the last row
below, and the only one that learns where you are looking. On the landing page: the page's own `Content-Security-Policy` lets it connect to
navcom.app, to relays, and to these four hosts and no others (`vercel.json`; `web/src/lib/outside.ts` is
the one list of them, and a test holds the page, the policy and this table to each other). The policy
arrives with the landing page itself, so it holds whenever that page is opened as a page: every link to
it reloads, from the terminal, its error page and the public site's header, so it is never shown under
another page's headers, which would carry no such policy (`web/src/lib/outside.test.ts` holds that
against the built pages).

| | Asks | When | What each learns |
|---|---|---|---|
| **Hazards**, on the map's layers screen | `earthquake.usgs.gov`, `eonet.gsfc.nasa.gov`, `www.gdacs.org` | When you tick it, and then each again every 10 minutes while the map is on screen; never while the page is hidden. An answer too large to read is not asked again on that page. The choice is never stored, so a reload asks nobody | This phone's internet address, which can place it roughly, often to a city; its browser; the time; and that it asked from navcom.app. Each is asked for its **whole-world list**, so **not where you are looking** on the map: nothing of the map, a tap or this phone's position is in any request. About 196 kB a round in a quiet month for fires, and up to about 700 kB in a busy one, said on the screen before you tick it |
| **Weather warnings**, on a mission filed under a US state | `api.weather.gov` | When you tap *Check NWS warnings*, and never otherwise | The same, and **which state**: the one the mission is filed under, said on the screen before you tap. Not the mission, and nothing finer than the state |
| **Your team's area and its map**, after joining a team that has one (2026-12-15) | The two addresses the join hands over: the area's own and its map pack's, on a host the team keeps. Neither names the area, the team or a place | Once each, in the background after the join, and again only to finish a cut download | This phone's internet address, the time, and that it fetched an opaque blob of some size. Both are ciphertext opened only on this phone; no key, name, place or box is in any request, and no tile server is asked anything once the map is saved. Inside the area OpenFreeMap is not offered at all [`mission-area.spec.md`] |
| **MeteoAlarm's own page**, from the team's area, while the team's channel has not handed over a copy of its warnings | MeteoAlarm, as a page opened in its own tab | When you tap it, and never otherwise | The same, and **which country** you asked about. A link, not a request this page makes: it opens with no referrer |
| **Streets from OpenFreeMap**, on the live map where NavCom's own streets stop (2026-11-03) | `tiles.openfreemap.org` | When you press it, outside New York City and the New Jersey side, for that visit to the map; never stored, so a reload asks nobody | The same, and **where you are looking**: every tile names a few streets at the zoom you are at, and it learns each one as you pan. Said on the screen before you press it. Nothing of who is on the map goes with it: the blips are drawn on this phone. A view of a few streets is a few hundred kilobytes |

Neither carries a cookie or a referrer, and NavCom's service worker caches neither. What comes back is
read on this phone and drawn from memory; nothing of it is stored, published or sent on. Outside the US
no warning service is asked at all, and the mission's screen says so. A browser always sends `Origin:
https://navcom.app` with a request like these, and no setting of the page's can take it off: that is
why the screens say the host learns you asked from navcom.app.

## What it asks navcom.app by itself: the time

One request, and only on a phone with somebody signed up on it (2026-12-22): somebody reading the
directory asks nothing. Every relay NavCom uses refuses a `Distress`, a check-in, an answer — every
message meant to arrive at once — when it is stamped more than a minute behind the relay's own clock,
so a phone a minute slow had every one refused. The terminal reads how far this phone's clock is off
from the `Date` navcom.app puts on `/version.json`, and stamps what it signs on that
(`web/src/lib/terminal/measured-clock.ts`). Nothing else is asked for the time: no time server, no
relay.

| | Asks | When | What it learns |
|---|---|---|---|
| **The time**, in the Android app | `https://navcom.app/version.json` | When the terminal opens, when it is shown again after the phone was put down, when the network comes back, when a `Distress` starts, and before anything is signed while no reading holds — at most every five minutes while one holds and every thirty seconds while none does, and given up after five seconds unanswered. The app's pages, map and directory are in the app, so this is the one thing it asks navcom.app by itself | This phone's internet address, which can place it roughly, often to a city; the time; that it asked from the Android app, by the `Origin: https://localhost` the app's pages carry, which no setting can take off; and, by when it asks, roughly when the app is opened — and that a request at the moment a `Distress` starts is one of these, though nothing in it says so. No cookie, no referrer, no key, no name, and nothing of the watch, the board or where anybody is. What comes back is the deployed build's commit and the time |
| **The time**, in the browser | The same file, from the site the page came from | The same | The same, from the host that already served the page, which the Watch screen already asks for this file |

Until the site exposes its `Date` to the app (`vercel.json`, `Access-Control-Expose-Headers: Date`),
the app reads no `Date` there, measures nothing, and signs on its own clock as before; the request
still goes.

## What never leaves at all

| | Where it stays |
|---|---|
| Your secret keys | Never transmitted, never escrowed, never registered |
| Field notes | Wipeable tier, this device. `notes.ts` — never published, never seen by a peer or a watch |
| Where you are looking on the map | This phone. Nothing on the map is fetched by what is on screen: the map's own files come whole from navcom.app, and Hazards asks its three feeds for the whole world [`map.md`](../design/map.md) §8 |
| Which Zone and Sector you are in, and the one you work in | This phone. The lookup runs here over an index everybody fetches whole, from a position asked for once and rounded to 500 m; opening a Sector it found, or the one you keep, fetches nothing. Opening that Sector's Zone or Terra is your own tap, and fetches its Terra's Sectors, so navcom.app's host learns which of seventeen Terrae and Maria, and the screen says so before you tap. The Sector you keep is Wipeable and never published [`map.md`](../design/map.md) §8 |
| Your patrol record | This device, unless you deliberately export it |
| Your emergency contact | This phone. The escalation ladder's contact rung is *device-initiated* — your phone reaches your person, so no number is stored anywhere else |
| Credentials you hold | Held and presented by you. Nothing looks them up |
| Anything about a person you helped | No field, no convention, no exception [invariant 1] |
| Your exact position, publicly | There is **no setting that publishes one.** Not as an advanced option, not behind a warning |

## The honest gaps

- **Traffic is traffic.** Sealing hides content, never that a message happened. A relay sees
  timing and volume, and a quiet phone at 3am is itself a fact. The protection is the
  anonymity set — which is why `refusals.ts` refuses to move operator traffic onto a small
  private relay, where the same events would name exactly who is active tonight
- **The overdue contact is inferable by timing.** It is the one message a node sends unasked,
  and a `20912` arriving with no signal of yours just before it can be guessed at. Weaker
  than the aggregate it replaced, which announced it in the clear, and still real
- **Your endorser set is exposed to the relay you ask.** Above, and in `standing.ts`
- **Missions are the single biggest change to what this network leaks** —
  [`missions.md`](../design/missions.md) §8 says so in those words. A claim is a public statement
  that a person intends to do something, and reports in one place over a week are a series
  somebody can read. The defences are the ones its §3 lists: a claim names a mission rather than a
  place and a time, lapses within a day, and asks who sees it every time; a report waits until its
  day has ended and warns before a second in the same place. None of them stops a pattern forming
  over weeks of open claims and reports; only choosing the poster, mission by mission, does.
  Withdrawing changes what relays serve from then on, not what anybody already read
- **Posting your card's key print links you to that key.** The card screen shows sixteen
  characters of your contact key so people can tell your card from a copy. Posting them where
  you are known ties that identity to everything the same key signs — your card, *out tonight*,
  and corrections or places filed without a callsign. Your card's own links already make part of
  that join; posting the print makes it checkable. Showing it in person does not
- **Nothing here covers what you post elsewhere.** This document is about what the app emits.
  A photograph of your gear on another platform is outside it, and outside what this project
  will build a tool to check
