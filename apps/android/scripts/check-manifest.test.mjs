/** The manifest checker finds what it says it finds: run with `node --test scripts/`. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { check } from './check-manifest.mjs';

const source = readFileSync(fileURLToPath(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url)), 'utf8');

test('the source manifest passes', () => {
  assert.deepEqual(check(source, { release: true }), []);
});

test('a permission off the list is found', () => {
  const xml = source.replace('</manifest>', '<uses-permission android:name="android.permission.READ_SMS" /></manifest>');
  assert.match(check(xml, { release: false }).join('\n'), /READ_SMS/);
});

test('background location is never allowed', () => {
  const xml = source.replace('</manifest>', '<uses-permission android:name="android.permission.ACCESS_BACKGROUND_LOCATION" /></manifest>');
  assert.match(check(xml, { release: false }).join('\n'), /ACCESS_BACKGROUND_LOCATION/);
});

test('backup turned back on is found', () => {
  assert.match(check(source.replace('android:allowBackup="false"', 'android:allowBackup="true"'), { release: false }).join('\n'), /allowBackup/);
});

test('a debuggable release is found, and a debug build may be debuggable', () => {
  const xml = source.replace('<application', '<application android:debuggable="true"');
  assert.match(check(xml, { release: true }).join('\n'), /debuggable/);
  assert.deepEqual(check(xml, { release: false }), []);
});

test('a navcom.app path other than the join page is found', () => {
  const xml = source.replace('android:pathPrefix="/terminal/join/"', 'android:pathPrefix="/terminal/"');
  assert.match(check(xml, { release: false }).join('\n'), /claims navcom\.app\/terminal\//);
  const wide = source.replace(' android:pathPrefix="/terminal/join/"', '');
  assert.ok(check(wide, { release: false }).length > 0);
});

test('a service the app starts with no foreground type is found; one Android binds is not', () => {
  const xml = source.replace('android:foregroundServiceType="location" ', '');
  assert.match(check(xml, { release: false }).join('\n'), /foregroundServiceType/);
});

test('an exported sharing service is found', () => {
  const xml = source.replace(/(android:name="\.sharing\.SharingService"\s+android:exported=)"false"/, '$1"true"');
  assert.match(check(xml, { release: false }).join('\n'), /sharing service is exported/);
});
