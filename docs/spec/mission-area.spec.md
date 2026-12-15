# Mission area — `ein-area/0.1`

**Normative.** Reader: `packages/core/src/areas/format.ts`. Sealing: `packages/core/src/areas/seal.ts`.
Shared synthetic vectors, which every reader of the format is held to:
`packages/core/test/fixtures/areas/vectors.json`.

A mission area is where a mission happens, drawn as geography and nothing else. It is one RFC 7946
GeoJSON `FeatureCollection` with one foreign member, `area` (RFC 7946 §6.1), so any GeoJSON reader
draws it, and Starcom's globe reads the same object.

## 1. Visibility

- `area.visibility` is `internal` or `public`, and **absent reads `internal`**.
- An internal area exists only on members' phones and as ciphertext elsewhere (§4). It never reaches a
  prerendered page, the directory, `status`, `directory.json`, the CAR, the sitemap, a public package
  or a relay in cleartext. `web/src/lib/areas/public-guard.test.ts` fails the build if `static/` or
  `build/` holds one.
- A feature is never more public than its area.
- `public` is set only by an explicit act, and only for case-neutral geography. A public area carries
  no `label` and no `pack`.

## 2. The `area` member

| Key | | |
|---|---|---|
| `format` | required | `ein-area/0.1` |
| `id` | required | `area:` and 8–64 random hex digits. Names nothing |
| `visibility` | optional | §1 |
| `built` | required | ISO 8601 |
| `valid_until` | optional | ISO 8601. Past it, the area still reads and says it has expired [invariant 7] |
| `window` | optional | `{from, until}`, ISO 8601; `until` may be null |
| `sources` | required | 1–32 of `{id, credit, read, link?}`; `read` is the day it was read |
| `label` | optional | Internal only. What members call it; never in an id, a file name or a request |
| `scope` | optional | Lists of strings by name, evaluated by a reader over what it already holds. Never sent |
| `zsp` | optional | Lists of ZSP 2.0 ids the focus touches, as context |
| `pack` | optional | Internal only. The area's sealed street map, §5 |

Any other key is refused.

## 3. Features

Every feature has `properties.role` from a closed list, `properties.source` naming a declared source,
and optionally `properties.read` (a day) and a short lower-case `id` a spot report can snap to. Each
role's properties are a closed list; anything else is refused, which is what keeps people out.

| Role | Geometry | Properties |
|---|---|---|
| `focus` | Polygon, MultiPolygon | none. Vertices at two decimals (~1 km); at least 25 km²; no centre. Drawn hatched, never as a ring |
| `border` | LineString, MultiLineString | `between` (two codes) |
| `crossing` | Point | `names` (by language code), `between`, `modes` (`road rail foot bike ferry`), `link` |
| `admin` | Polygon, MultiPolygon | `code`, `name`, `warn` (official-warning region codes) |
| `place` | Point | `kind`: `hospital police consulate aid_point fuel` only; `name`, `link` |
| `caution` | Polygon, MultiPolygon | `why`, `link` |
| `hazard` | Polygon, MultiPolygon, Point | `issuer`, `issued`, `expires`, `words`, `link` |

Refused by name, because somebody will reach for them: `route`, `track`, `last_seen`, `subject`,
`objective`, `target`, `person`, `sighting`. No role, property or kind may name or locate a person
[invariant 1]. A `place` is a public-record facility, never accommodation. Links are https only.

## 4. Sealed carriage

- The area JSON (as read, §2–3) is encrypted with a fresh random 256-bit key: AES-256-GCM, a random
  12-byte nonce, associated data `ein-area/0.1`. The sealed blob is the nonce followed by the
  ciphertext and tag, at most 1 MiB.
- It is named by the SHA-256 of the sealed blob, in hex. Whatever holds it — a relay event with a
  throwaway key, a file host — holds an opaque blob of some size.
- The key, base64url, travels only in the join link's fragment, which no browser sends to a server.
  The join page reads it once and removes it from the address bar and history.
- In a NavCom join link the digest, the key and the address are `a`, `ak` and `au`, all three under
  the watch's signature [`join-link.ts`]. A link that carries no key is signed exactly as it was
  before these existed, so tools that make links without them still make links NavCom reads.
- On the phone the area is kept under `navcom.wipeable.area`, so a panic wipe destroys it by name
  [invariant 5].

## 5. The map pack

The area's street map for use without signal: a PMTiles archive cut for a bounding box, sealed and
fetched once.

- Sealed in chunks of 1 MiB of plaintext, each with AES-256-GCM under the pack's own fresh key. Chunk
  `i`'s nonce is four zero bytes and `i` as a big-endian 64-bit integer; its associated data is
  `ein-pack/0.1:<i>:<chunk count>`, so a chunk cannot be moved, repeated or cut off the end. A pack
  key is never reused.
- The chunk count and plaintext size follow from the sealed size: `count = ceil(sealed / (2^20 + 16))`.
- `pack` in the area carries `from` (https, an address that names nothing), `key`, `bytes` (sealed
  size), `bbox`, `maxzoom`, `built` and `credit`. The target is at most 30 MB sealed.
- The phone keeps it as ciphertext in the `navcom-area-pack` cache and opens only the chunk a tile is
  in, as it is drawn. Its key lives in the Wipeable tier, so a panic wipe leaves nothing readable, and
  the cache itself is deleted on the wipe and whenever it is found with no area beside it.
- Map data © OpenStreetMap contributors, under the ODbL; cut from the Protomaps basemap build
  (BSD-3-Clause schema). The credit travels inside the area.
