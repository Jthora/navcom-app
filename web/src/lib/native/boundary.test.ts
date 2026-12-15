/**
 * The app's code stays out of the web's pages: `$lib/native/` is reached only by a dynamic `import()`
 * behind a check for the app's own global, so the site fetches none of it and its budgets do not move.
 * Read from source, every screen and module.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../../', import.meta.url));
const NATIVE = join(SRC, 'lib/native');

function files(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) files(full, out);
    else if (/\.(ts|svelte|js)$/.test(entry) && !entry.endsWith('.test.ts')) out.push(full);
  }
  return out;
}

describe("the app's code on the web", () => {
  const outside = files(SRC).filter((f) => !f.startsWith(NATIVE));

  it('is never imported statically from outside its folder', () => {
    const offenders = outside.filter((f) => /^\s*import\s[^(]*['"]\$lib\/native\//m.test(readFileSync(f, 'utf8')));
    expect(offenders.map((f) => relative(SRC, f))).toEqual([]);
  });

  it('is loaded only behind a check for the app, wherever it is loaded', () => {
    for (const f of outside) {
      for (const line of readFileSync(f, 'utf8').split('\n')) {
        // A `typeof import(...)` is a type, erased at build; only a call loads anything.
        if (/(?<!typeof )import\(\s*['"]\$lib\/native\//.test(line)) expect(line, relative(SRC, f)).toMatch(/'Capacitor' in window/);
      }
    }
  });

  it('is loaded on Status and by the terminal layout, and nowhere else', () => {
    const loaders = outside.filter((f) => /import\(\s*['"]\$lib\/native\//.test(readFileSync(f, 'utf8'))).map((f) => relative(SRC, f));
    expect(loaders.sort()).toEqual(['routes/terminal/+layout.svelte', 'routes/terminal/+page.svelte']);
  });
});
