/**
 * The test relay, run by itself, for anything outside a browser spec that needs one: the box daemon's
 * long run [`packages/watchtower/soak/`], or a phone on this network pointed at it by hand.
 *
 *   npx tsx e2e/chaos-relay.ts --port 7447 [--realistic] [--chaos "drop=0.1,restart=600:20,seed=3"]
 *
 * Without `--chaos` it reads `NAVCOM_RELAY_CHAOS`, as every spec does [relay-server.ts, `chaosFromEnv`].
 * Every minute it prints one line of JSON: how many events it took, how many subscriptions are open,
 * and what the chaos did so far, so a long run says how hard it was pushed. Listens on 127.0.0.1 only.
 */
import { chaosFromEnv, startRelay } from './relay-server';

const args = process.argv.slice(2);
const arg = (name: string) => {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
};

const port = Number(arg('--port') ?? '7447');
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error(`--port must be 1024 to 65535, not ${arg('--port')}`);
const { chaos, strfry } = chaosFromEnv(arg('--chaos') ?? process.env['NAVCOM_RELAY_CHAOS']);

const relay = await startRelay({ port, realistic: args.includes('--realistic'), chaos: chaos ?? {}, ...(strfry ? { strfry } : {}) });
const say = (what: Record<string, unknown>) => console.log(JSON.stringify({ at: new Date().toISOString(), ...what }));
say({ listening: relay.url, chaos: chaos ?? {}, strfry: !!strfry });

const beat = setInterval(() => say({ took: relay.received.length, chaos: relay.chaos }), 60_000);
const stop = () => {
  clearInterval(beat);
  say({ stopping: true, took: relay.received.length, chaos: relay.chaos });
  void relay.close().then(() => process.exit(0));
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
