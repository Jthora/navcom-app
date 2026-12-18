/**
 * An internal mission on the devices holding its watch: the link, the door, the roster, the latest
 * check-in kept sealed, its deletion, the hand-off, and the label that never leaves. Synthetic data
 * only: generated keys, example relays, made-up callsigns, and a fix in open ocean.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  joinCode,
  makeAdmission,
  newSecretKey,
  openHandOff,
  parseJoinLink,
  proofOf,
  publicKeyOf,
  secretToHex,
  type JoinProof
} from '@navcom/core';

const LABEL = 'SYNTHETIC-LABEL-7Q';
const RELAYS = ['wss://relay.example'];
const NOW = 1_900_000_000;
const DAY = 86_400;

function installStorage() {
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    get length() {
      return store.size;
    },
    key: (i: number) => [...store.keys()][i] ?? null
  };
  return store;
}

let store: Map<string, string>;
let m: typeof import('./mission');
let roster: typeof import('./roster');
let lastKnown: typeof import('./last-known');
let side: typeof import('./watch-side');
let raise: typeof import('./raise');
let storage: typeof import('../storage');

const holderSecret = newSecretKey();
const holder = publicKeyOf(holderSecret);
const watchSecret = newSecretKey();
const liaisonSecret = newSecretKey();
const hqSecret = newSecretKey();

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(NOW * 1000);
  store = installStorage();
  storage = await import('../storage');
  storage.set('accruing', 'secret', secretToHex(holderSecret));
  storage.set('accruing', 'callsign', 'Heron');
  storage.set('accruing', 'watch_secret', secretToHex(watchSecret));
  m = await import('./mission');
  roster = await import('./roster');
  lastKnown = await import('./last-known');
  side = await import('./watch-side');
  raise = await import('./raise');
});

afterEach(() => {
  vi.useRealTimers();
  delete (globalThis as Record<string, unknown>).localStorage;
});

function start(over: Partial<import('./mission').StartInput> = {}) {
  return m.startMission(
    {
      label: LABEL,
      ends: NOW + 7 * DAY,
      holderNames: ['Heron'],
      liaisonName: 'Plover',
      liaisonKey: publicKeyOf(liaisonSecret),
      admitter: publicKeyOf(hqSecret),
      ...over
    },
    NOW
  );
}

/** A member: their key, and the proof their sign-on carries from a link made for them. */
function member(missionId: string) {
  const secret = newSecretKey();
  const link = m.addMember(missionId, 'for a friend', { relays: RELAYS, holders: [holder] }, NOW);
  return { secret, pubkey: publicKeyOf(secret), proof: proofOf(parseJoinLink(link.url)), url: link.url, print: link.print };
}

const signOn = (from: string, join: JoinProof | undefined, said: number, extra: Record<string, unknown> = {}) =>
  side.internalHeard('on-station', from, 'Kite', { area: 'with the team', share_position: false, ...(join ? { join } : {}), ...extra }, said, null);

