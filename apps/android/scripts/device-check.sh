#!/usr/bin/env bash
# The app's screen-off sharing, join links and Stop, checked on a real device over USB, with nothing sent
# anywhere but a relay on this computer [device-relay.mjs].
#
#   cd apps/android && bash scripts/device-check.sh
#
# Needs: a debug build (`npm run apk`), adb on the PATH, one device attached with USB debugging allowed,
# and `npm run core` already run in web/. It asks you to do the taps on the device; everything it can read
# over adb, it reads. Results go to device-check-<time>.log beside it: what happened, never a coordinate.
#
# BEFORE ANYTHING ELSE: make a Backup code of the profile already in the app on this device (Backup, in the
# app), and keep it somewhere off the device. This script never uninstalls. But an update signed with a key
# other than the installed app's is refused by Android, and the only way past that is an uninstall, which
# erases the app's storage and the profile with it. This test also replaces the watch saved in the app with
# a test watch on this computer: put your own back at the end with your usual watch code.
set -u
cd "$(dirname "$0")/.."
LOG="device-check-$(date -u +%Y%m%dT%H%M%SZ).log"
PORT="${DEVICE_RELAY_PORT:-7447}"
MINUTES="${SHARING_TEST_MINUTES:-2}"
APK=android/app/build/outputs/apk/debug/app-debug.apk
PASS=0
FAIL=0
say() { printf '%s\n' "$*" | tee -a "$LOG"; }
ok() { PASS=$((PASS + 1)); say "PASS  $*"; }
bad() { FAIL=$((FAIL + 1)); say "FAIL  $*"; }
ask() { printf '\n>>> %s\n    (Enter when done) ' "$*"; read -r _; }
yesno() { printf '\n??? %s [y/n] ' "$*"; read -r a; [ "$a" = y ] || [ "$a" = Y ]; }

say "device check, $(date -u +%FT%TZ)"
command -v adb >/dev/null || { say "adb is not on the PATH"; exit 2; }
[ -f "$APK" ] || { say "no debug build at $APK: run npm run apk first"; exit 2; }
DEVICES=$(adb devices | awk 'NR>1 && $2=="device" {print $1}')
[ "$(echo "$DEVICES" | grep -c .)" = 1 ] || { say "attach exactly one device (found: ${DEVICES:-none})"; exit 2; }
say "device: $(adb shell getprop ro.product.manufacturer | tr -d '\r') $(adb shell getprop ro.product.model | tr -d '\r'), Android $(adb shell getprop ro.build.version.release | tr -d '\r') (API $(adb shell getprop ro.build.version.sdk | tr -d '\r'))"

yesno "Is the profile in the app on this device backed up (a Backup code kept off the device)?" || { say "stopped: back up first"; exit 1; }

# 1. Install over what is there, keeping its storage. Never an uninstall.
OUT=$(adb install -r "$APK" 2>&1)
if echo "$OUT" | grep -q INSTALL_FAILED_UPDATE_INCOMPATIBLE; then
  say "STOP: the installed app is signed with another key. Installing means uninstalling, which erases the profile."
  say "      Build on the machine whose debug key signed the installed app, or uninstall only after the Backup above."
  exit 1
fi
echo "$OUT" | grep -q Success && ok "installed over the existing app (storage kept)" || { bad "install: $OUT"; exit 1; }

# 2. The relay and the test watch on this computer.
node scripts/device-relay.mjs > device-relay.out 2>&1 &
RELAY=$!
trap 'kill -INT $RELAY 2>/dev/null; sleep 1' EXIT
sleep 2
adb reverse "tcp:$PORT" "tcp:$PORT" >/dev/null && ok "device localhost:$PORT reaches this computer's relay"
OPEN=$(grep -o "/terminal/setup/#[^']*" device-relay.out)
[ -n "$OPEN" ] || { bad "the relay did not start (see device-relay.out)"; exit 1; }

# 3. A short gap for the test, and Setup opened with the test watch.
adb shell am start -n app.navcom/.MainActivity --ei app.navcom.debug.SHARING_MINUTES "$MINUTES" >/dev/null
sleep 2
adb shell am start -n app.navcom/.MainActivity --es app.navcom.debug.OPEN "'$OPEN'" >/dev/null
ask "On the device: Setup is open with a test watch. Create a profile if asked, then save/connect the watch."
ask "Go to Status, Sign on: Share where you are = Roughly, Check in every = 1 hour. Allow location when asked."
ask "On Status, under 'Screen off', read the words, then tap 'Share every ${MINUTES} minutes'. Allow notifications."

# 4. The service and its notification, as Android reports them.
SVC=$(adb shell dumpsys activity services app.navcom | tr -d '\r')
echo "$SVC" | grep -q 'SharingService' && ok "the sharing service is running" || bad "the sharing service is not running"
echo "$SVC" | grep -Eq 'isForeground=true' && ok "it is in the foreground" || bad "it is not in the foreground"
echo "$SVC" | grep -Eq 'foregroundServiceType=0x0*8\b|types=0x0*8\b|location' && ok "its type is location" || say "NOTE  could not read the service type from dumpsys (check by eye): $(echo "$SVC" | grep -m1 -o 'foregroundServiceType=[^ ]*')"
NOTE=$(adb shell dumpsys notification --noredact | tr -d '\r' | grep -A40 'pkg=app.navcom' | head -80)
echo "$NOTE" | grep -q 'Sharing with your watch' && ok "the notification says 'Sharing with your watch'" || bad "no 'Sharing with your watch' notification"
echo "$NOTE" | grep -q 'Check in' && echo "$NOTE" | grep -q 'Stop' && ok "it has Check in and Stop" || bad "Check in and Stop not both on it"

