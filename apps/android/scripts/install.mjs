#!/usr/bin/env node
/**
 * Puts the debug build on a device over USB and opens it: sideloaded, no store, no listing.
 *
 *   npm run install-apk                  the only device attached, or the one ANDROID_SERIAL names
 *   ANDROID_SERIAL=R9AR7003A2J npm run install-apk
 *
 * The device must have USB debugging on and this computer allowed. `-r` keeps what the app already
 * holds on the device across an update: a persona made in it survives a reinstall. **Only an update
 * signed with the same key does**: a build signed with another key is refused by Android, and the only
 * way past that is an uninstall, which erases the app's storage, the persona with it. Make a Backup code
 * from inside the app first.
 *
 *   npm run install-apk:release          the release build, for a member's phone
 *
 * `--release` installs `app-release.apk`, prints its signing certificate's SHA-256 so it can be matched
 * against the one members already have, and refuses an APK that is debuggable: on a debuggable build
 * anybody with a cable can read the app's storage, keys included.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RELEASE = process.argv.includes('--release');
const APK = fileURLToPath(
  new URL(RELEASE ? '../android/app/build/outputs/apk/release/app-release.apk' : '../android/app/build/outputs/apk/debug/app-debug.apk', import.meta.url)
);
if (!existsSync(APK)) {
  console.error(RELEASE ? '[install] no release build: run `npm run apk:release` first.' : '[install] no debug build: run `npm run apk` first.');
  process.exit(1);
}
if (RELEASE) {
  // The newest build-tools the SDK has: aapt2 to read the manifest, apksigner to read the certificate.
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
  const tools = sdk && existsSync(join(sdk, 'build-tools')) ? readdirSync(join(sdk, 'build-tools')).sort().at(-1) : null;
  if (!tools) {
    console.error('[install] --release reads the APK with the SDK build-tools: set ANDROID_HOME.');
    process.exit(1);
  }
  const bt = join(sdk, 'build-tools', tools);
  const badging = execFileSync(join(bt, 'aapt2'), ['dump', 'badging', APK], { encoding: 'utf8' });
  if (/^application-debuggable/m.test(badging)) {
    console.error('[install] refused: this APK is debuggable, and a member only ever gets one that is not.');
    process.exit(1);
  }
  const certs = execFileSync('java', ['-jar', join(bt, 'lib', 'apksigner.jar'), 'verify', '--print-certs', APK], { encoding: 'utf8' });
  const sha = certs.match(/certificate SHA-256 digest: ([0-9a-f]+)/i)?.[1];
  console.log(`[install] signed by ${sha ?? 'an unreadable certificate'}`);
}
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8' }).trim();
const attached = adb('devices')
  .split('\n')
  .slice(1)
  .map((line) => line.split(/\s+/))
  .filter(([, state]) => state === 'device')
  .map(([serial]) => serial);
const serial = process.env.ANDROID_SERIAL ?? (attached.length === 1 ? attached[0] : null);
if (!serial || !attached.includes(serial)) {
  console.error(`[install] attached: ${attached.join(', ') || 'none'}. Name one with ANDROID_SERIAL.`);
  process.exit(1);
}
console.log(`[install] ${serial}: ${adb('-s', serial, 'shell', 'getprop', 'ro.product.model')}`);
console.log(adb('-s', serial, 'install', '-r', APK));
// Started a moment after the update settles: started at once, the system could kill it as the old
// install's empty process.
await new Promise((r) => setTimeout(r, 2_000));
// `am start` exits 0 when it could not start anything, and says so in what it prints. A device just
// booted and not yet unlocked is the usual case: until the first unlock it shows no app that cannot run
// before it, NavCom among them.
const run = spawnSync('adb', ['-s', serial, 'shell', 'am', 'start', '-n', 'app.navcom/.MainActivity'], { encoding: 'utf8' });
const started = `${run.stdout}${run.stderr}`;
if (run.status !== 0 || /Error/.test(started)) {
  const locked = adb('-s', serial, 'shell', 'dumpsys', 'window').includes('isKeyguardShowing=true');
  console.error(`[install] installed, but NavCom did not open${locked ? ': the device is locked, and after a restart it shows no app until it is unlocked once' : ''}.\n${started.trim()}`);
  process.exit(1);
}
console.log('[install] opened NavCom');