describe('a mission and its links', () => {
  it('is internal, and the only visibility it has', () => {
    const mission = start();
    expect(mission.visibility).toBe('internal');
    expect(m.internalActive()).toBe(true);
  });

  it('puts its label in no link, and keeps only a print of each token', () => {
    const mission = start();
    const { url, print } = member(mission.id);
    expect(url).not.toContain(LABEL);
    expect(parseJoinLink(url).usableUntil).toBe(NOW + 72 * 3600);
    const held = m.heldMissions()[0]!;
    expect(held.links.map((l) => l.print)).toEqual([print]);
    expect(JSON.stringify(held.links)).not.toContain(parseJoinLink(url).token);
  });

  it('allows one open mission per watch, and none without a watch', () => {
    start();
    expect(() => start()).toThrow(/already open/);
    storage.clearField('accruing', 'watch_secret');
    expect(() => m.startMission({ label: 'x', ends: NOW + DAY, holderNames: ['Heron'] }, NOW)).toThrow(/watch on this device/);
  });

  it('goes to the other holder sealed to the watch key, and opens nowhere else', () => {
    const mission = start();
    const text = m.exportForHolder(mission.id);
    expect(text).not.toContain(LABEL);
    m.forgetMission(mission.id);
    expect(m.importFromHolder(text).label).toBe(LABEL);
    storage.set('accruing', 'watch_secret', secretToHex(newSecretKey()));
    expect(() => m.importFromHolder(text)).toThrow(/another watch/);
  });

  it('hands the mission key and bundle references to whoever asks by id, and nothing for another id', async () => {
    const mission = start({ area: 'ab'.repeat(32) });
    const api = await import('./api');
    expect(api.getMissionKey(mission.id)).toHaveLength(32);
    expect(api.getMissionSubkey(mission.id, 'area')).toHaveLength(32);
    expect(api.getMissionBundle(mission.id)).toEqual({ area: 'ab'.repeat(32), map: null });
    expect(api.getMissionKey('cd'.repeat(16))).toBeNull();
    expect(api.currentMissionId()).toBe(mission.id);
  });
});

describe('the door and the roster', () => {
  it('holds a good link at the door until somebody lets them in', () => {
    const mission = start();
    const a = member(mission.id);
    signOn(a.pubkey, a.proof, NOW + 60);
    expect(roster.rosterOf(mission.id)[0]).toMatchObject({ pubkey: a.pubkey, mark: 'waiting' });
    expect(roster.onTeam(mission.id, a.pubkey)).toBe(false);
    expect(roster.letIn(mission.id, a.pubkey, 'Heron')).toBe(true);
    expect(roster.onTeam(mission.id, a.pubkey)).toBe(true);
  });

  it('lets in with HQ’s signed word, and with nobody else’s', () => {
    const mission = start();
    const a = member(mission.id);
    signOn(a.pubkey, a.proof, NOW + 60);
    expect(roster.letInWith(mission, makeAdmission(newSecretKey(), mission.watch, mission.id, a.pubkey))).toBeNull();
    expect(roster.letInWith(mission, makeAdmission(hqSecret, mission.watch, mission.id, a.pubkey))).toBe(a.pubkey);
    expect(roster.rosterOf(mission.id)[0]).toMatchObject({ mark: null, admittedBy: 'HQ' });
  });

  it('uses each link once: a second key with it is shown, and marked', () => {
    const mission = start();
    const a = member(mission.id);
    const stranger = publicKeyOf(newSecretKey());
    signOn(a.pubkey, a.proof, NOW + 60);
    signOn(stranger, a.proof, NOW + 120);
    expect(roster.rosterOf(mission.id).find((e) => e.pubkey === stranger)?.mark).toBe('link-used');
  });

  it('marks, and never hides, a sign-on with no link, a forged one, or one past its time', () => {
    const mission = start();
    const none = publicKeyOf(newSecretKey());
    signOn(none, undefined, NOW + 60);
    const forged = member(mission.id);
    signOn(forged.pubkey, { ...forged.proof, proof: 'ab'.repeat(64) }, NOW + 60);
    const late = member(mission.id);
    signOn(late.pubkey, late.proof, late.proof.usableUntil + 1);
    const marks = Object.fromEntries(roster.rosterOf(mission.id).map((e) => [e.pubkey, e.mark]));
    expect(marks).toEqual({ [none]: 'no-link', [forged.pubkey]: 'link-not-valid', [late.pubkey]: 'link-expired' });
  });

  it('keeps somebody let in on the team when they sign on again after their link’s time', () => {
    const mission = start();
    const a = member(mission.id);
    signOn(a.pubkey, a.proof, NOW + 60);
    roster.letIn(mission.id, a.pubkey, 'Heron');
    signOn(a.pubkey, a.proof, a.proof.usableUntil + DAY);
    expect(roster.onTeam(mission.id, a.pubkey)).toBe(true);
  });

  it('is checked statelessly, so a holder who made no link admits the same way', () => {
    const mission = start();
    const a = member(mission.id);
    m.updateMission(mission.id, {});
    // Another holder's device: the mission handed over, with none of this device's link prints.
    const text = m.exportForHolder(mission.id);
    store.clear();
    storage.set('accruing', 'secret', secretToHex(newSecretKey()));
    storage.set('accruing', 'watch_secret', secretToHex(watchSecret));
    const theirs = m.importFromHolder(text);
    signOn(a.pubkey, a.proof, NOW + 60);
    expect(roster.rosterOf(theirs.id)[0]?.mark).toBe('waiting');
  });
});

