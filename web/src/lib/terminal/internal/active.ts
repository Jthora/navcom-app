/**
 * Whether this device is inside an internal mission now: joined to one as a member, or holding an
 * open one. While it is, the send guard refuses every public event [`guard.ts`].
 *
 * Read from storage each time rather than remembered, so a wipe, a leave or a close in another tab is
 * true here at once. Storage that will not read is not a mission.
 *
 * **Storage alone, and nothing of core.** The guard asks this on every publish, so every page that can
 * publish loads it, the public roster included; reaching it through `mission.ts` put core's mission
 * modules back on the roster's first paint [boundaries.test.ts]. The two names are `mission.ts`'s own.
 */
import { get } from '../storage';

const HELD = 'internal_held';
const JOINED = 'internal_joined';

export function internalActive(): boolean {
  try {
    const joined = get<{ visibility?: unknown }>('wipeable', JOINED);
    if (joined && typeof joined === 'object' && joined.visibility === 'internal') return true;
    const held = get<Record<string, { closedAt?: number } | null>>('wipeable', HELD);
    return !!held && typeof held === 'object' && Object.values(held).some((m) => !!m && m.closedAt === undefined);
  } catch {
    return false;
  }
}
