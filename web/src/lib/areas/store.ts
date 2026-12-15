/**
 * The mission area on this phone: kept in the Wipeable tier, drawn only here, and gone on a panic wipe
 * [invariant 5; mission-area.spec.md §4].
 *
 * Kept under `navcom.wipeable.area`, which a panic wipe destroys by its name without anybody having to
 * remember it [`storage.ts` `destroy`]. The area's map pack is kept as ciphertext whose key is in that
 * same key, so the wipe leaves it unreadable at once; the pack itself is deleted by the wipe screen, by
 * a watcher here when this module is loaded, and by `sweep` wherever it is found with no area beside it
 * [`pack.ts` `PackStore`].
 *
 * Nothing here is ever sent anywhere. The only requests are the two fetches the area names: its own
 * ciphertext, if the join gave an address, and its map pack. Both go to addresses that name nothing.
 */
import { openArea, readArea, type AreaRead, type MissionArea } from '@navcom/core/areas';
import { generation, onWipe } from '$lib/terminal/storage';
import { checkedTicket, type AreaTicket } from './ticket';
import { fetchPack, forgetPacks, packStore, PackSource, type PackOutcome, type PackProgress } from './pack';

export const AREA_KEY = 'navcom.wipeable.area';

export interface KeptArea {
  area: MissionArea;
  /** When this phone kept it, ms. */
  kept: number;
  /** The ticket it arrived with, so the same join opened twice is recognised. */
  id: string;
}

export type PackState =
  | { state: 'none' }
  | { state: 'fetching'; done: number; total: number }
  | { state: 'saved'; built: string }
  | { state: 'failed'; why: PackOutcome };

type Watcher = (area: (KeptArea & { expired: boolean }) | null, pack: PackState) => void;
const watchers = new Set<Watcher>();
let packState: PackState = { state: 'none' };

function tell(): void {
  const kept = keptArea();
  for (const w of watchers) {
    try {
      w(kept, packState);
    } catch (err) {
      console.error('[areas] a watcher threw:', err);
    }
  }
}

/** Subscribes to the area and its pack arriving, changing or going. Told once at once. Returns the unsubscribe. */
export function watchArea(fn: Watcher): () => void {
  watchers.add(fn);
  fn(keptArea(), packState);
  return () => watchers.delete(fn);
}

/** The area this phone holds, read again each time so a wipe in another tab is never drawn. */
export function keptArea(now = Date.now()): (KeptArea & { expired: boolean }) | null {
  if (typeof localStorage === 'undefined') return null;
  const raw = localStorage.getItem(AREA_KEY);
  if (raw === null) return null;
  try {
    const kept = JSON.parse(raw) as { area: unknown; kept: number; id: string };
    // Read again on the way out, as on the way in: storage is not a place this phone trusts more than a relay.
    const read = readArea(kept.area, now);
    if (!read.ok) return null;
    return { area: read.area, kept: kept.kept, id: kept.id, expired: read.expired };
  } catch {
    return null;
  }
}

function keep(area: MissionArea, id: string, since: number): boolean {
  if (since !== generation('wipeable')) return false;
  try {
    localStorage.setItem(AREA_KEY, JSON.stringify({ area, kept: Date.now(), id }));
    return true;
  } catch {
    return false;
  }
}

export type Arrived = { ok: true; area: MissionArea; expired: boolean } | { ok: false; why: string };

/**
 * The join's hand-over: opens the area the ticket names, keeps it, and starts its map pack in the
 * background. `sealed` is the area's ciphertext when the join already has it (from a relay, say);
 * otherwise it is fetched from the ticket's address, with no credentials and no referrer.
 */
export async function arrive(ticket: AreaTicket, sealed?: Uint8Array, now = Date.now()): Promise<Arrived> {
  const t = checkedTicket(ticket);
  if (!t) return { ok: false, why: 'the link does not carry a whole area' };
  const since = generation('wipeable');
  let bytes = sealed;
  if (!bytes) {
    if (!t.from) return { ok: false, why: 'the link does not say where the area is' };
    try {
      const res = await fetch(t.from, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!res.ok) return { ok: false, why: 'the area could not be fetched; try again with signal' };
      bytes = new Uint8Array(await res.arrayBuffer());
    } catch {
      return { ok: false, why: 'the area could not be fetched; try again with signal' };
    }
  }
  const read: AreaRead = await openArea(bytes, t.key, { id: t.id, now });
  if (!read.ok) return read;
  const previous = keptArea(now);
  if (!keep(read.area, t.id, since)) return { ok: false, why: 'not kept: this phone was wiped meanwhile, or is out of room' };
  // A new area's pack is a new pack: the old one goes, so two teams' maps never sit side by side.
  if (previous && previous.area.area.pack?.from !== read.area.area.pack?.from) await forgetPacks();
  packState = { state: 'none' };
  tell();
  void fetchAreaPack();
  return { ok: true, area: read.area, expired: read.expired };
}