describe('the latest check-in, kept', () => {
  const fix = { lat: -40.123, lon: -130.456, precision_m: 500 };

  function onTeam() {
    const mission = start();
    const a = member(mission.id);
    signOn(a.pubkey, a.proof, NOW);
    roster.letIn(mission.id, a.pubkey, 'Heron');
    return { mission, a };
  }

  it('keeps one record per member, the newest, sealed so no coordinate is in the stored text', () => {
    const { mission, a } = onTeam();
    side.internalHeard('routine', a.pubkey, 'Kite', {}, NOW + 3600, { ...fix, at: NOW + 3500 });
    side.internalHeard('routine', a.pubkey, 'Kite', {}, NOW + 7200, null);
    const records = lastKnown.lastKnownOf(mission.id);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ checkedInAt: NOW + 7200, fixAt: NOW + 3500, fix });
    const raw = [...store.values()].join('');
    expect(raw).not.toContain('40.123');
    expect(raw).not.toContain('130.456');
  });

  it('takes a fix’s own time, never later than the signal it came in', () => {
    const { mission, a } = onTeam();
    side.internalHeard('routine', a.pubkey, 'Kite', {}, NOW + 600, { ...fix, at: NOW + 9999 });
    expect(lastKnown.lastKnownOf(mission.id)[0]?.fixAt).toBe(NOW + 600);
  });

  it('marks a fix stale past one check-in interval, and unknown when there is none', () => {
    const { mission, a } = onTeam();
    side.internalHeard('position', a.pubkey, 'Kite', {}, NOW, fix);
    const r = lastKnown.lastKnownOf(mission.id)[0]!;
    expect(lastKnown.fixState(r, NOW + 3599, 3600)).toBe('fresh');
    expect(lastKnown.fixState(r, NOW + 3601, 3600)).toBe('stale');
    expect(lastKnown.fixState({ fix: null, fixAt: null }, NOW, 3600)).toBe('unknown');
  });

  it('keeps the last fix, marked, once they stop sharing', () => {
    const { mission, a } = onTeam();
    side.internalHeard('routine', a.pubkey, 'Kite', {}, NOW + 60, fix);
    signOn(a.pubkey, a.proof, NOW + 120, { share_position: false });
    expect(lastKnown.lastKnownOf(mission.id)[0]).toMatchObject({ fix, stoppedSharingAt: NOW + 120 });
  });

  it('keeps nothing for a key that is not on the roster, nor for one removed', () => {
    const { mission, a } = onTeam();
    const stranger = publicKeyOf(newSecretKey());
    signOn(stranger, undefined, NOW + 60);
    side.internalHeard('routine', stranger, 'Rook', {}, NOW + 120, fix);
    expect(lastKnown.lastKnownOf(mission.id).map((r) => r.member)).toEqual([a.pubkey]);
    roster.removeMember(mission.id, a.pubkey);
    side.internalHeard('routine', a.pubkey, 'Kite', {}, NOW + 180, fix);
    expect(lastKnown.lastKnownOf(mission.id)).toEqual([]);
  });

  it('is gone with a panic wipe', async () => {
    const { mission, a } = onTeam();
    side.internalHeard('routine', a.pubkey, 'Kite', {}, NOW + 60, fix);
    storage.panicWipe();
    expect(lastKnown.lastKnownOf(mission.id)).toEqual([]);
    expect(m.heldMissions()).toEqual([]);
  });

  it('is deleted once the mission has been closed for its keeping, and not before', () => {
    const { mission, a } = onTeam();
    side.internalHeard('routine', a.pubkey, 'Kite', {}, NOW + 60, fix);
    m.closeMission(mission.id, NOW + DAY);
    expect(m.internalActive()).toBe(false);
    expect(m.purgeExpired(NOW + DAY + 7 * DAY - 1)).toBe(0);
    expect(lastKnown.lastKnownOf(mission.id)).toHaveLength(1);
    expect(m.purgeExpired(NOW + DAY + 7 * DAY)).toBe(1);
    expect(lastKnown.lastKnownOf(mission.id)).toEqual([]);
    expect(roster.rosterOf(mission.id)).toEqual([]);
    expect([...store.values()].join('')).not.toContain(mission.id);
  });

  /*
   * A sign-on restated by the phone itself, when the watch changed hands or a holder's board reloaded: it
   * moved the last check-in to the moment it arrived, and the panel read somebody 95 minutes past their
   * check-in as checked in seconds ago (tutorial capture, 2026-12-15). Heard, never a check-in [invariant 3].
   */
  describe('a sign-on the phone restated by itself (2026-12)', () => {
    const restate = (from: string, said: number, extra: Record<string, unknown> = {}) =>
      signOn(from, undefined, said, { restated: true, ...extra });

    it('leaves the last check-in where it was when it carries that same one, and counts as heard', () => {
      const { mission, a } = onTeam();
      side.internalHeard('routine', a.pubkey, 'Kite', {}, NOW + 600, null);
      restate(a.pubkey, NOW + 6300, { checked_in_at: NOW + 600 });
      expect(lastKnown.lastKnownOf(mission.id)[0]).toMatchObject({ checkedInAt: NOW + 600, heardAt: NOW + 6300 });
    });

    it('never reads as a check-in without the phone’s record of the last one', () => {
      const { mission, a } = onTeam();
      restate(a.pubkey, NOW + 6300);
      expect(lastKnown.lastKnownOf(mission.id)[0]).toMatchObject({ checkedInAt: NOW, heardAt: NOW + 6300 });
      // On a laptop that has nothing of them yet, the last check-in stays unknown.
      lastKnown.forgetLastKnown(mission.id, a.pubkey);
      restate(a.pubkey, NOW + 6400);
      expect(lastKnown.lastKnownOf(mission.id)[0]).toMatchObject({ checkedInAt: null, heardAt: NOW + 6400 });
    });

    it('takes the phone’s record where it is newer than this laptop’s', () => {
      const { mission, a } = onTeam();
      lastKnown.forgetLastKnown(mission.id, a.pubkey);
      restate(a.pubkey, NOW + 6300, { checked_in_at: NOW + 600 });
      expect(lastKnown.lastKnownOf(mission.id)[0]?.checkedInAt).toBe(NOW + 600);
      // An older one arriving later does not move it back.
      restate(a.pubkey, NOW + 6400, { checked_in_at: NOW + 300 });
      expect(lastKnown.lastKnownOf(mission.id)[0]?.checkedInAt).toBe(NOW + 600);
    });

    it('never reads the phone’s record later than the message that carried it', () => {
      const { mission, a } = onTeam();
      restate(a.pubkey, NOW + 6300, { checked_in_at: NOW + 99_999 });
      expect(lastKnown.lastKnownOf(mission.id)[0]?.checkedInAt).toBe(NOW + 6300);
    });

    it('a sign-on with neither word, pressed or from an older build, still counts, as before', () => {
      const { mission, a } = onTeam();
      restate(a.pubkey, NOW + 6300, { checked_in_at: NOW });
      signOn(a.pubkey, a.proof, NOW + 6400);
      expect(lastKnown.lastKnownOf(mission.id)[0]?.checkedInAt).toBe(NOW + 6400);
      // A word that is not the restate's own reads as no word at all.
      signOn(a.pubkey, a.proof, NOW + 6500, { restated: 'yes', checked_in_at: NOW });
      expect(lastKnown.lastKnownOf(mission.id)[0]?.checkedInAt).toBe(NOW + 6500);
    });
  });

  /*
   * A check-in pressed with no signal and sent once there is some, signed when it went and carrying when
   * it was pressed (the field bench, 2026-12): the panel, and Raise's words from it, count it from the
   * press, never from when it got out.
   */
  describe('a check-in held with no signal, sent once there is some (2026-12)', () => {
    it('is the last check-in from when it was pressed, and heard when it went', () => {
      const { mission, a } = onTeam();
      side.internalHeard('routine', a.pubkey, 'Kite', { checked_in_at: NOW + 3300 }, NOW + 3600, null);
      expect(lastKnown.lastKnownOf(mission.id)[0]).toMatchObject({ checkedInAt: NOW + 3300, heardAt: NOW + 3600 });
    });

    it('dates its fix no later than the press', () => {
      const { mission, a } = onTeam();
      side.internalHeard('routine', a.pubkey, 'Kite', { checked_in_at: NOW + 3300 }, NOW + 3600, fix);
      expect(lastKnown.lastKnownOf(mission.id)[0]).toMatchObject({ fix, fixAt: NOW + 3300 });
    });

    it('never reads the press later than the message, nor moves the last check-in back', () => {
      const { mission, a } = onTeam();
      side.internalHeard('routine', a.pubkey, 'Kite', { checked_in_at: NOW + 99_999 }, NOW + 3600, null);
      expect(lastKnown.lastKnownOf(mission.id)[0]?.checkedInAt).toBe(NOW + 3600);
      side.internalHeard('routine', a.pubkey, 'Kite', { checked_in_at: NOW + 600 }, NOW + 4000, null);
      expect(lastKnown.lastKnownOf(mission.id)[0]?.checkedInAt).toBe(NOW + 3600);
    });

    it('one from a phone on an older build, or with a word that is not a time, reads as before', () => {
      const { mission, a } = onTeam();
      side.internalHeard('routine', a.pubkey, 'Kite', {}, NOW + 3600, null);
      expect(lastKnown.lastKnownOf(mission.id)[0]?.checkedInAt).toBe(NOW + 3600);
      side.internalHeard('routine', a.pubkey, 'Kite', { checked_in_at: 'earlier' }, NOW + 4000, null);
      expect(lastKnown.lastKnownOf(mission.id)[0]?.checkedInAt).toBe(NOW + 4000);
    });
  });

  it('stops noting anything once the mission is closed', () => {
    const { mission, a } = onTeam();
    m.closeMission(mission.id, NOW + 10);
    side.internalHeard('routine', a.pubkey, 'Kite', {}, NOW + 60, fix);
    expect(lastKnown.lastKnownOf(mission.id)[0]?.fix ?? null).toBeNull();
  });
});

