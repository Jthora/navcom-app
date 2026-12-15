#!/usr/bin/env node
/**
 * The app's manifest as it ships, checked rather than trusted: the Android twin of `what-leaves.test.ts`.
 *
 *   npm test                                 every merged manifest a build left, or the source one if none
 *   node scripts/check-manifest.mjs FILE...  the manifests named
 *
 * A merged manifest is what the APK carries, libraries' additions included, so a build's is checked when
 * there is one [`android/app/build/intermediates/merged_manifests/`]. It asserts:
 *
 * - the permissions asked for are inside the list below, and never background location;
 * - nothing goes into a backup;
 * - a release is not debuggable;
 * - every service the app starts itself declares a foreground service type, and the sharing service and
 *   the boot receiver are not exported;
 * - no intent filter claims a navcom.app path but the join page.
 *
 * A new permission is a decision: it is added to this list, in the open, with the reason beside it.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('..', import.meta.url));

export const ALLOWED = new Map([
  ['android.permission.INTERNET', 'relays, and the site it is'],
  ['android.permission.CAMERA', 'scanning a code another device shows'],
  ['android.permission.ACCESS_COARSE_LOCATION', 'sharing where you are, when you choose to'],
  ['android.permission.ACCESS_FINE_LOCATION', 'sharing where you are, rounded on the phone'],
  ['android.permission.FOREGROUND_SERVICE', 'sharing with the screen off, with its notification showing'],
  ['android.permission.FOREGROUND_SERVICE_LOCATION', 'the same, as a location service'],
  ['android.permission.POST_NOTIFICATIONS', 'the sharing notification, with Stop on it'],
  ['android.permission.WAKE_LOCK', 'ninety seconds awake an interval, for one fix'],
  ['android.permission.USE_EXACT_ALARM', 'the interval on time with the screen off'],
  ['android.permission.SCHEDULE_EXACT_ALARM', 'the same, on Android 12'],
  ['android.permission.RECEIVE_BOOT_COMPLETED', 'saying, after a restart, that sharing stopped'],
  ['android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS', "Android's own question, when the member taps it"],
  ['app.navcom.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION', "androidx.core's own, for its unexported receivers"]
]);
const NEVER = ['android.permission.ACCESS_BACKGROUND_LOCATION', 'android.permission.SEND_SMS', 'android.permission.READ_CONTACTS'];
/** Services Android itself binds, which are never foreground services. */
const SYSTEM_BOUND = /android:permission="android\.permission\.BIND_[A-Z_]+"/;
const JOIN = '/terminal/join/';

const attr = (tag, name) => tag.match(new RegExp(`android:${name}="([^"]*)"`))?.[1] ?? null;

export function check(xml, { release }) {
  const problems = [];
  const asked = [...xml.matchAll(/<uses-permission(?:-sdk-23)?\b[^>]*>/g)].map((m) => attr(m[0], 'name'));
  for (const p of asked) if (!ALLOWED.has(p)) problems.push(`asks for ${p}, which is not on the list`);
  for (const p of NEVER) if (asked.includes(p)) problems.push(`asks for ${p}, which it never may`);

  const app = xml.match(/<application\b[^>]*>/)?.[0] ?? '';
  if (attr(app, 'allowBackup') !== 'false') problems.push('allowBackup is not "false": Auto Backup could copy the keys');
  if (release && attr(app, 'debuggable') === 'true') problems.push('a release build is debuggable');

  for (const m of xml.matchAll(/<service\b[^>]*>/g)) {
    const tag = m[0];
    const name = attr(tag, 'name');
    if (SYSTEM_BOUND.test(tag)) continue;
    if (!attr(tag, 'foregroundServiceType')) problems.push(`service ${name} declares no foregroundServiceType`);
    if (/SharingService$/.test(name ?? '') && attr(tag, 'exported') !== 'false') problems.push('the sharing service is exported');
  }
  for (const m of xml.matchAll(/<receiver\b[^>]*>/g)) {
    if (/SharingBoot$/.test(attr(m[0], 'name') ?? '') && attr(m[0], 'exported') !== 'false') problems.push('the boot receiver is exported');
  }

  for (const m of xml.matchAll(/<intent-filter\b[\s\S]*?<\/intent-filter>/g)) {
    for (const d of m[0].matchAll(/<data\b[^>]*>/g)) {
      const host = attr(d[0], 'host');
      if (host === null || !/(^|\.)navcom\.app$/i.test(host)) continue;
      const prefix = attr(d[0], 'pathPrefix');
      if (host.toLowerCase() !== 'navcom.app' || prefix !== JOIN || attr(d[0], 'path') || attr(d[0], 'pathPattern') || attr(d[0], 'pathAdvancedPattern')) {
        problems.push(`an intent filter claims ${host}${prefix ?? attr(d[0], 'path') ?? attr(d[0], 'pathPattern') ?? '/*'}, not only ${JOIN}`);
      }
      if (attr(d[0], 'scheme') && attr(d[0], 'scheme') !== 'https') problems.push(`an intent filter claims navcom.app over ${attr(d[0], 'scheme')}`);
    }
  }
  return problems;
}

function merged() {
  const root = join(HERE, 'android/app/build/intermediates/merged_manifests');
  const out = [];
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (f === 'AndroidManifest.xml') out.push(p);
    }
  };
  walk(root);
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const named = process.argv.slice(2);
  let files = named.length ? named : merged();
  if (files.length === 0) {
    files = [join(HERE, 'android/app/src/main/AndroidManifest.xml')];
    console.log('[manifest] no build yet: checking the source manifest. Build, then run again to check what ships.');
  }
  let failed = 0;
  for (const f of files) {
    const release = /[/\\]release[/\\]/i.test(f);
    const problems = check(readFileSync(f, 'utf8'), { release });
    const name = relative(HERE, f) || f;
    if (problems.length === 0) console.log(`[manifest] ok   ${name}${release ? ' (release)' : ''}`);
    else {
      failed++;
      console.error(`[manifest] FAIL ${name}\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    }
  }
  process.exit(failed ? 1 : 0);
}
