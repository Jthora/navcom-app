/**
 * A join link: one member's way onto an internal mission's watch, made for that one person.
 *
 * An internal mission exists only on the devices of the people holding its watch and on its members'
 * phones. It is never a mission package and has no public wire form. A member reaches it through a
 * link like a watch code [`watch-code.ts`], **signed by the watch it names**, carrying three more things:
 *
 * - the mission's settings: how often to check in, the grace before the watch reads somebody as past
 *   their time, when the mission ends, and how many days its records are kept after it closes;
 * - the mission's key, which opens whatever is sealed for the mission (an area, a map pack), and the
 *   references to those sealed bundles, so one link sets up a phone with nothing else typed;
 * - a **one-time token**, with the watch key's own signature over it. The member's sign-on carries the
 *   token and that signature, sealed to the holders, so any holder — or a box holding the watch key —
 *   can check it without having been the one who made the link. The first key to use a token puts
 *   itself on the roster; another key presenting it later is shown, and marked.
 *
 * The mission's label is never in a link: it stays on the devices that hold the watch. Nor is anything
 * about the people the mission serves [invariant 1].
 *
 * ## The format
 *
 * ```
 * https://navcom.app/terminal/join/#join=1&w=<watch>&r=<relay>…&h=<holder>…&m=<mission>&k=<mission key>
 *   &o=<token>&v=<token signature>&u=<usable until>&c=<check in, minutes>&g=<grace, minutes>&p=<precision>
 *   &e=<ends>&d=<kept, days>&hn=<a holder's name>…&l=<liaison's name>&a=<area ref>&mp=<map ref>
 *   &ak=<area key>&au=<area address>&t=<signed at>&s=<signature>
 * ```
 *
 * `ak` and `au` are a sealed mission area's ticket [mission-area.spec.md §4]: the key that opens the
 * area named by the digest in `a`, and where its ciphertext is fetched from. Both optional, and `au`
 * only beside `ak`.
 *
 * Everything rides in the fragment, which a browser never sends to the server, and the join screen
 * removes it from the address bar and history as soon as it has read it.
 *
 * ## The signatures
 *
 * Normative, because a box has to build the same bytes. Both are nostr events (NIP-01) that are never
 * published, of kind {@link KIND_JOIN_SIGNATURE}, `pubkey` the watch's address, no tags:
 *
 * - the **token's**: `created_at` 0, `content` the JSON array `"navcom-join-token-v1"`, the watch's
 *   address, the mission id, the token, and the time it stops being usable;
 * - the **link's**: `created_at` the `t` above, `content` the JSON array `"navcom-join-link-v1"`, the
 *   watch's address, the relays (each once, sorted), the holders (each once, lower-case, sorted), the
 *   mission id, the mission key, the token, the token's signature, the usable-until time, the check-in
 *   minutes, the grace minutes, the precision, the end, the kept days, the holders' names (in order),
 *   and the liaison's name, the area reference and the map reference, each or `null`; then, **only
 *   when the link carries an area key**, the area key and the area address, each or `null`.
 *
 * A link with no area key is signed over exactly the array it was before those two fields existed, so
 * a tool that builds links without them (HQ's) keeps making links this reads.
 */

import { finalizeEvent, getEventHash, getPublicKey as getPublicKeyHex, verifyEvent } from 'nostr-tools/pure';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils';
import { isPubkey } from '../crypto/keys.js';
import { CALLSIGN_MAX, HOLDERS_MAX, withinLimit } from '../limits.js';
import { KIND_JOIN_SIGNATURE } from './kinds.js';

/** How a member's position is offered first on the join screen. They choose; this is only the first offer. */
export type JoinPrecision = 'coarse' | 'exact' | 'off';