describe('Raise', () => {
  it('prepares words for on-call with every age, and a hand-off only the liaison opens', () => {
    const mission = start();
    const a = member(mission.id);
    signOn(a.pubkey, a.proof, NOW);
    roster.letIn(mission.id, a.pubkey, 'Heron');
    side.internalHeard('routine', a.pubkey, 'Kite', {}, NOW + 60, { lat: -40.1, lon: -130.4, precision_m: 500 });
    const r = lastKnown.lastKnownOf(mission.id)[0]!;
    const later = NOW + 3 * 3600;
    const text = raise.raiseText(mission, r, 'Heron', later);
    expect(text).toMatch(/Last check-in: .*\(3 h ago\)/);
    expect(text).toMatch(/within about 500 m/);
    expect(text).toMatch(/STALE, call first/);
    expect(text).not.toContain(LABEL);
    const handOff = raise.raiseHandOff(mission, r, holderSecret, 'Heron', later)!;
    expect(handOff).not.toContain('Kite');
    const opened = openHandOff(handOff, liaisonSecret);
    expect(opened.holder).toBe(holder);
    expect(opened.handOff).toMatchObject({ visibility: 'liaison', member: { callsign: 'Kite' }, checkedInAt: NOW + 60 });
    expect(JSON.stringify(opened.handOff)).not.toContain(LABEL);
  });

  it('is reached by nothing but a person: no module calls it on a timer or from the board', () => {
    const sources = import.meta.glob(['../**/*.ts', '../../../routes/**/*.svelte', '../../components/**/*.svelte'], {
      eager: true,
      query: '?raw',
      import: 'default'
    }) as Record<string, string>;
    const callers = Object.entries(sources)
      .filter(([path, src]) => !path.includes('.test.') && !/(^|\/)raise\.ts$/.test(path) && /raiseText|raiseHandOff/.test(src))
      .map(([path]) => path);
    // Only a screen, behind a button.
    expect(callers.filter((p) => !p.endsWith('.svelte'))).toEqual([]);
    for (const [path, src] of Object.entries(sources)) {
      if (!callers.includes(path)) continue;
      expect(src, path).not.toMatch(/setInterval\([^)]*raise|setTimeout\([^)]*raise/i);
    }
  });

  it('shows the same code at the door as the member’s phone does', () => {
    const mission = start();
    const a = member(mission.id);
    expect(joinCode(mission.id, a.pubkey)).toMatch(/^[0-9a-f]{4} [0-9a-f]{4}$/);
  });
});

