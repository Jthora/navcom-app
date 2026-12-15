import { describe, expect, it } from 'vitest';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { sha256 } from '@noble/hashes/sha256';
import {
  JoinLinkError,
  KIND_JOIN_SIGNATURE,
  checkJoinProof,
  joinCode,
  joinCodeSpoken,
  joinLink,
  joinLinkSignatureEvent,
  joinTokenEvent,
  makeAdmission,
  readAdmission,
  readSpot,
  RESPONSE_WINDOW,
  SIGNAL_TYPES,
  SPOT_TAGS,
  looksLikeJoinLink,
  looksLikeWatchCode,
  makeHandOff,
  missionSubkey,
  newJoinToken,
  newMissionId,
  newMissionKey,
  openHandOff,
  parseJoinLink,
  proofOf,
  tokenPrint,
  validateOnStationPayload,
  type JoinLinkFields
} from '../src/index.js';

/** Synthetic throughout: generated keys, example relays, made-up callsigns. */
const watchSecret = generateSecretKey();
const watch = getPublicKey(watchSecret);
const holder = getPublicKey(generateSecretKey());
const NOW = 1_800_000_000;

function fields(over: Partial<JoinLinkFields> = {}): JoinLinkFields {
  return {
    pubkey: watch,
    relays: ['wss://relay.example', 'wss://relay-two.example'],
    holders: [holder],
    mission: newMissionId(),
    key: newMissionKey(),
    token: newJoinToken(),
    usableUntil: NOW + 72 * 3600,
    cadence: 60,
    grace: 30,
    precision: 'coarse',
    ends: NOW + 7 * 86400,
    keepDays: 7,
    holderNames: ['Heron'],
    liaison: 'Plover',
    ...over
  };
}

describe('a join link', () => {
  it('reads back everything it was made with, signed by the watch', () => {
    const f = fields({ area: 'ab'.repeat(32), map: 'https://files.example/pack' });
    const link = joinLink(f, watchSecret, NOW);
    expect(link.startsWith('https://navcom.app/terminal/join/#join=1&')).toBe(true);
    const read = parseJoinLink(link);
    expect(read).toMatchObject({ ...f, issuedAt: NOW });
    expect(read.proof).toMatch(/^[0-9a-f]{128}$/);
  });

  it('is never taken for a watch code, and a watch code is never taken for it', () => {
    const link = joinLink(fields(), watchSecret, NOW);
    expect(looksLikeJoinLink(link)).toBe(true);
    expect(looksLikeWatchCode(link)).toBe(false);
  });

  it('works from inside a message, with words and punctuation around it', () => {
    const link = joinLink(fields(), watchSecret, NOW);
    expect(parseJoinLink(`here it is: ${link}.`).mission).toBeTruthy();
  });

  it('joins nothing once anything in it was changed', () => {
    const link = joinLink(fields(), watchSecret, NOW);
    const other = getPublicKey(generateSecretKey());
    for (const [from, to] of [
      [`h=${holder}`, `h=${other}`],
      ['c=60', 'c=30'],
      ['d=7', 'd=30'],
      ['hn=Heron', 'hn=Kite'],
      ['l=Plover', 'l=Kite']
    ] as const) {
      expect(() => parseJoinLink(link.replace(from, to)), `${from} → ${to}`).toThrow(JoinLinkError);
    }
  });

  it('cannot be made by anybody who does not hold the watch key', () => {
    expect(() => joinLink(fields(), generateSecretKey(), NOW)).toThrow(/Only the watch/);
  });

  it('carries no label, because none can be given to it', () => {
    const link = joinLink(fields(), watchSecret, NOW);
    expect(Object.keys(fields())).not.toContain('label');
    expect(link).not.toMatch(/label|name=/i);
  });

  it('refuses settings outside the bounds, on making and on reading', () => {
    expect(() => joinLink(fields({ cadence: 5 }), watchSecret, NOW)).toThrow(JoinLinkError);
    expect(() => joinLink(fields({ keepDays: 365 }), watchSecret, NOW)).toThrow(JoinLinkError);
    expect(() => joinLink(fields({ holderNames: [] }), watchSecret, NOW)).toThrow(JoinLinkError);
    expect(() => joinLink(fields({ area: 'a place name' }), watchSecret, NOW)).toThrow(JoinLinkError);
  });

  it('says a newer version is newer, rather than damaged', () => {
    const link = joinLink(fields(), watchSecret, NOW).replace('join=1', 'join=2');
    expect(() => parseJoinLink(link)).toThrow(/newer version/);
  });
});

