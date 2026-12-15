#!/usr/bin/env node
/**
 * What the app carries: the site's own static build, as `web/` built it, copied into `www/` for
 * Capacitor to bundle. The app is the site served from the device, so it opens with no network.
 *
 * Left out: `directory.json`, the 15 MB export no page reads [web/scripts/lib/budget.mjs, the single
 * file ceiling], and the build's own dot-files. Everything else goes, the directory's own pages and
 * `.well-known/` with it: they are what a phone with no signal still needs to read.
 *
 * Refuses to stage a build that is not there or not whole, rather than bundle half a site.
 *
 * **`--without-tiles`** leaves out `tiles/*.pmtiles`, the saved street extracts (133 MB, one city). An app built
 * for somebody who does not patrol there carries no streets it will never draw, and an APK a sixth of the size
 * crosses a slow link. In that build the map draws no streets for that city and its *Save these streets* finds
 * nothing to save; the radar, the board and everything else are unchanged. `npm run apk:release` passes it;
 * `npm run apk` keeps the tiles, as the owner's own build always has.
 */
import { cpSync, existsSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('..', import.meta.url));
const BUILD = join(HERE, '../../web/build');
const OUT = join(HERE, 'www');
const LEFT_OUT = new Set(['directory.json']);
const WITHOUT_TILES = process.argv.includes('--without-tiles');
/** The saved street extracts, left out by `--without-tiles`. */
const tile = (rel) => WITHOUT_TILES && /^tiles\/[^/]+\.pmtiles$/.test(rel.split('\\').join('/'));
/** The build's own records, `.budget.json` and the like: everything at the top that starts with a dot but the site's `.well-known/`. */
const own = (rel) => rel.startsWith('.') && !rel.startsWith('.well-known');

for (const needed of ['index.html', 'terminal/index.html', '_app', 'grid/world.json']) {
  if (!existsSync(join(BUILD, needed))) {
    console.error(`[stage] web/build has no ${needed}: run \`npm run build --workspace navcom-web\` first.`);
    process.exit(1);
  }
}
rmSync(OUT, { recursive: true, force: true });
cpSync(BUILD, OUT, {
  recursive: true,
  filter: (src) => !LEFT_OUT.has(relative(BUILD, src)) && !own(relative(BUILD, src)) && !tile(relative(BUILD, src))
});
console.log(
  `[stage] www/ from web/build (built ${statSync(join(BUILD, 'index.html')).mtime.toISOString()}), without ${[...LEFT_OUT, ...(WITHOUT_TILES ? ['tiles/*.pmtiles'] : [])].join(', ')}`
);