describe('spot reports on the watch', () => {
  it('keeps an internal one with the board, and refuses any other', () => {
    start();
    const from = publicKeyOf(newSecretKey());
    side.internalHeard('spot', from, 'Kite', { visibility: 'internal', tags: ['road closed'], seen_at: NOW }, NOW, null);
    side.internalHeard('spot', from, 'Kite', { visibility: 'public', tags: ['road closed'], seen_at: NOW }, NOW, null);
    side.internalHeard('spot', from, 'Kite', { visibility: 'internal', tags: ['somebody seen'], seen_at: NOW }, NOW, null);
    expect(side.spotsHeard(NOW).map((s) => s.spot.tags)).toEqual([['road closed']]);
    expect([...store.values()].join('')).not.toContain('road closed');
  });
});

describe('turning somebody away at the door', () => {
  it('closes their link: whoever uses it next is shown, marked, and not at the door', () => {
    const mission = start();
    const a = member(mission.id);
    const stranger = publicKeyOf(newSecretKey());
    signOn(stranger, a.proof, NOW + 60);
    roster.removeMember(mission.id, stranger);
    signOn(a.pubkey, a.proof, NOW + 120);
    expect(roster.rosterOf(mission.id).find((e) => e.pubkey === a.pubkey)?.mark).toBe('link-used');
  });
});