describe('a join link carrying a sealed area', () => {
  // The sealing tool's ticket: the area's digest, its key (base64url, 32 bytes) and its address.
  const area = 'cd'.repeat(32);
  const areaKey = Buffer.from(sha256(new TextEncoder().encode('a synthetic area key'))).toString('base64url');
  const areaFrom = 'https://blobs.example.net/7f3a';

  it('reads back the area key and address, under the watch’s signature', () => {
    const f = fields({ area, areaKey, areaFrom });
    const read = parseJoinLink(joinLink(f, watchSecret, NOW));
    expect(read).toMatchObject({ area, areaKey, areaFrom });
  });

  it('is signed over the same array as before when it carries no area key, so links other tools make still read', () => {
    const without = JSON.parse(joinLinkSignatureEvent(fields({ area, map: 'https://files.example/pack' }), 'ab'.repeat(64), NOW).content);
    expect(without).toHaveLength(18);
    expect(without.at(-2)).toBe(area);
    const withKey = JSON.parse(joinLinkSignatureEvent(fields({ area, areaKey, areaFrom }), 'ab'.repeat(64), NOW).content);
    expect(withKey).toHaveLength(20);
    expect(withKey.slice(-2)).toEqual([areaKey, areaFrom]);
  });

  it('joins nothing once its area key or address is changed, added or taken away', () => {
    const link = joinLink(fields({ area, areaKey, areaFrom }), watchSecret, NOW);
    const other = Buffer.from(sha256(new TextEncoder().encode('another key'))).toString('base64url');
    expect(() => parseJoinLink(link.replace(`ak=${areaKey}`, `ak=${other}`))).toThrow(JoinLinkError);
    expect(() => parseJoinLink(link.replace(encodeURIComponent(areaFrom), encodeURIComponent('https://elsewhere.example.net/7f3a')))).toThrow(JoinLinkError);
    expect(() => parseJoinLink(link.replace(`&ak=${areaKey}`, '').replace(`&au=${encodeURIComponent(areaFrom)}`, ''))).toThrow(JoinLinkError);
    const plain = joinLink(fields({ area }), watchSecret, NOW);
    expect(() => parseJoinLink(plain.replace(`&t=`, `&ak=${areaKey}&t=`))).toThrow(JoinLinkError);
  });

  it('refuses an area key without the digest it opens, and an address without a key', () => {
    expect(() => joinLink(fields({ areaKey }), watchSecret, NOW)).toThrow(JoinLinkError);
    expect(() => joinLink(fields({ area: 'https://files.example/area', areaKey }), watchSecret, NOW)).toThrow(JoinLinkError);
    expect(() => joinLink(fields({ area, areaKey: 'not-a-key' }), watchSecret, NOW)).toThrow(JoinLinkError);
    expect(() => joinLink(fields({ area, areaFrom }), watchSecret, NOW)).toThrow(JoinLinkError);
    expect(() => joinLink(fields({ area, areaKey, areaFrom: 'http://blobs.example.net/7f3a' }), watchSecret, NOW)).toThrow(JoinLinkError);
  });
});

describe('the token a sign-on carries', () => {
  it('is checked by anybody with the watch address, and by its mission only', () => {
    const f = fields();
    const proof = proofOf(parseJoinLink(joinLink(f, watchSecret, NOW)));
    expect(checkJoinProof(watch, proof, f.mission, NOW)).toBe('ok');
    expect(checkJoinProof(watch, proof, newMissionId(), NOW)).toBe('not-this-mission');
    expect(checkJoinProof(getPublicKey(generateSecretKey()), proof, f.mission, NOW)).toBe('not-signed');
  });

  it('stops being usable when its time is up', () => {
    const f = fields();
    const proof = proofOf(parseJoinLink(joinLink(f, watchSecret, NOW)));
    expect(checkJoinProof(watch, proof, f.mission, f.usableUntil + 1)).toBe('expired');
  });

  it('cannot be stretched or swapped for another token', () => {
    const f = fields();
    const proof = proofOf(parseJoinLink(joinLink(f, watchSecret, NOW)));
    expect(checkJoinProof(watch, { ...proof, usableUntil: proof.usableUntil + 86400 }, f.mission, NOW)).toBe('not-signed');
    expect(checkJoinProof(watch, { ...proof, token: newJoinToken() }, f.mission, NOW)).toBe('not-signed');
    expect(checkJoinProof(watch, 'nonsense', f.mission, NOW)).toBe('not-signed');
  });

  it('is its own never-published kind, under words of its own', () => {
    expect(KIND_JOIN_SIGNATURE).toBe(20918);
    expect(JSON.parse(joinTokenEvent(watch, 'aa'.repeat(16), 'bb'.repeat(16), 5).content)[0]).toBe('navcom-join-token-v1');
  });

  it('survives a box validating the sign-on, and a damaged one is dropped rather than refusing it', () => {
    const f = fields();
    const join = proofOf(parseJoinLink(joinLink(f, watchSecret, NOW)));
    const base = { area: 'with the team', expected_duration: 3600, routine_interval: 3600, share_position: false, position: null };
    expect(validateOnStationPayload({ ...base, join }).join).toEqual(join);
    expect(validateOnStationPayload({ ...base, join: { mission: 'x' } }).join).toBeUndefined();
  });

  it('is never kept whole where a print will do', () => {
    const t = newJoinToken();
    expect(tokenPrint(t)).toHaveLength(16);
    expect(tokenPrint(t)).not.toContain(t.slice(0, 8));
  });
});

