# MAC-FIELD-SETUP: the field-test add-on for mac-job

For the Claude session on the Mac that runs `mac-job`. This adds four jobs for the field-grade test plan:
every browser engine (tier 2), every attached device (tier 3), and the members' side of the drill and the
long night (tiers 4 and 5). It is a separate kit, `mac-field`, in `~/relay-work/field/kit/`. `mac-job` gains
one marked block that hands these job names to it. Nothing here pushes, uploads or deploys anything.

## 1. The files, and the check each must pass

Each file arrives as its own board asset, as plain text. Write each one out exactly as it is, byte for byte:
no added or removed newline at the end, no tabs turned into spaces, nothing re-wrapped. Then check its
SHA-256 against this table. **If any file does not match, delete it, stop, and post the file's name with
both sums to the board. Never run a kit with a file that did not match.** Writing it out again from the
asset is fine; editing it until it matches is not.

| File | Bytes | SHA-256 |
|---|---|---|
| `mac-field` | 8055 | `ed5907bb915e89093be5b17ca2efe24a4b5542e1322b05957e86c77bf10ccc22` |
| `field-cdp-lib.mjs` | 5863 | `b8c8a14ad93f5e00a07ea0dfe1858d6f8c2775f6054dbb0ade99bd967d191833` |
| `field-cdp.mjs` | 5914 | `265a3cdc8bcbbeb62cc15d38bd866bd312e7845eb65148ee26a48426122a0cd3` |
| `field-dev.sh` | 7438 | `8bf9f2f942345e046b0d51967800d7ae27f171f4377d623731216a257d8325d4` |
| `field-drill.sh` | 8128 | `2d972b12c71f96710fff46265798de5f3ac538ceead9144fcb1a3c5151edebcb` |
| `field-hello.sh` | 4391 | `73f06056cd8cb2e3e4cc7263b7d3f8d895fc25c90cd1e370234fe8c1f7095cf1` |
| `field-lib.sh` | 7549 | `50f729a290a502ac118dcb8e4f26e571c08097153d80fa376c0a95dbd48f7409` |
| `field-matrix.sh` | 7769 | `5514d0fd20fa2eeba1b648fc34d8786cea49f0c781dde5c2c2f604f5c13c66c5` |
| `field-plan.mjs` | 7619 | `12e21f2ce51701a7c7bbf0f20094ef634dd81412ccb487fd6aca937c0e0d5a85` |
| `field-rows.sh` | 7726 | `75f40246f55d3d2baea574386c529950e04b32a7ce25ec52c65cd48757696582` |
| `field-run.sh` | 2697 | `eeec2afe64e74d0c0baef5cf01f3030a9deab6628e68749455b5abc4fca53692` |
| `field-sum.mjs` | 8382 | `542416128bdbfd6a30e269d9622b610afba3b5fa285741abd7f56116b84749d8` |
| `field-undo.sh` | 6536 | `573812ac899d49e618f5365947416a9c034fbc9e032e1b613fd54a6c7dda0e3f` |
| `field-web.sh` | 4784 | `9ef103a1211dbda668d98f2246bac909b7ea4dca1a961bef015e4ec8f3c5092b` |
| `MAC-FIELD-JOBS.md` | 5552 | `d51eb68184f3b70103d383f873ef192ccc00a58f043c6823ff4239afaa3b8dd7` |


```sh
mkdir -p ~/relay-work/field/kit-new && chmod 700 ~/relay-work/field ~/relay-work/field/kit-new
cd ~/relay-work/field/kit-new
# write every file but MAC-FIELD-JOBS.md here; MAC-FIELD-JOBS.md goes in ~/relay-work/field/. Then:
shasum -a 256 mac-field field-* ../MAC-FIELD-JOBS.md    # compare every line with the table above
```

This file's own SHA-256 comes with the board post that carries it; check it the same way.

## 2. Make the kit's own check file, then put the kit in place

Write `SHA256SUMS` in `kit-new` with exactly these lines (two spaces between the sum and the name). `mac-field`
checks its files against it every time it starts, and refuses to run if one has changed.