describe('a change of shift', () => {
  it('carries the roster and the latest check-ins across, sealed, marked as from the handover', async () => {
    const handover = await import('./handover');
    const mission = start();
    const a = member(mission.id);
    signOn(a.pubkey, a.proof, NOW);
    roster.letIn(mission.id, a.pubkey, 'Heron');
    side.internalHeard('routine', a.pubkey, 'Kite', {}, NOW + 60, { lat: -40.1, lon: -130.4, precision_m: 500 });
    const text = handover.handOverText(mission.id);
    expect(text).not.toContain(LABEL);
    expect(text).not.toContain('Kite');
    // The incoming laptop: same watch key, its own identity, nothing heard yet.
    store.clear();
    storage.set('accruing', 'secret', secretToHex(newSecretKey()));
    storage.set('accruing', 'watch_secret', secretToHex(watchSecret));
    const theirs = handover.takeOver(text);
    expect(roster.onTeam(theirs.id, a.pubkey)).toBe(true);
    expect(lastKnown.lastKnownOf(theirs.id)[0]).toMatchObject({ checkedInAt: NOW + 60, viaHandover: true });
    side.internalHeard('routine', a.pubkey, 'Kite', {}, NOW + 3600, null);
    expect(lastKnown.lastKnownOf(theirs.id)[0]).toMatchObject({ checkedInAt: NOW + 3600, viaHandover: false });
  });
});