let fetching: Promise<PackOutcome> | null = null;

/**
 * Fetches the kept area's pack, if it names one and it is not already whole, and what the map draws
 * with, so the first time the map is opened can be with no signal. One at a time; safe to call again,
 * which is how a cut download resumes.
 */
export function fetchAreaPack(): Promise<PackOutcome> {
  if (fetching) return fetching;
  const kept = keptArea();
  const pack = kept?.area.area.pack;
  if (!kept || !pack) return Promise.resolve('refused');
  const since = generation('wipeable');
  const still = () => since === generation('wipeable') && keptArea()?.id === kept.id;
  fetching = (async () => {
    void keepMapAssets();
    const outcome = await fetchPack(pack, {
      stillWanted: still,
      onProgress: (p: PackProgress) => {
        if (!still()) return;
        packState = { state: 'fetching', ...p };
        tell();
      }
    });
    if (!still()) {
      await forgetPacks();
      return 'stopped' as const;
    }
    packState = outcome === 'saved' ? { state: 'saved', built: pack.built } : { state: 'failed', why: outcome };
    tell();
    return outcome;
  })().finally(() => {
    fetching = null;
  });
  return fetching;
}

/** The kept area's pack, ready to draw from, or null while it is not whole. */
export async function areaPackSource(): Promise<PackSource | null> {
  const pack = keptArea()?.area.area.pack;
  return pack ? PackSource.open(pack) : null;
}

/** Reads how far the pack has come, without fetching anything. */
export async function readPackState(): Promise<PackState> {
  const pack = keptArea()?.area.area.pack;
  if (!pack) packState = { state: 'none' };
  else if (fetching) return packState;
  else packState = (await PackSource.open(pack)) ? { state: 'saved', built: pack.built } : packState.state === 'failed' ? packState : { state: 'none' };
  tell();
  return packState;
}

/**
 * The glyphs and sprites the map's labels are drawn with, every range, and the engine: fetched once so
 * the service worker keeps them [`service-worker.ts` keepMapAssets], and the area's names draw with no
 * signal the first time the map is opened.
 */
export const MAP_ASSETS: readonly string[] = [
  ...['noto-sans-regular', 'noto-sans-medium', 'noto-sans-italic'].flatMap((stack) =>
    ['0-255', '256-511', '512-767', '1024-1279', '8192-8447'].map((range) => `/map/fonts/${stack}/${range}.pbf`)
  ),
  '/map/sprites/v4/grayscale.json',
  '/map/sprites/v4/grayscale.png',
  '/map/sprites/v4/grayscale@2x.json',
  '/map/sprites/v4/grayscale@2x.png'
];

async function keepMapAssets(): Promise<void> {
  try {
    await Promise.all(MAP_ASSETS.map((path) => fetch(path).catch(() => undefined)));
    const { preload } = await import('$lib/grid/layers/streets');
    await preload();
  } catch {
    // The map asks again when it is opened; nothing here may stop the pack.
  }
}

/** Removes the area and its pack from this phone. The wipe screen calls it; so does leaving the team. */
export async function forgetArea(): Promise<void> {
  try {
    localStorage.removeItem(AREA_KEY);
  } catch {
    /* nothing to remove */
  }
  packState = { state: 'none' };
  await forgetPacks();
  tell();
}

/**
 * A pack with no area beside it is a pack somebody wiped: its key went with the area, so it is noise,
 * and it goes. Run wherever this module is loaded, so a wipe in a tab that never loaded it is still
 * finished the next time the map opens.
 */
export async function sweep(): Promise<void> {
  if (keptArea() === null && (await packStore().any())) await forgetPacks();
}

if (typeof window !== 'undefined') {
  onWipe(() => {
    packState = { state: 'none' };
    void forgetPacks().then(tell);
  });
}