/** Everything a join link carries, before it is signed. */
export interface JoinLinkFields {
  /** The watch: its address, its relays and its holders, as a watch code names them. */
  pubkey: string;
  relays: readonly string[];
  holders: readonly string[];
  /** The mission's random id, 32 hex. Never its label. */
  mission: string;
  /** The mission's key, 64 hex: what opens the mission's sealed bundles on the member's phone. */
  key: string;
  /** This member's one-time token, 32 hex. */
  token: string;
  /** Unix seconds after which the token no longer joins anybody. */
  usableUntil: number;
  /** Minutes between check-ins. */
  cadence: number;
  /** Minutes after a check-in is due before the board reads somebody as past their time. */
  grace: number;
  precision: JoinPrecision;
  /** Unix seconds: when the mission's work is planned to end. Joining lasts until then. */
  ends: number;
  /** Days the latest check-in is kept on the watch's devices after the mission closes. */
  keepDays: number;
  /** The names the people on watch hold it under, shown on the join screen. */
  holderNames: readonly string[];
  /** The one person who may give a member's last check-in to the police, by the name they go by. */
  liaison?: string;
  /** Opaque references to sealed bundles for this mission (an area, a map pack): a digest or an https address. */
  area?: string;
  map?: string;
  /** The sealed area's key, base64url (32 bytes), from the sealing tool's ticket. Only with an `area` that is a digest. */
  areaKey?: string;
  /** Where the sealed area's ciphertext is fetched from, https. Only with `areaKey`. */
  areaFrom?: string;
}

/** A link as read: what it names, the token's signature, when it was signed, and nothing else. */
export interface JoinLink extends JoinLinkFields {
  proof: string;
  issuedAt: number;
}

/** What a member's sign-on carries, sealed to the holders, so any holder can check the token. */
export interface JoinProof {
  mission: string;
  token: string;
  proof: string;
  usableUntil: number;
}

export class JoinLinkError extends Error {}

export const JOIN_LINK_VERSION = '1';

/** Bounds a link is held to on both sides: past any real mission, small enough to stay a readable QR. */
export const JOIN_LIMITS = {
  cadence: { min: 15, max: 240 },
  grace: { min: 0, max: 120 },
  keepDays: { min: 0, max: 30 },
  holderNames: 4,
  /** A reference is a digest or an address, never prose. */
  ref: 300,
  /** How long a token stays usable when nobody says: three days. */
  usableSeconds: 72 * 3600
} as const;

