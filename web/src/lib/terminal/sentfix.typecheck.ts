/**
 * Compile-time proof that the terminal's operator-position payloads take only what `forSend` made
 * [S3 decision memo §2.1, A7; 09 S3-boundary]. Checked by `npm run check`, never imported and never run:
 * each `@ts-expect-error` fails the check the day its line starts compiling.
 */
import type { Position, RawFix, SentFix } from '@navcom/core';
import { operator } from './session.svelte';

export async function provesAtCompileTime(raw: RawFix, plain: Position, sent: SentFix): Promise<void> {
  // @ts-expect-error the Android shell's hourly tick takes a rounded fix, never the phone's
  await operator.shareFix(raw);
  // @ts-expect-error nor a position rounded anywhere but forSend
  await operator.shareFix(plain);
  // @ts-expect-error a check-in's position likewise
  await operator.routine(raw);
  // @ts-expect-error likewise
  await operator.routine(plain);
  await operator.shareFix(sent);
  await operator.routine(sent);
}
