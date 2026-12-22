// audit-07: bytes on the wire for one `position` signal and one peer-presence wrap, from the built core
// (packages/core/dist, read-only; nothing built here). usage: node size.mjs <path to packages/core/dist>
const dist = process.argv[2];
const { buildSignal } = await import(`${dist}/events/signal.js`);
const { buildPresence } = await import(`${dist}/events/presence.js`);
const { watchtowerAt } = await import(`${dist}/crypto/group.js`);
const { newSecretKey, publicKeyOf } = await import(`${dist}/crypto/keys.js`);
const { kemPublicHex } = await import(`${dist}/crypto/pq.js`);
const { finalizeEvent } = await import(process.argv[3]);
const me = newSecretKey();
const pos = { position: { lat: 40.7302, lon: -73.9921, precision_m: 500, at: 1766400000 } };
for (const holders of [1, 3, 5]) {
  for (const pq of [false, true]) {
    const hs = Array.from({ length: holders }, () => newSecretKey());
    const pubs = hs.map((h) => publicKeyOf(h));
    const kem = pq ? Object.fromEntries(hs.map((h, i) => [pubs[i], kemPublicHex(h)])) : undefined;
    const addr = watchtowerAt(pubs[0], pubs, kem);
    const t = buildSignal(me, addr, 'position', pos, 1766400000);
    const ev = finalizeEvent(t, me);
    console.log(`position signal, ${holders} holder(s), ${pq ? 'hybrid PQ' : 'classical'}: ${JSON.stringify(ev).length} bytes`);
  }
}
for (const pq of [false, true]) {
  const peer = newSecretKey(), pp = publicKeyOf(peer);
  const kem = pq ? { [pp]: kemPublicHex(peer) } : {};
  const [w] = buildPresence(me, [pp], () => ({ callsign: 'Raven', status: 'out', area: 'East Village', until: 1766407200, position: pos.position, watching: true }), 1766400000, kem);
  console.log(`peer presence wrap, one peer, ${pq ? 'hybrid PQ' : 'classical'}: ${JSON.stringify(w).length} bytes`);
}
