/**
 * Sealed carriage for a mission area and its map pack.
 *
 * **The area** is encrypted whole with a random 256-bit key (AES-256-GCM, WebCrypto, so no new
 * dependency) and named by the SHA-256 of its ciphertext. Whatever holds the ciphertext, a relay or a
 * file host, holds an opaque blob of some size. The key travels only in the join link's fragment, which
 * no browser sends to any server.
 *
 * **The pack**, the area's street map for use without signal, is sealed in fixed chunks of 1 MiB, each
 * on its own, so a phone can:
 * - resume a cut download at the last whole chunk;
 * - keep it as ciphertext and decrypt only the chunk a tile is in, when it is drawn, so 30 MB never
 *   sits in memory and a panic wipe that removes the key leaves nothing readable behind.
 *
 * A pack key is fresh for every pack and never reused, so each chunk's nonce can be its index. The
 * chunk's index and the pack's chunk count are bound into each chunk as associated data, so a chunk
 * cannot be moved, repeated or cut off the end without failing to open.
 */

import { AREA_FORMAT, readArea, type AreaRead } from './format.js';

/** The few WebCrypto calls used here, typed locally: core's `lib` is ES2022 with no DOM. */
interface Subtle {
  importKey(format: 'raw', key: Uint8Array, alg: { name: 'AES-GCM' }, extractable: false, uses: ['encrypt', 'decrypt']): Promise<unknown>;
  encrypt(alg: { name: 'AES-GCM'; iv: Uint8Array; additionalData: Uint8Array }, key: unknown, data: Uint8Array): Promise<ArrayBuffer>;
  decrypt(alg: { name: 'AES-GCM'; iv: Uint8Array; additionalData: Uint8Array }, key: unknown, data: Uint8Array): Promise<ArrayBuffer>;
  digest(alg: 'SHA-256', data: Uint8Array): Promise<ArrayBuffer>;
}
interface WebCrypto {
  subtle: Subtle;
  getRandomValues<T extends Uint8Array>(a: T): T;
}
const webcrypto = (): WebCrypto => {
  const c = (globalThis as unknown as { crypto?: WebCrypto }).crypto;
  if (!c?.subtle) throw new Error('WebCrypto is not available here');
  return c;
};

/** A sealed area's or pack's key, as the join link and the area carry it. */
export type SealKey = string;

export const PACK_FORMAT = 'ein-pack/0.1';
/** Plaintext bytes in each chunk but the last. */
export const PACK_CHUNK = 1 << 20;
/** AES-GCM's tag, added to each chunk. */
export const GCM_TAG = 16;
/** Keep a sealed area to a few tens of kilobytes in practice; refuse anything absurd. */
export const AREA_MAX_SEALED = 1024 * 1024;

const utf8 = new TextEncoder();
const AREA_AAD = utf8.encode(AREA_FORMAT);