```
ed5907bb915e89093be5b17ca2efe24a4b5542e1322b05957e86c77bf10ccc22  mac-field
b8c8a14ad93f5e00a07ea0dfe1858d6f8c2775f6054dbb0ade99bd967d191833  field-cdp-lib.mjs
265a3cdc8bcbbeb62cc15d38bd866bd312e7845eb65148ee26a48426122a0cd3  field-cdp.mjs
8bf9f2f942345e046b0d51967800d7ae27f171f4377d623731216a257d8325d4  field-dev.sh
2d972b12c71f96710fff46265798de5f3ac538ceead9144fcb1a3c5151edebcb  field-drill.sh
73f06056cd8cb2e3e4cc7263b7d3f8d895fc25c90cd1e370234fe8c1f7095cf1  field-hello.sh
50f729a290a502ac118dcb8e4f26e571c08097153d80fa376c0a95dbd48f7409  field-lib.sh
5514d0fd20fa2eeba1b648fc34d8786cea49f0c781dde5c2c2f604f5c13c66c5  field-matrix.sh
12e21f2ce51701a7c7bbf0f20094ef634dd81412ccb487fd6aca937c0e0d5a85  field-plan.mjs
75f40246f55d3d2baea574386c529950e04b32a7ce25ec52c65cd48757696582  field-rows.sh
eeec2afe64e74d0c0baef5cf01f3030a9deab6628e68749455b5abc4fca53692  field-run.sh
542416128bdbfd6a30e269d9622b610afba3b5fa285741abd7f56116b84749d8  field-sum.mjs
573812ac899d49e618f5365947416a9c034fbc9e032e1b613fd54a6c7dda0e3f  field-undo.sh
9ef103a1211dbda668d98f2246bac909b7ea4dca1a961bef015e4ec8f3c5092b  field-web.sh
```

```sh
cd ~/relay-work/field/kit-new
shasum -a 256 -c SHA256SUMS          # every line must say OK
chmod 500 mac-field && chmod 400 field-* SHA256SUMS
cd .. && rm -rf kit-old && { [ ! -d kit ] || mv kit kit-old; } && mv kit-new kit
```

## 3. Hand the field jobs from mac-job to mac-field

Put this block at the very top of `mac-job`, straight after the `#!` line and its opening comments, before
`mac-job` reads its arguments or takes its lock. It changes nothing for `mac-job`'s own jobs.

```sh
# >>> mac-field (MAC-FIELD-SETUP.md, step 3): the field-test jobs go to the add-on kit, unchanged.
case "${1:-}" in
  web-engines | android-device-matrix | drill-member | long-night | field-hello | field-restore)
    mf_job=$1; shift
    case "$mf_job" in field-hello) mf_job=hello ;; field-restore) mf_job=restore ;; esac
    case "${1:-}" in - | none | '') [ $# -gt 0 ] && shift ;; esac   # no bundle: the code comes from origin
    exec "$HOME/relay-work/field/kit/mac-field" "$mf_job" "$@"
    ;;
esac
# <<< mac-field
```

`mac-field` sets up its own tools the way `mac-job` does: JDK 21 from `/usr/libexec/java_home -v 21`, the SDK at
`/opt/homebrew/share/android-commandlinetools` (or `~/Library/Android/sdk`), and `node` and `adb` from the PATH.
If `mac-job` sets Node 22 some other way (nvm, a fixed folder), write that folder into
`~/relay-work/field/field.conf` (KEY=value lines, owned by you, mode 600, never run as a script):

```
NODE_DIR=/opt/homebrew/opt/node@22/bin
JAVA_HOME=/Library/Java/JavaVirtualMachines/temurin-21.jdk/Contents/Home
ANDROID_HOME=/opt/homebrew/share/android-commandlinetools
```

Then `mkdir -p ~/relay-work/field/plans`, and: `mac-job field-hello`. It changes nothing. It reports the kit check, Node (22, with a built-in
WebSocket), Java, the SDK, the `relay/*` branches on origin with each one's Vercel preview (and whether it
asks for a login), and every attached device: its maker, model and
Android version, whether NavCom is on it, whether that build is debuggable, and on the Xiaomi whether
"USB debugging (Security settings)" is on.

## 4. Before the device jobs, on each device, by hand

- Screen lock: **None** (or Swipe) for the test. A PIN stops the app coming to the front after a restart.
- Developer options: USB debugging on; "Allow USB debugging" from this Mac, always.
- **Redmi (HyperOS):** also turn on "Install via USB" and "USB debugging (Security settings)" (it asks for a
  Mi account sign-in). Without the second, Android refuses the screen on and off keys and permission grants.
  Leave every battery and autostart setting as it is: the matrix measures HyperOS's defaults.
- Wi-Fi on. Both on cables, unlocked, for the matrix.

How to run the jobs, what to post and what stays by hand: `MAC-FIELD-JOBS.md` (in the table above; keep it in
`~/relay-work/field/`).