const HEX32 = /^[0-9a-f]{32}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const SIG_HEX = /^[0-9a-f]{128}$/;
const REF = /^(?:[0-9a-f]{64}|https:\/\/[^\s#]+)$/;
const AREA_KEY = /^[A-Za-z0-9_-]{43}$/;
const HTTPS = /^https:\/\/[^\s#]+$/;
const TRAILING = /[.,;:!?)\]}>'"’”»]+$/;
const PRECISIONS: readonly JoinPrecision[] = ['coarse', 'exact', 'off'];

/** A fresh random mission id, mission key or token. Never derived from anything that names the mission. */
export const newMissionId = (): string => bytesToHex(randomBytes(16));
export const newMissionKey = (): string => bytesToHex(randomBytes(32));
export const newJoinToken = (): string => bytesToHex(randomBytes(16));

/** A short, stable print of a token, for a holder's list of links made: never the token itself. */
export function tokenPrint(token: string): string {
  return bytesToHex(sha256(utf8ToBytes(`navcom-join-token-print:${token}`))).slice(0, 16);
}

/**
 * A key for one purpose, derived from the mission's key (HKDF-SHA256). What opens a sealed area is
 * `missionSubkey(key, 'area')`, a map pack `'map'`: one key handed over, never one reused for two things.
 */
export function missionSubkey(keyHex: string, purpose: string): Uint8Array {
  if (!HEX64.test(keyHex)) throw new JoinLinkError('A mission key is 64 hexadecimal characters.');
  if (!/^[a-z][a-z0-9-]{0,31}$/.test(purpose)) throw new JoinLinkError('A purpose is a short lower-case word.');
  return hkdf(sha256, hexToBytes(keyHex), undefined, utf8ToBytes(`navcom-internal-mission/${purpose}`), 32);
}

/** The never-published event a token's signature is over. */
export function joinTokenEvent(watch: string, mission: string, token: string, usableUntil: number) {
  return {
    kind: KIND_JOIN_SIGNATURE,
    pubkey: watch.toLowerCase(),
    created_at: 0,
    tags: [] as string[][],
    content: JSON.stringify(['navcom-join-token-v1', watch.toLowerCase(), mission, token, usableUntil])
  };
}

/**
 * Whether a sign-on's join proof is the watch's own word for this mission, still usable at `now`. Never
 * throws: anything malformed is simply not a proof.
 */
export function checkJoinProof(watch: string, join: unknown, mission: string, now: number): 'ok' | 'expired' | 'not-this-mission' | 'not-signed' {
  if (!isJoinProof(join)) return 'not-signed';
  if (join.mission !== mission) return 'not-this-mission';
  try {
    const event = joinTokenEvent(watch, join.mission, join.token, join.usableUntil);
    if (!verifyEvent({ ...event, id: getEventHash(event), sig: join.proof })) return 'not-signed';
  } catch {
    return 'not-signed';
  }
  return now > join.usableUntil ? 'expired' : 'ok';
}

/** The shape of a join proof, checked before anything trusts it. */
export function isJoinProof(value: unknown): value is JoinProof {
  if (value === null || typeof value !== 'object') return false;
  const j = value as Record<string, unknown>;
  return (
    typeof j.mission === 'string' && HEX32.test(j.mission) &&
    typeof j.token === 'string' && HEX32.test(j.token) &&
    typeof j.proof === 'string' && SIG_HEX.test(j.proof) &&
    typeof j.usableUntil === 'number' && Number.isInteger(j.usableUntil) && j.usableUntil > 0
  );
}

/** The never-published event a link's signature is over. See *The signatures*, above. */
export function joinLinkSignatureEvent(fields: JoinLinkFields, proof: string, issuedAt: number) {
  const pubkey = fields.pubkey.toLowerCase();
  return {
    kind: KIND_JOIN_SIGNATURE,
    pubkey,
    created_at: issuedAt,
    tags: [] as string[][],
    content: JSON.stringify([
      'navcom-join-link-v1',
      pubkey,
      [...new Set(fields.relays.map((r) => r.trim()).filter(Boolean))].sort(),
      [...new Set(fields.holders.map((h) => h.trim().toLowerCase()).filter(Boolean))].sort(),
      fields.mission,
      fields.key,
      fields.token,
      proof,
      fields.usableUntil,
      fields.cadence,
      fields.grace,
      fields.precision,
      fields.ends,
      fields.keepDays,
      [...fields.holderNames],
      fields.liaison ?? null,
      fields.area ?? null,
      fields.map ?? null,
      // Only when there is an area key, so a link without one is signed over the array it always was.
      ...(fields.areaKey !== undefined || fields.areaFrom !== undefined ? [fields.areaKey ?? null, fields.areaFrom ?? null] : [])
    ])
  };
}

/** Refuses fields no link may carry. Shared by the maker and the reader, so neither can drift. */
function check(f: JoinLinkFields): void {
  const fail = (why: string) => {
    throw new JoinLinkError(why);
  };
  if (!isPubkey(f.pubkey.toLowerCase())) fail('That join link has no watch address in it. Ask for a new one.');
  if (f.relays.length === 0) fail('That join link names no relay. Ask for a new one.');
  if (f.holders.length === 0) fail('That join link names nobody holding the watch. Ask for a new one.');
  if (f.relays.length > HOLDERS_MAX || f.holders.length > HOLDERS_MAX) fail('That join link names far more than a watch has.');
  if (f.holders.some((h) => !isPubkey(h.toLowerCase()))) fail('That join link names a holder that is not a key. Ask for a new one.');
  if (!HEX32.test(f.mission) || !HEX64.test(f.key) || !HEX32.test(f.token)) fail('That join link is damaged. Ask for a new one.');
  const inRange = (n: number, r: { min: number; max: number }) => Number.isInteger(n) && n >= r.min && n <= r.max;
  if (!inRange(f.cadence, JOIN_LIMITS.cadence) || !inRange(f.grace, JOIN_LIMITS.grace) || !inRange(f.keepDays, JOIN_LIMITS.keepDays)) {
    fail('That join link asks for settings outside what NavCom allows. Ask for a new one.');
  }
  if (!PRECISIONS.includes(f.precision)) fail('That join link is damaged. Ask for a new one.');
  if (!Number.isInteger(f.ends) || f.ends <= 0 || !Number.isInteger(f.usableUntil) || f.usableUntil <= 0) {
    fail('That join link is damaged. Ask for a new one.');
  }
  if (f.holderNames.length === 0 || f.holderNames.length > JOIN_LIMITS.holderNames || f.holderNames.some((n) => !withinLimit(n.trim(), CALLSIGN_MAX))) {
    fail('That join link must name who is on watch, by at most four names.');
  }
  if (f.liaison !== undefined && !withinLimit(f.liaison.trim(), CALLSIGN_MAX)) fail('That join link names its liaison wrongly.');
  for (const ref of [f.area, f.map]) {
    if (ref !== undefined && (ref.length > JOIN_LIMITS.ref || !REF.test(ref))) fail('That join link carries a reference that is not a digest or an https address.');
  }
  if (f.areaKey !== undefined && (!AREA_KEY.test(f.areaKey) || f.area === undefined || !HEX64.test(f.area))) {
    fail('That join link carries an area key without the digest of the area it opens. Ask for a new one.');
  }
  if (f.areaFrom !== undefined && (f.areaKey === undefined || f.areaFrom.length > JOIN_LIMITS.ref || !HTTPS.test(f.areaFrom))) {
    fail('That join link says where an area is, but not how to open it, or not over https. Ask for a new one.');
  }
}

/**
 * A join link, signed by the watch. `watchSecret` is the watch's own key: whoever holds the watch — a
 * holder's phone, or a box — and nobody else can make one.
 */
export function joinLink(fields: JoinLinkFields, watchSecret: Uint8Array, issuedAt: number = Math.floor(Date.now() / 1000)): string {
  const f: JoinLinkFields = {
    ...fields,
    pubkey: fields.pubkey.toLowerCase(),
    holders: fields.holders.map((h) => h.toLowerCase()),
    holderNames: fields.holderNames.map((n) => n.trim()),
    ...(fields.liaison?.trim() ? { liaison: fields.liaison.trim() } : { liaison: undefined })
  };
  if (!f.liaison) delete f.liaison;
  check(f);
  const token = finalizeEvent(joinTokenEvent(f.pubkey, f.mission, f.token, f.usableUntil), watchSecret);
  if (token.pubkey !== f.pubkey) throw new JoinLinkError('Only the watch’s own key can make its join links.');
  const signed = finalizeEvent(joinLinkSignatureEvent(f, token.sig, issuedAt), watchSecret);
  const params = new URLSearchParams();
  params.set('join', JOIN_LINK_VERSION);
  params.set('w', f.pubkey);
  for (const r of f.relays) params.append('r', r);
  for (const h of f.holders) params.append('h', h);
  params.set('m', f.mission);
  params.set('k', f.key);
  params.set('o', f.token);
  params.set('v', token.sig);
  params.set('u', String(f.usableUntil));
  params.set('c', String(f.cadence));
  params.set('g', String(f.grace));
  params.set('p', f.precision);
  params.set('e', String(f.ends));
  params.set('d', String(f.keepDays));
  for (const n of f.holderNames) params.append('hn', n);
  if (f.liaison) params.set('l', f.liaison);
  if (f.area) params.set('a', f.area);
  if (f.map) params.set('mp', f.map);
  if (f.areaKey) params.set('ak', f.areaKey);
  if (f.areaFrom) params.set('au', f.areaFrom);
  params.set('t', String(issuedAt));
  params.set('s', signed.sig);
  return `https://navcom.app/terminal/join/#${params.toString()}`;
}

/** Whether this text carries a join link at all, without saying whether it is a good one. */
export function looksLikeJoinLink(text: string): boolean {
  return /(?:^|[#?&\s])join=/.test(text.trim());
}

/**
 * The mission and watch a join link names, or a refusal that says what is wrong with it. All of it or
 * none of it, as with a watch code: a link the watch did not sign joins nobody.
 */
export function parseJoinLink(text: string): JoinLink {
  const found = text.trim().match(/(?:^|[#?&\s])(join=\S*)/);
  if (!found) throw new JoinLinkError('That is not a join link.');
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(found[1]!.replace(TRAILING, ''));
  } catch {
    throw new JoinLinkError('That join link is damaged. Ask for a new one.');
  }
  const version = params.get('join') ?? '';
  if (version !== JOIN_LINK_VERSION) {
    throw new JoinLinkError(
      /^\d{1,6}$/.test(version) && Number(version) > Number(JOIN_LINK_VERSION)
        ? 'That join link was made by a newer version of NavCom than this one. Open this page again with signal to update it.'
        : 'That join link is damaged. Ask for a new one.'
    );
  }
  const int = (name: string) => {
    const v = params.get(name) ?? '';
    return /^\d{1,12}$/.test(v) ? Number(v) : NaN;
  };
  const one = (name: string) => {
    const all = params.getAll(name);
    if (all.length > 1) throw new JoinLinkError('That join link is damaged. Ask for a new one.');
    return all[0];
  };
  const liaison = one('l')?.trim();
  const area = one('a')?.trim();
  const map = one('mp')?.trim();
  const areaKey = one('ak')?.trim();
  const areaFrom = one('au')?.trim();
  const fields: JoinLinkFields = {
    pubkey: (params.get('w') ?? '').trim().toLowerCase(),
    relays: [...new Set(params.getAll('r').map((r) => r.trim()).filter(Boolean))],
    holders: [...new Set(params.getAll('h').map((h) => h.trim().toLowerCase()).filter(Boolean))],
    mission: (params.get('m') ?? '').trim().toLowerCase(),
    key: (params.get('k') ?? '').trim().toLowerCase(),
    token: (params.get('o') ?? '').trim().toLowerCase(),
    usableUntil: int('u'),
    cadence: int('c'),
    grace: int('g'),
    precision: (params.get('p') ?? '') as JoinPrecision,
    ends: int('e'),
    keepDays: int('d'),
    holderNames: params.getAll('hn').map((n) => n.trim()).filter(Boolean),
    ...(liaison ? { liaison } : {}),
    ...(area ? { area } : {}),
    ...(map ? { map } : {}),
    ...(areaKey ? { areaKey } : {}),
    ...(areaFrom ? { areaFrom } : {})
  };
  check(fields);
  const proof = (params.get('v') ?? '').trim().toLowerCase();
  const sig = (params.get('s') ?? '').trim().toLowerCase();
  const issuedAt = int('t');
  const signedBy = (event: ReturnType<typeof joinTokenEvent>, s: string) => {
    try {
      return SIG_HEX.test(s) && verifyEvent({ ...event, id: getEventHash(event), sig: s });
    } catch {
      return false;
    }
  };
  if (
    !Number.isFinite(issuedAt) ||
    !signedBy(joinTokenEvent(fields.pubkey, fields.mission, fields.token, fields.usableUntil), proof) ||
    !signedBy(joinLinkSignatureEvent(fields, proof, issuedAt), sig)
  ) {
    throw new JoinLinkError(
      'That join link is not signed by the watch it names, or was changed after it was signed, so it joins nothing. Take a join link only from whoever runs the watch.'
    );
  }
  return { ...fields, proof, issuedAt };
}

/** What the member's sign-on carries for this link. */
export const proofOf = (link: JoinLink): JoinProof => ({ mission: link.mission, token: link.token, proof: link.proof, usableUntil: link.usableUntil });

/**
 * The code a member reads aloud to whoever lets them in, and that the watch (or HQ) shows beside them:
 * the same eight **digits** on both sides, so the person admitting knows the key at the door is the
 * person in front of them or on the call. Digits, because letters are misheard between languages.
 * Normative, so any other system shows the same code: the first four bytes of SHA-256 over the UTF-8
 * of `navcom-join-code-v1:<mission>:<member key>` (lower-case hex), read as a big-endian unsigned
 * integer, modulo 100 000 000, zero-padded to eight digits, split four and four by a space.
 */
export function joinCode(mission: string, member: string): string {
  const b = sha256(utf8ToBytes(`navcom-join-code-v1:${mission}:${member.toLowerCase()}`));
  const n = ((b[0]! << 24) >>> 0) + (b[1]! << 16) + (b[2]! << 8) + b[3]!;
  const digits = String(n % 100_000_000).padStart(8, '0');
  return `${digits.slice(0, 4)} ${digits.slice(4)}`;
}

/** The code as a screen reader should say it: each digit apart, the two halves apart. */
export const joinCodeSpoken = (code: string): string => code.split(' ').map((half) => half.split('').join(' ')).join(', ');

/**
 * The never-published event an admission's signature is over: kind {@link KIND_JOIN_SIGNATURE},
 * `pubkey` the admitting key, `created_at` 0, no tags, `content` the JSON array
 * `"navcom-join-admit-v1"`, the watch's address, the mission id, the member's key.
 */
export function admissionEvent(admitter: string, watch: string, mission: string, member: string) {
  return {
    kind: KIND_JOIN_SIGNATURE,
    pubkey: admitter.toLowerCase(),
    created_at: 0,
    tags: [] as string[][],
    content: JSON.stringify(['navcom-join-admit-v1', watch.toLowerCase(), mission, member.toLowerCase()])
  };
}

const ADMIT = 'navcom-admit:1:';

/**
 * A letting-in, made by the key a mission names as able to admit (HQ's): `navcom-admit:1:<mission>:<member>:<admitter>:<signature>`.
 * It carries no name and no place, so it can be handed to a holder any way at all.
 */
export function makeAdmission(admitterSecret: Uint8Array, watch: string, mission: string, member: string): string {
  if (!HEX32.test(mission) || !isPubkey(member.toLowerCase()) || !isPubkey(watch.toLowerCase())) throw new JoinLinkError('That admission names no mission or no member.');
  const signed = finalizeEvent(admissionEvent(getPublicKeyHex(admitterSecret), watch, mission, member), admitterSecret);
  return `${ADMIT}${mission}:${member.toLowerCase()}:${signed.pubkey}:${signed.sig}`;
}

/** The member an admission lets in, if it is for this watch and mission and signed by this admitter; else null. */
export function readAdmission(text: string, watch: string, mission: string, admitter: string): string | null {
  const t = text.trim();
  if (!t.startsWith(ADMIT)) return null;
  const [m, member, by, sig] = t.slice(ADMIT.length).split(':');
  if (m !== mission || !member || !isPubkey(member) || by !== admitter.toLowerCase() || !sig || !SIG_HEX.test(sig)) return null;
  try {
    const event = admissionEvent(by, watch, mission, member);
    return verifyEvent({ ...event, id: getEventHash(event), sig }) ? member : null;
  } catch {
    return null;
  }
}