export function toBase64url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64url(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error('not base64url');
  const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

/** SHA-256 of `bytes`, hex: what names a sealed area. */
export async function digestHex(bytes: Uint8Array): Promise<string> {
  return hex(await webcrypto().subtle.digest('SHA-256', bytes));
}

/** A fresh 256-bit key, base64url. */
export function newSealKey(): SealKey {
  return toBase64url(webcrypto().getRandomValues(new Uint8Array(32)));
}

/** A key, opened for AES-GCM once and kept as WebCrypto's own object, not extractable. */
export type OpenKey = { readonly aes: unknown };

export async function openKey(key: SealKey): Promise<OpenKey> {
  const raw = fromBase64url(key);
  if (raw.length !== 32) throw new Error('a seal key is 32 bytes');
  return { aes: await webcrypto().subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']) };
}

export interface SealedArea {
  /** SHA-256 of `sealed`, hex: its name wherever it is kept. */
  id: string;
  /** 12-byte nonce, then the ciphertext and its tag. */
  sealed: Uint8Array;
  key: SealKey;
}

/** Seals an area that reads, and refuses one that does not: nothing unreadable is ever handed out. */
export async function sealArea(area: unknown, key: SealKey = newSealKey()): Promise<SealedArea> {
  const read = readArea(area);
  if (!read.ok) throw new Error(`not sealed: ${read.why}`);
  const iv = webcrypto().getRandomValues(new Uint8Array(12));
  const k = await openKey(key);
  const ct = new Uint8Array(await webcrypto().subtle.encrypt({ name: 'AES-GCM', iv, additionalData: AREA_AAD }, k.aes, utf8.encode(JSON.stringify(read.area))));
  const sealed = new Uint8Array(iv.length + ct.length);
  sealed.set(iv, 0);
  sealed.set(ct, iv.length);
  if (sealed.length > AREA_MAX_SEALED) throw new Error(`not sealed: over ${AREA_MAX_SEALED} bytes`);
  return { id: await digestHex(sealed), sealed, key };
}

/**
 * Opens a sealed area and reads it. Says why when it cannot: a different digest than the link named,
 * the wrong key, a damaged blob, or an area the reader refuses.
 */
export async function openArea(sealed: Uint8Array, key: SealKey, opts: { id?: string; now?: number } = {}): Promise<AreaRead> {
  if (sealed.length < 12 + GCM_TAG || sealed.length > AREA_MAX_SEALED) return { ok: false, why: 'not a sealed area' };
  if (opts.id !== undefined && (await digestHex(sealed)) !== opts.id) return { ok: false, why: 'not the area the link names' };
  let plain: ArrayBuffer;
  try {
    const k = await openKey(key);
    plain = await webcrypto().subtle.decrypt({ name: 'AES-GCM', iv: sealed.subarray(0, 12), additionalData: AREA_AAD }, k.aes, sealed.subarray(12));
  } catch {
    return { ok: false, why: 'it would not open with this key' };
  }
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(plain));
  } catch {
    return { ok: false, why: 'it opened, and is not an area' };
  }
  return readArea(json, opts.now);
}

/** Where each chunk of a sealed pack sits, from the sealed size alone. */
export interface PackLayout {
  chunks: number;
  plainBytes: number;
  sealedBytes: number;
  /** The sealed chunk's start and end, end exclusive. */
  sealedRange(i: number): [number, number];
}

export function packLayout(sealedBytes: number): PackLayout {
  const step = PACK_CHUNK + GCM_TAG;
  const chunks = Math.ceil(sealedBytes / step);
  const last = sealedBytes - (chunks - 1) * step;
  if (chunks < 1 || last <= GCM_TAG) throw new Error('not a sealed pack');
  return {
    chunks,
    plainBytes: sealedBytes - chunks * GCM_TAG,
    sealedBytes,
    sealedRange: (i) => {
      if (!Number.isInteger(i) || i < 0 || i >= chunks) throw new Error(`no chunk ${i}`);
      return [i * step, Math.min(sealedBytes, (i + 1) * step)];
    }
  };
}

function nonce(i: number): Uint8Array {
  const iv = new Uint8Array(12);
  new DataView(iv.buffer).setBigUint64(4, BigInt(i));
  return iv;
}
const packAad = (i: number, count: number) => utf8.encode(`${PACK_FORMAT}:${i}:${count}`);

/** Seals a map pack whole, in chunks. For the tool that builds packs; a phone only ever opens them. */
export async function sealPack(plain: Uint8Array, key: SealKey = newSealKey()): Promise<{ sealed: Uint8Array; key: SealKey; sha256: string }> {
  if (plain.length === 0) throw new Error('an empty pack');
  const count = Math.ceil(plain.length / PACK_CHUNK);
  const k = await openKey(key);
  const sealed = new Uint8Array(plain.length + count * GCM_TAG);
  for (let i = 0; i < count; i++) {
    const part = plain.subarray(i * PACK_CHUNK, Math.min(plain.length, (i + 1) * PACK_CHUNK));
    const ct = new Uint8Array(await webcrypto().subtle.encrypt({ name: 'AES-GCM', iv: nonce(i), additionalData: packAad(i, count) }, k.aes, part));
    sealed.set(ct, i * (PACK_CHUNK + GCM_TAG));
  }
  return { sealed, key, sha256: await digestHex(sealed) };
}

/** Opens one sealed chunk. Throws if it is not chunk `i` of a pack of `count` under this key. */
export async function openChunk(sealedChunk: Uint8Array, key: OpenKey, i: number, count: number): Promise<Uint8Array> {
  return new Uint8Array(await webcrypto().subtle.decrypt({ name: 'AES-GCM', iv: nonce(i), additionalData: packAad(i, count) }, key.aes, sealedChunk));
}
