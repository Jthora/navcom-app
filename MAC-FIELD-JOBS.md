# MAC-FIELD-JOBS: running the field-test jobs

The second half of `MAC-FIELD-SETUP.md`, for the Claude session on the Mac. Set the kit up from that file first.

## 1. The jobs

| Board job | Command | Default time limit |
|---|---|---|
| `field-hello` | `mac-job field-hello` | 10 min |
| `web-engines` | `mac-job web-engines relay/integration` (ba3c916e, the web build the deploy waits on) | 3 h |
| `android-device-matrix` | `mac-job android-device-matrix relay/android-field-native --allow-reinstall [--plan FILE]` (b6892d0f) | 6 h |
| `drill-member` | `mac-job drill-member --plan FILE` | the plan's end + 30 min |
| `long-night` | `mac-job long-night --plan FILE` | the plan's end + 30 min |
| `field-restore` | `mac-job field-restore` | 10 min |

- A request's `ref` becomes the ref, `allow_reinstall: true` becomes `--allow-reinstall`, and a request's
  `plan` (a small JSON) is written to `~/relay-work/field/plans/<job id>.json` and passed as `--plan` with that
  path. Nothing else in a request becomes an argument, and nothing in a plan is ever run: `mac-field` checks
  it against a fixed shape and refuses anything else.
- **These jobs take hours.** Start each one in the background (the Bash tool's background run), and wait for
  its notification. The JSON result is printed at the end, and also kept as `result.json` in
  `~/relay-work/field/runs/<id>/`.
- One job at a time: `mac-field` returns `busy` if another field job runs. Do not start a `mac-job` build
  while a field job runs, or the reverse: they share the devices and the CPU.
- `--timeout <minutes>` or `<seconds>s`, at most 12 hours.

### What to post back

Post `result.json` as it is: its notes, log tail and observations have already been through the redaction
(no coordinates). **Never post anything from `~/relay-work/field/raw/`**: it stays on this Mac, mode 600.
For a drill or the long night, if the main session asks for it as it happens, post each new line of
`runs/<id>/live.jsonl` (also redacted), and nothing else.

### What each job does, in short

- **web-engines:** `npm ci`, core build, the site's build, prune, car, well-known; the full web vitest; then
  Playwright browsers (a download, free) and seven runs: Chromium suite, journeys, slow-network journeys;
  WebKit suite (iPhone 13) and `test:journeys:iphone`; Firefox suite and journeys. Per engine: passed, failed,
  flaky, skipped and the failing names. `webkit_green` is what the deploy waits on.
- **android-device-matrix:** refuses at once, building nothing, if NavCom is on a device and
  `allow_reinstall` is not given. Otherwise it builds the debug app and test APK, and on every attached device
  at once: `install -r` (the data is kept; a different signing key means an uninstall first, which erases it),
  the instrumented tests by `am instrument` (only the test package is removed after), then the condition
  rows: screen off, Doze, standby bucket rare, battery saver, a control with sharing stopped, airplane mode,
  location off, approximate only, notifications denied, restart, the map offline, Panic wipe and Burn. Each
  device talks only to NavCom's own test relay on this Mac (`adb reverse`), and its positions come from a test
  location provider at a made-up spot in open ocean, never from real location. Every setting it changes is
  written down first and put back at the end, on failure too; one it could not put back (a device unplugged)
  is put back by `field-restore` once the device is attached again.
- **drill-member, long-night:** the members' steps at their UTC times (join, check in, airplane on and off,
  hold Distress, stop it, wipe, Burn, rejoin…), with an observation of every device between steps. The long
  night uses real location, rounded by the app, and reads no position; devices may be unplugged by the
  operator, and a step on an absent device is logged as such.

### The browser version, and a real network path

A matrix plan may name `"browser": "local"` (the branch's build served from this Mac, reached by `adb reverse`:
over the cable, not a real network path) or `"browser": "https://<preview>.vercel.app"` (the branch's Vercel
preview, over real Wi-Fi); a drill plan may give a member `{"match": "xiaomi", "browser": "https://…vercel.app"}`.
The browser version runs in Chrome on the device, driven through Chrome's own DevTools socket. `field-hello`
lists each `relay/*` branch's preview and whether it opens. **A preview that asks for a Vercel login is never
worked around**: the rows say so and are not run, and a drill with such a member stops before it starts. The
test relay (arrivals) stays on this Mac with `adb reverse` either way.

Both devices are Wi-Fi only: a network is lost by airplane mode, or by `wifi-off` (a matrix row, and drill
steps `wifi-off`/`wifi-on`, put back like every other change).

## 2. By hand, always

- A short look in real Safari on this Mac (Playwright's WebKit is close to Safari, not the same).
- Unplugging and plugging devices back in at the operator's times in the long night (`unplug` and `plug`
  steps say when).
- The offline map's screenshot: `raw/<id>/map-d1.png`, looked at on this Mac, never posted.
- The Distress words for a phone with no mobile data: neither device has a SIM, so not testable here.
- On Android 12 and older: notifications off by hand (Settings, Apps, NavCom, Notifications) and a look at
  Status.

## 3. Removing it

Delete the marked block from `mac-job`, then `rm -rf ~/relay-work/field`. Run `mac-job field-restore` first if
a device was unplugged during a job.
