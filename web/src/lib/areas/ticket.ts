/**
 * What a join link hands this phone for a mission area: its name, its key, and where its ciphertext is.
 *
 * **The join link is not this module's** (the join screen's, `routes/terminal/join/`). This is the
 * interface it hands over through: the join screen reads its fragment, checks its signature, removes
 * it from the address bar and history, and calls `arrive` [`store.ts`] with a ticket. Three fields, so
 * the QR code stays easy to scan:
 *
 * | field | in the link | |
 * |---|---|---|
 * | `id` | `a` | SHA-256 of the sealed area, hex: its name, and the check that it is the one meant |
 * | `key` | `ak` | base64url, 32 bytes. In the fragment only, which no browser sends anywhere |
 * | `from` | `au` | https, an address that names nothing; absent when the join hands over the bytes |
 *
 * Everything else, the area's map pack included, travels sealed inside the area [mission-area.spec.md
 * §5], so the link never carries a box, a place or a second key.
 */
import { isHttpsLink } from '@navcom/core/areas';

export interface AreaTicket {
  id: string;
  key: string;
  from?: string;
}

const ID = /^[0-9a-f]{64}$/;
const KEY = /^[A-Za-z0-9_-]{43}$/;

/** A ticket that could open an area, or null: checked here so a mistyped link says so before any fetch. */
export function checkedTicket(t: unknown): AreaTicket | null {
  if (typeof t !== 'object' || t === null) return null;
  const { id, key, from } = t as Record<string, unknown>;
  if (typeof id !== 'string' || !ID.test(id) || typeof key !== 'string' || !KEY.test(key)) return null;
  if (from !== undefined && !isHttpsLink(from)) return null;
  return from === undefined ? { id, key } : { id, key, from: from as string };
}

/** The ticket's fields, read from a join link's fragment parameters under the names in the table above. */
export function ticketFromParams(params: URLSearchParams): AreaTicket | null {
  const id = params.get('a');
  const key = params.get('ak');
  const from = params.get('au');
  if (id === null || key === null) return null;
  return checkedTicket(from === null ? { id, key } : { id, key, from });
}