/*
 * Out or home, and when they are due back, kept with each member's latest (the field bench, 2026-12): what
 * a board that has just opened needs to show a member who is out and silent, and nobody who went home.
 */
describe('out or home, kept with the latest check-in', () => {
  function onTeam() {
    const mission = start({ cadence: 30, grace: 15 });
    const a = member(mission.id);
    signOn(a.pubkey, a.proof, NOW, { expected_duration: 6 * 3600 });
    roster.letIn(mission.id, a.pubkey, 'Heron');
    return { mission, a, record: () => lastKnown.lastKnownOf(mission.id).find((r) => r.member === a.pubkey)! };
  }

  it('keeps the latest sign-on and stand-down by when each was said, whichever arrives first', () => {
    const { a, record } = onTeam();
    expect(record()).toMatchObject({ signedOnAt: NOW, expectedUntil: NOW + 6 * 3600 });
    expect(record().stoodDownAt ?? null).toBeNull();
    side.internalHeard('stood-down', a.pubkey, 'Kite', {}, NOW + 600, null);
    expect(record()).toMatchObject({ signedOnAt: NOW, stoodDownAt: NOW + 600 });
    // An older stand-down handed over late moves nothing back.
    side.internalHeard('stood-down', a.pubkey, 'Kite', {}, NOW + 300, null);
    expect(record().stoodDownAt).toBe(NOW + 600);
    signOn(a.pubkey, a.proof, NOW + 900, { expected_duration: 3600 });
    expect(record()).toMatchObject({ signedOnAt: NOW + 900, stoodDownAt: NOW + 600, expectedUntil: NOW + 900 + 3600 });
  });

  it('takes the time a restate gives to be back, never later than what is left, nor than this record has it', () => {
    const { a, record } = onTeam();
    signOn(a.pubkey, a.proof, NOW + 600, { restated: true, expected_duration: 0, expected_until: NOW + 7 * 3600 });
    expect(record().expectedUntil).toBe(NOW + 600);
    signOn(a.pubkey, a.proof, NOW + 900, { restated: true, expected_duration: 3600 });
    expect(record().expectedUntil).toBe(NOW + 600);
  });

  it('goes across at a change of shift with the rest of the record', async () => {
    const handover = await import('./handover');
    const { mission, a } = onTeam();
    side.internalHeard('stood-down', a.pubkey, 'Kite', {}, NOW + 600, null);
    const text = handover.handOverText(mission.id);
    store.clear();
    storage.set('accruing', 'secret', secretToHex(newSecretKey()));
    storage.set('accruing', 'watch_secret', secretToHex(watchSecret));
    const theirs = handover.takeOver(text);
    expect(lastKnown.lastKnownOf(theirs.id)[0]).toMatchObject({ signedOnAt: NOW, stoodDownAt: NOW + 600, viaHandover: true });
  });

  it('is what the board reads for the open team: its grace, who is on it, and a row for each who is out', () => {
    const { mission, a } = onTeam();
    const b = member(mission.id);
    signOn(b.pubkey, b.proof, NOW + 60, { expected_duration: 3600 });
    roster.letIn(mission.id, b.pubkey, 'Heron');
    side.internalHeard('stood-down', b.pubkey, 'Kite', {}, NOW + 120, null);
    const stranger = publicKeyOf(newSecretKey());
    signOn(stranger, undefined, NOW + 60);
    const team = side.teamOnBoard()!;
    expect(team.lifetimes.overdueGrace).toBe(15 * 60);
    expect([...team.members].sort()).toEqual([a.pubkey, b.pubkey].sort());
    // b went home; the stranger is heard, marked, and nothing of theirs is kept.
    expect(team.kept.map((r) => r.operator)).toEqual([a.pubkey]);
    expect(team.kept[0]).toMatchObject({ routine_interval: 1800, routine_due: NOW + 1800, last_contact: NOW, expected_until: NOW + 6 * 3600, status: 'active' });
    m.closeMission(mission.id, NOW + 200);
    expect(side.teamOnBoard()).toBeNull();
  });

  it('shows no fix on the board once they stopped sharing it, though the team keeps it, marked', () => {
    const { mission, a } = onTeam();
    side.internalHeard('routine', a.pubkey, 'Kite', {}, NOW + 60, { lat: -40.1, lon: -130.4, precision_m: 500 });
    expect(side.teamOnBoard()!.kept[0]).toMatchObject({ position: { lat: -40.1 }, position_at: NOW + 60 });
    signOn(a.pubkey, a.proof, NOW + 120, { restated: true, share_position: false });
    expect(lastKnown.lastKnownOf(mission.id)[0]?.stoppedSharingAt).toBe(NOW + 120);
    expect(side.teamOnBoard()!.kept[0]).toMatchObject({ position: null, position_at: null });
  });
});