# 5. Screen off: fixes arrive at the relay, as positions, rounded, never check-ins.
adb shell input keyevent KEYCODE_SLEEP
WAIT=$(( (MINUTES * 60) * 2 + 90 ))
say "screen off; waiting ${WAIT}s for two fixes"
sleep "$WAIT"
POS=$(grep -c 't=position' device-relay.out)
[ "$POS" -ge 2 ] && ok "$POS positions arrived with the screen off" || bad "only $POS positions with the screen off"
grep 't=position' device-relay.out | grep -q 'precision_m=500' && ok "they read as about 500 m to the holder" || bad "no position read as 500 m"
grep -q 't=routine' device-relay.out && bad "a routine check-in was sent without a tap" || ok "no check-in was sent by itself"

# 6. Doze, as Android forces it.
adb shell dumpsys deviceidle force-idle >/dev/null
BEFORE=$(grep -c 't=position' device-relay.out)
sleep $(( MINUTES * 60 + 90 ))
AFTER=$(grep -c 't=position' device-relay.out)
adb shell dumpsys deviceidle unforce >/dev/null
[ "$AFTER" -gt "$BEFORE" ] && ok "a fix went in forced Doze" || bad "no fix in forced Doze"

# 7. The notification's Check in is a check-in, because a person pressed it.
adb shell input keyevent KEYCODE_WAKEUP
ask "Unlock the device, pull down the notification, tap 'Check in' (it asks for the unlock), and wait for Status."
sleep 10
grep -q 't=routine' device-relay.out && ok "Check in from the notification sent a check-in" || bad "no check-in after the notification's Check in"

# 8. A join link opens the app on its join page, with the fragment, and nothing else.
adb shell am start -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d "'https://navcom.app/terminal/join/#join=1&test=device-check'" -p app.navcom >/dev/null
sleep 3
PID=$(adb shell pidof app.navcom | tr -d '\r')
if [ -n "$PID" ]; then
  adb forward tcp:9229 "localabstract:webview_devtools_remote_$PID" >/dev/null 2>&1
  URL=$(curl -s http://127.0.0.1:9229/json | grep -o '"url": *"[^"]*"' | head -1)
  adb forward --remove tcp:9229 >/dev/null 2>&1
  echo "$URL" | grep -q '/terminal/join/#join=1&test=device-check' && ok "a join link opened the app's join page with its fragment" || bad "join link: the page is $URL"
else
  bad "the app is not running after the join link"
fi
say "app links (verification waits on navcom.app's assetlinks.json): $(adb shell pm get-app-links app.navcom 2>/dev/null | tr -d '\r' | grep -m1 navcom.app | xargs)"

# 9. Stop, from the notification.
ask "Go back to Status (it is fine to stay on the join page's back button). Pull down the notification and tap 'Stop'."
sleep 3
adb shell dumpsys activity services app.navcom | grep -q SharingService && bad "the service still runs after Stop" || ok "Stop ended the service"
adb shell dumpsys notification --noredact | grep -q 'Sharing with your watch' && bad "the notification is still there" || ok "the notification is gone"
BEFORE=$(grep -c 't=position' device-relay.out)
sleep $(( MINUTES * 60 + 60 ))
AFTER=$(grep -c 't=position' device-relay.out)
[ "$AFTER" = "$BEFORE" ] && ok "nothing sent after Stop" || bad "$((AFTER - BEFORE)) positions after Stop"

# 10. Nothing public.
grep -q UNEXPECTED device-relay.out && bad "something other than a signal to the watch was sent: $(grep UNEXPECTED device-relay.out | head -3)" || ok "only signals to the watch reached the relay"

# 11. Optional, slower: swiped away, and a restart.
if yesno "Check 'swiped away' now? (Start sharing again on Status first.)"; then
  ask "Start sharing again on Status, then open Recents and swipe NavCom away."
  sleep 3
  adb shell dumpsys notification --noredact | grep -q 'NavCom was closed at' && ok "swiped away, a note says sharing stopped" || bad "no 'NavCom was closed' note after a swipe"
fi
if yesno "Check a restart now? (Start sharing again first; the device reboots.)"; then
  ask "Open NavCom, start sharing again on Status."
  adb reboot
  adb wait-for-device
  ask "Unlock the device once it has started."
  sleep 10
  adb shell dumpsys notification --noredact | grep -q 'restarted' && ok "after a restart, a note says sharing stopped" || bad "no restart note"
  adb shell dumpsys activity services app.navcom | grep -q SharingService && bad "sharing started again by itself" || ok "sharing did not start again by itself"
fi

say "battery, since unplugged: $(adb shell dumpsys batterystats --charged app.navcom 2>/dev/null | tr -d '\r' | grep -m1 -E 'Estimated power use|Uid .*:' | xargs)"
adb shell am start -n app.navcom/.MainActivity --ei app.navcom.debug.SHARING_MINUTES 0 >/dev/null
adb reverse --remove "tcp:$PORT" >/dev/null 2>&1
say ""
say "relay counts: $(kill -INT $RELAY 2>/dev/null; sleep 1; cat device-relay-summary.json 2>/dev/null | tr -d '\n ')"
trap - EXIT
say "$PASS passed, $FAIL failed. Log: $LOG"
say "Now put your own watch back in the app (Setup, your usual watch code)."
[ "$FAIL" = 0 ]
