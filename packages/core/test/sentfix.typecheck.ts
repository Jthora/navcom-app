/**
 * Compile-time proof that only `forSend` makes what may leave [S3 decision memo §2.1, A7]. Checked by
 * `npm run check` (`tsc --noEmit` over `test/`), never run: each `@ts-expect-error` fails the check the
 * day its line starts compiling.
 */
import { RawFix, forSend, type Position, type SentFix } from '../src/index.js';

/** Stands for every operator-position payload builder: it takes a `SentFix` and nothing else. */
function payload(position: SentFix): { position: SentFix } {
  return { position };
}

export function provesAtCompileTime(raw: RawFix, plain: Position): void {
  // @ts-expect-error a raw fix has no coordinates a payload can take
  payload(raw);
  // @ts-expect-error a position rounded by hand is not one forSend made
  payload(plain);
  // @ts-expect-error nor is a literal
  payload({ lat: 40.7302, lon: -73.9921, precision_m: 500 });
  // @ts-expect-error a raw fix is not a position for a reader either
  const drawn: Position = raw;
  void drawn;

  const sent = forSend(raw, 'coarse');
  if (sent) payload(sent);
  // A SentFix is a Position, so every reader takes it as it always did.
  const read: Position = sent ?? plain;
  void read;
}