/*
 * A later copy of the team, taken on a laptop where it is already open (the field bench, 2026-12): a
 * holder who took the team early takes each handover after it the same way.
 */
describe('a later handover, with the team open here', () => {
  it('folds in who the other holder let in and the newer check-ins, and starts no second team', async () => {
    const handover = await import('./handover');
    const mission = start();
    const early = handover.handOverText(mission.id);
    const a = member(mission.id);
    signOn(a.pubkey, a.proof, NOW + 60);
    roster.letIn(mission.id, a.pubkey, 'Heron');
    side.internalHeard('routine', a.pubkey, 'Kite', {}, NOW + 600, null);
    const later = handover.handOverText(mission.id);

    // The incoming laptop took the early copy, and heard the member at the door itself.
    store.clear();
    storage.set('accruing', 'secret', secretToHex(newSecretKey()));
    storage.set('accruing', 'watch_secret', secretToHex(watchSecret));
    handover.takeOver(early);
    signOn(a.pubkey, a.proof, NOW + 60);
    expect(roster.rosterOf(mission.id).find((e) => e.pubkey === a.pubkey)?.mark).toBe('waiting');

    handover.takeOver(later);
    expect(roster.rosterOf(mission.id).find((e) => e.pubkey === a.pubkey)).toMatchObject({ mark: null, admittedBy: 'Heron' });
    expect(lastKnown.lastKnownOf(mission.id)[0]?.checkedInAt).toBe(NOW + 600);
    expect(m.heldMissions()).toHaveLength(1);
    expect(m.openMission()?.id).toBe(mission.id);
  });

  it('refuses another team’s copy while one is open here', async () => {
    const handover = await import('./handover');
    const first = start();
    m.closeMission(first.id, NOW + 1);
    const other = start({ label: 'another' });
    const theirs = handover.handOverText(other.id);
    m.forgetMission(other.id);
    // This laptop's own team is open again; the copy is of a team that is not it.
    store.clear();
    storage.set('accruing', 'secret', secretToHex(holderSecret));
    storage.set('accruing', 'watch_secret', secretToHex(watchSecret));
    const mine = start({ label: 'mine' });
    expect(() => handover.takeOver(theirs)).toThrow(/Another private team is open/);
    expect(m.heldMissions().map((x) => x.id)).toEqual([mine.id]);
    m.closeMission(mine.id, NOW + 2);
    expect(handover.takeOver(theirs).id).toBe(other.id);
  });
});
