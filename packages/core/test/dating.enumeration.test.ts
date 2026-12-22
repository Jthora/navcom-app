/**
 * The reader's error is bounded in both directions (S2 decision AC1), over an enumerated corpus of
 * clocks, delays and fix ages, on the source and on the built `dist/dating.js`.
 *
 * Everything is on a true time line. A sender's stamp clock reads true time plus `k` (fast when
 * positive), and since S-6 every time inside its event is on that clock, so the fix's interval is its
 * true age, less up to `a0` where the phone's provider clock understated it (R6). This device's wall
 * clock reads true time plus `r`; `self` is its measured offset (`-r`) or nothing. A live event arrives
 * `d` after it was signed.
 *
 * - **S2-P1**, a regression guard and not evidence (it holds by construction): the shown age is never
 *   less than the interval plus the time since receipt
 * - **S2-P1b**, the dangerous direction: never younger than the truth by more than
 *   `min(d, max(skew, 0) + 75)` and `a0` (R0, R1, R6), where `skew` is the sender's stamp against this
 *   device's frame. Kills *the anchor without its cap*
 * - **S2-P1c**, the other direction, with `self` right: never older than the truth by more than
 *   `max(0, -skew - 75)` (R5). Kills *a per-sender envelope under stamp steps*
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as source from '../src/dating';

type Dating = Pick<typeof source, 'dateEvent' | 'senderSeconds'>;

const A0 = 30;
const DELAYS = [0, 5, 30, 74, 76, 90, 240, 975, 3600];
const SENDER_SKEWS = [-900, -600, -300, -120, -76, -75, -61, -60, -30, 0, 30, 33, 60, 74, 75, 76, 120, 300, 600, 899, 900];
const DEVICE_SKEWS = [-900, -120, -75, 0, 75, 120, 900];
const AGES = [0, 1, 29, 30, 31, 59, 60, 299, 300, 301, 900, 3600, 86_000, 86_400];
const PROVIDER_ERRORS = [0, -5, -A0];
const SINCE_RECEIPT = [0, 1, 60, 600];
/** True time when the sender signs. */
const SIGNED = 1_800_000_000;
/** The device's monotonic clock at true SIGNED: any number, since only differences count. */
const MONO = 50_000;

interface Violation {
  property: string;
  case: Record<string, unknown>;
  shown: number;
  truth: number;
}

/** Every live and stored case of the corpus through `dating`; the violations, at most 20 of them. */
function enumerate(dating: Dating): { evaluations: number; violations: Violation[] } {
  const violations: Violation[] = [];
  let evaluations = 0;
  const fail = (v: Violation) => {
    if (violations.length < 20) violations.push(v);
  };
  for (const d of DELAYS)
    for (const k of SENDER_SKEWS)
      for (const r of DEVICE_SKEWS)
        for (const measured of [false, true])
          for (const ageTrue of AGES)
            for (const e0 of PROVIDER_ERRORS) {
              const created = SIGNED + k;
              const at = created - (ageTrue + e0);
              const self = measured ? -r : null;
              const received = { wall: SIGNED + d + r, mono: MONO + d };
              const dated = dating.dateEvent({
                created_at: dating.senderSeconds(created),
                received,
                stored: false,
                self,
                d_last: null,
                fixAt: at
              });
              // The sender's stamp against this device's frame, as this device reads it.
              const skew = created - (self ?? 0) - (SIGNED + r);
              for (const later of SINCE_RECEIPT) {
                evaluations++;
                const now = { wall: received.wall + later, mono: received.mono + later };
                const truth = d + later + ageTrue;
                const c = { d, k, r, measured, ageTrue, e0, later };
                if (dated.sentBasis !== 'live' || !dated.fix) {
                  fail({ property: 'a live event with a readable fix is dated live, with its fix', case: c, shown: NaN, truth });
                  continue;
                }
                const shown = now.wall - dated.fix.wall;
                const interval = Math.max(created - at, 0);
                if (shown < interval + later - 1e-9) fail({ property: 'S2-P1', case: c, shown, truth });
                if (shown < truth - Math.min(d, Math.max(skew, 0) + 75) - A0 - 1) fail({ property: 'S2-P1b', case: c, shown, truth });
                if (measured && shown > truth + Math.max(0, -skew - 75) + 1) fail({ property: 'S2-P1c', case: c, shown, truth });
              }
            }

  // Stored copies (AC2's dating half): never live, never later than receipt or the stamp, never later
  // than the last live sample allows, and untimed where nothing bounds a stamp ahead of receipt.
  for (const held of [0, 30, 299])
    for (const k of SENDER_SKEWS)
      for (const r of DEVICE_SKEWS)
        for (const measured of [false, true])
          for (const sample of [null, -600, -60, 0, 5, 30, 90, 600])
            for (const ageTrue of [0, 300, 3600]) {
              evaluations++;
              const created = SIGNED + k;
              const self = measured ? -r : null;
              const received = { wall: SIGNED + held + r, mono: MONO + held };
              const dated = dating.dateEvent({
                created_at: dating.senderSeconds(created),
                received,
                stored: true,
                self,
                d_last: sample,
                fixAt: created - ageTrue
              });
              const s = created - (self ?? 0);
              const c = { held, k, r, measured, sample, ageTrue };
              const at = dated.sent.wall;
              if (dated.sentBasis === 'live') fail({ property: 'a stored copy is never live', case: c, shown: at, truth: s });
              if (dated.sample !== null) fail({ property: 'a stored copy is no live sample', case: c, shown: at, truth: s });
              if (at > received.wall || at > s) fail({ property: 'a stored copy is never later than its arrival or its stamp', case: c, shown: at, truth: s });
              if (sample !== null && at > s + sample + 15) fail({ property: 'a stored copy is never later than the last live sample allows', case: c, shown: at, truth: s + sample + 15 });
              const untimed = sample === null && s > received.wall;
              if ((dated.sentBasis === 'about-untimed') !== untimed) fail({ property: 'untimed exactly where nothing bounds a stamp ahead of its arrival', case: c, shown: at, truth: s });
              if (!dated.fix || received.wall - dated.fix.wall < ageTrue + (received.wall - at) - 1e-9) {
                fail({ property: 'S2-P1, stored', case: c, shown: dated.fix ? received.wall - dated.fix.wall : NaN, truth: ageTrue });
              }
            }
  return { evaluations, violations };
}