describe('the mission key', () => {
  it('gives a different key for each purpose, and the same one every time', () => {
    const key = newMissionKey();
    const area = missionSubkey(key, 'area');
    expect(area).toHaveLength(32);
    expect(missionSubkey(key, 'area')).toEqual(area);
    expect(missionSubkey(key, 'map')).not.toEqual(area);
    expect(() => missionSubkey('short', 'area')).toThrow(JoinLinkError);
  });
});

describe('a hand-off to the liaison', () => {
  const holderSecret = generateSecretKey();
  const liaisonSecret = generateSecretKey();
  const liaison = getPublicKey(liaisonSecret);
  const body = {
    watch,
    mission: 'cd'.repeat(16),
    member: { pubkey: getPublicKey(generateSecretKey()), callsign: 'Kite' },
    checkedInAt: NOW - 3600,
    fix: { lat: 10.5, lon: 20.25, precision_m: 500 },
    fixAt: NOW - 3700,
    stoppedSharingAt: null,
    by: 'Heron',
    madeAt: NOW
  };

  it('opens only with the liaison’s key, and says whose word it is', () => {
    const text = makeHandOff(holderSecret, liaison, body);
    expect(text).not.toContain('Kite');
    expect(text).not.toContain('10.5');
    const { handOff, holder: by } = openHandOff(text, liaisonSecret);
    expect(by).toBe(getPublicKey(holderSecret));
    expect(handOff).toMatchObject({ ...body, visibility: 'liaison', v: 1 });
    expect(() => openHandOff(text, generateSecretKey())).toThrow(/made for somebody else/);
  });

  it('refuses one that was changed after it was made', () => {
    const text = makeHandOff(holderSecret, liaison, body);
    const other = getPublicKey(generateSecretKey());
    const parts = text.split(':');
    expect(() => openHandOff([parts[0], parts[1], other, ...parts.slice(3)].join(':'), liaisonSecret)).toThrow();
  });
});

describe('letting a member in', () => {
  const mission = newMissionId();
  const member = getPublicKey(generateSecretKey());
  const hqSecret = generateSecretKey();
  const hq = getPublicKey(hqSecret);

  it('shows the same eight digits to the member and to whoever lets them in, pinned to its bytes', () => {
    expect(joinCode(mission, member)).toMatch(/^\d{4} \d{4}$/);
    expect(joinCode(mission, member.toUpperCase())).toBe(joinCode(mission, member));
    expect(joinCode(newMissionId(), member)).not.toBe(joinCode(mission, member));
    const b = sha256(new TextEncoder().encode(`navcom-join-code-v1:${'00'.repeat(16)}:${'11'.repeat(32)}`));
    const n = (b[0]! * 2 ** 24 + b[1]! * 2 ** 16 + b[2]! * 2 ** 8 + b[3]!) % 100_000_000;
    const d = String(n).padStart(8, '0');
    expect(joinCode('00'.repeat(16), '11'.repeat(32))).toBe(`${d.slice(0, 4)} ${d.slice(4)}`);
    expect(joinCodeSpoken('4182 0735')).toBe('4 1 8 2, 0 7 3 5');
  });

  it('accepts a letting-in only from the admitting key, for this watch, mission and member', () => {
    const text = makeAdmission(hqSecret, watch, mission, member);
    expect(readAdmission(text, watch, mission, hq)).toBe(member);
    expect(readAdmission(text, watch, newMissionId(), hq)).toBeNull();
    expect(readAdmission(text, getPublicKey(generateSecretKey()), mission, hq)).toBeNull();
    expect(readAdmission(text, watch, mission, getPublicKey(generateSecretKey()))).toBeNull();
    const forged = makeAdmission(generateSecretKey(), watch, mission, member);
    expect(readAdmission(forged, watch, mission, hq)).toBeNull();
    expect(readAdmission(text.replace(member, getPublicKey(generateSecretKey())), watch, mission, hq)).toBeNull();
  });
});

describe('a spot report', () => {
  const ok = { visibility: 'internal', tags: ['road closed'], seen_at: 1, text: ' snow drift ' };

  it('is read when it is internal and says only words from the list', () => {
    expect(readSpot(ok)).toEqual({ visibility: 'internal', tags: ['road closed'], text: 'snow drift', seen_at: 1 });
    expect(SIGNAL_TYPES).toContain('spot');
    expect(RESPONSE_WINDOW.spot).toBeNull();
  });

  it('is refused whole for any other visibility, an unlisted word, or too much text', () => {
    expect(readSpot({ ...ok, visibility: 'public' })).toBeNull();
    expect(readSpot({ ...ok, visibility: undefined })).toBeNull();
    expect(readSpot({ ...ok, tags: ['road closed', 'a person seen'] })).toBeNull();
    expect(readSpot({ ...ok, tags: [] })).toBeNull();
    expect(readSpot({ ...ok, text: 'x'.repeat(281) })).toBeNull();
    expect(readSpot({ ...ok, position: { lat: 200, lon: 0, precision_m: 500 } })).toBeNull();
  });

  it('has no word in its list for a person', () => {
    for (const t of SPOT_TAGS) expect(t).not.toMatch(/\b(person|people|man|woman|child|seen|missing|suspect|him|her)\b/i);
  });
});