describe('the reader’s error, bounded both ways (AC1)', () => {
  it('holds for every case of the corpus, on the source', () => {
    const { evaluations, violations } = enumerate(source);
    expect(evaluations).toBeGreaterThan(300_000);
    expect(violations).toEqual([]);
  });

  const built = fileURLToPath(new URL('../dist/dating.js', import.meta.url));
  it('holds for every case of the corpus, on the built dist/dating.js', async () => {
    expect(existsSync(built), 'dist/dating.js is not built: core’s verify builds before it tests').toBe(true);
    const dist = (await import(/* @vite-ignore */ built)) as Dating;
    const { violations } = enumerate(dist);
    expect(violations).toEqual([]);
  });

  /*
   * What the properties are for: each kills the mistake it names, here, so a property that cannot fail
   * is seen to be one.
   */
  it('kills the anchor without its cap, and a fix age read as negative', () => {
    const uncapped: Dating = {
      senderSeconds: source.senderSeconds,
      dateEvent: (e) => {
        const dated = source.dateEvent(e);
        if (e.stored) return dated;
        const shift = e.received.wall - dated.sent.wall;
        const move = (t: { wall: number; mono: number } | null) => (t ? { wall: t.wall + shift, mono: t.mono + shift } : t);
        return { ...dated, sent: move(dated.sent)!, fix: move(dated.fix) };
      }
    };
    expect(enumerate(uncapped).violations.some((v) => v.property === 'S2-P1b')).toBe(true);
    const negative: Dating = {
      senderSeconds: source.senderSeconds,
      dateEvent: (e) => {
        const dated = source.dateEvent(e);
        const i = (source.senderValue(e.created_at) as number) - (e.fixAt as number);
        return dated.fix && i < 0 ? { ...dated, fix: { wall: dated.sent.wall - i, mono: dated.sent.mono - i } } : dated;
      }
    };
    expect(enumerate(negative).violations.some((v) => v.property === 'S2-P1')).toBe(true);
  });

  it('kills a learned per-sender offset carried across a step in the sender’s clock', () => {
    // An envelope that learned this sender's offset at +600 and applies it after they stepped back to 0.
    const envelope: Dating = {
      senderSeconds: source.senderSeconds,
      dateEvent: (e) => {
        const learned = 600;
        const s = (source.senderValue(e.created_at) as number) - (e.self ?? 0) - learned;
        const sent = { wall: s + 0, mono: e.received.mono - (e.received.wall - s) };
        const dated = source.dateEvent(e);
        const i = (source.senderValue(e.created_at) as number) - (e.fixAt as number);
        return { ...dated, sent, fix: dated.fix ? { wall: sent.wall - Math.max(i, 0), mono: sent.mono - Math.max(i, 0) } : null };
      }
    };
    expect(enumerate(envelope).violations.some((v) => v.property === 'S2-P1c')).toBe(true);
  });
});
