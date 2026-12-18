# shellcheck shell=bash
# field-matrix.sh: android-device-matrix, tier 3. Sourced by mac-field. Every attached device, in parallel:
# install (data kept), the instrumented tests, then the condition rows against Navcom's own test relay on
# this Mac (adb reverse), with positions from a test provider at a made-up spot. Rows: field-rows.sh.

APK_REL=apps/android/android/app/build/outputs/apk/debug/app-debug.apk
TAPK_REL=apps/android/android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk

job_android_device_matrix() {
  local l rc=0 n=0 w pids="" t
  need adb node npm java || return $?
  BROWSER="" NOBROWSER="" GAP=$((10 * M)) MINS=$((30 * M)) CONDS="screen-off doze standby-rare battery-saver control-stop airplane location-off approximate notifications-denied reboot offline-map wipe-burn"
  if [ -n "$PLAN" ]; then
    node "$KIT/field-plan.mjs" matrix "$W/plan.json" >"$W/plan.txt" 2>"$W/plan.err" || { FORCED=refused; note "$(head -c 300 "$W/plan.err")"; return 2; }
    GAP=$(($(awk -F'\t' '$1 == "gap" {print $2}' "$W/plan.txt") * M))
    MINS=$(($(awk -F'\t' '$1 == "minutes" {print $2}' "$W/plan.txt") * M))
    CONDS=$(awk -F'\t' '$1 == "cond" {print $2}' "$W/plan.txt" | tr '\n' ' ')
    BROWSER=$(awk -F'\t' '$1 == "browser" {print $2}' "$W/plan.txt")
  fi
  put gap_minutes "=$((GAP / M))"
  put minutes "=$((MINS / M))"
  dev_list
  [ -n "$DEVS" ] || { FORCED=skipped; STEP_FAILED=devices; note "no device ready (USB debugging allowed, cable in, unlocked); $UNAUTH waiting for Allow"; return 4; }
  restore_pending
  if [ "$ALLOW_REINSTALL" != 1 ]; then # refused before building: nothing built, nothing on a device changed
    for l in $DEVS; do
      if A "$l" shell pm path "$PKG" | grep -q '^package:'; then
        FORCED=refused; STEP_FAILED=device
        note "NavCom is already on $l. Request again with allow_reinstall: install -r keeps its data when the keys match; with a different key it is uninstalled first, which erases it. Nothing was built and no device was changed."
        return 3
      fi
    done
  fi
  checkout_ref || return $?
  step "npm ci" "$SRC" npm ci || return $?
  step "core build" "$SRC" npm --prefix packages/core run build || return $?
  step "web build" "$SRC/web" npm run build || return $?
  step "npm ci (android)" "$SRC/apps/android" npm ci || return $?
  step "npm test (manifest)" "$SRC/apps/android" npm test || return $?
  step "npm run apk" "$SRC/apps/android" npm run apk || return $?
  step "gradle assembleDebugAndroidTest" "$SRC/apps/android/android" ./gradlew --no-daemon --console=plain assembleDebugAndroidTest || return $?
  APK=$SRC/$APK_REL TAPK=$SRC/$TAPK_REL
  [ -f "$APK" ] && [ -f "$TAPK" ] || { STEP_FAILED=apk; note "the build left no debug APK or no test APK"; return 1; }
  [ -z "${BROWSER:-}" ] || browser_up
  put apk "=$(printf '{"size": %s, "sha256": %s}' "$(wc -c <"$APK" | tr -d ' ')" "$(js "$(sha256_of "$APK")")")"
  for l in $DEVS; do
    n=$((n + 1))
    set -m
    (worker "$l" $((7446 + n))) </dev/null >>"$LOG" 2>&1 &
    w=$!
    set +m
    pids="$pids $w"
    WORKERS="$WORKERS $w"
  done
  for w in $pids; do wait "$w" || rc=1; done
  WORKERS=""
  [ "$(left)" -gt 0 ] || { note "the time limit was reached during the rows"; rc=124; }
  for l in $DEVS; do
    put "devices.$l" "@$W/dev/$l.json"
    t=$(node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1]));const bad=(r.rows||[]).filter(x=>x.pass===false).length+((r.instrumented||{}).failed||0)+(r.setup&&!r.setup.ok?1:0);console.log(bad)' "$W/dev/$l.json" 2>/dev/null)
    [ "${t:-1}" = 0 ] || [ $rc = 124 ] || rc=1
  done
  return $rc
}

worker() { # label port: one device, start to end; its own result file; its changes put back at the end
  local l=$1 port=$2 out rows=$W/dev/$1.json c why
  RESULT=$rows BG="" WL=$1
  WIN=$W/dev/$l.win
  : >"$WIN"
  trap 'kill $BG 2>/dev/null; undo_file "$(ser "$WL")"' EXIT
  describe "$l" >/dev/null
  put facts "=$(facts_json "$l")"
  [ "$(fact "$l" maker | tr '[:upper:]' '[:lower:]')" = xiaomi ] && put vendor_battery "HyperOS battery settings left as they are: measured, not assumed"
  install_app "$l" || { put setup "=$(printf '{"ok": false, "why": %s}' "$(js "${WHY:-install failed}")")"; return 1; }
  instrumented "$l"
  perm "$l" android.permission.ACCESS_COARSE_LOCATION grant
  perm "$l" android.permission.ACCESS_FINE_LOCATION grant
  [ "$(fact "$l" sdk)" -ge 33 ] 2>/dev/null && perm "$l" android.permission.POST_NOTIFICATIONS grant
  if why=$(location_on "$l"); then feed "$l"; put location "test provider, a made-up spot"
  else put location "none: $why"; LOCATION_OFF=1; fi
  relay_up "$l" "$port" || { put setup "=$(printf '{"ok": false, "why": %s}' "$(js "the test relay did not start")")"; return 1; }
  snap "$l" gap gap
  A "$l" shell am start -n "$PKG/.MainActivity" --ei app.navcom.debug.SHARING_MINUTES $((GAP / M)) >/dev/null
  if ! why=$(setup_app "$l" "$port"); then
    put setup "=$(printf '{"ok": false, "why": %s, "by_hand": %s}' "$(js "$why")" "$(js "On $l: create a profile, set your own relays to ws://localhost:$port (Peers), open the test watch (MAC-BUILD section 4), sign on Roughly every hour, tap Share; then request again with only the rows wanted.")")"
    cdp "$l" shot "$RAW/setup-$l.png" >/dev/null
    stop_relay "$l"
    return 1
  fi
  put setup '={"ok": true}'
  for c in $CONDS; do
    case "$c" in browser-*) [ -z "$NOBROWSER" ] || { skip_row "$c" "$NOBROWSER"; continue; } ;;
      wipe-burn | notifications-denied) ;;
      *) [ "${LOCATION_OFF:-0}" = 0 ] || { skip_row "$c" "no test location provider on this device"; continue; } ;; esac
    if [ "$(left)" -lt $((MINS + $(secs 600))) ] && [ "$c" != wipe-burn ]; then skip_row "$c" "not enough of the time limit left"; continue; fi
    "row_$(printf '%s' "$c" | tr '-' '_')" "$l" "$port"
  done
  stop_relay "$l"
  out=$(node "$KIT/field-sum.mjs" score "$RAW/relay-$l.log" "$WIN" 2>>"$LOG")
  [ -n "$out" ] && put rows "=$(printf '%s' "$out" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.stringify(JSON.parse(s).rows)))')" &&
    put unexpected_kinds "=$(jget "$out" unexpected_kinds)"
  # shellcheck disable=SC2086
  kill $BG 2>/dev/null
}

relay_up() { # label port: Navcom's device relay for this device only, each line stamped in UTC, raw only
  local l=$1 port=$2 i=0
  (cd "$SRC/apps/android" && DEVICE_RELAY_PORT=$port DEVICE_RELAY_SUMMARY=$RAW/relay-$l-summary.json \
    sh -c 'echo $$ >"$0"; exec node scripts/device-relay.mjs' "$W/dev/$l.relay.pid") 2>&1 |
    while IFS= read -r line; do printf '%s %s\n' "$(utc)" "$line"; done >>"$RAW/relay-$l.log" &
  BG="$BG $!"
  while [ $i -lt 40 ] && ! grep -q '/terminal/setup/#' "$RAW/relay-$l.log" 2>/dev/null; do sleep 0.5; i=$((i + 1)); done
  grep -o "/terminal/setup/#[^' ]*" "$RAW/relay-$l.log" | head -n 1 >"$RAW/open-$l.txt"
  [ -s "$RAW/open-$l.txt" ] || return 1
  reverse "$l" "$port"
  [ "${BROWSER:-}" = local ] && reverse "$l" "$WEBPORT"
  return 0
}
stop_relay() { kill -INT "$(cat "$W/dev/$1.relay.pid" 2>/dev/null)" 2>/dev/null; sleep 1; }

setup_app() { # label port: a drill profile on the test relay only, signed on, sharing; why on failure
  local l=$1 port=$2
  cdp "$l" profile "Drill-$l" >/dev/null || { echo "the profile could not be made"; return 1; }
  cdp "$l" relays "ws://localhost:$port" >/dev/null || { echo "own relays could not be set to the test relay"; return 1; }
  cdp "$l" watch "$RAW/open-$l.txt" >/dev/null || { echo "the test watch was not saved"; return 1; }
  cdp "$l" sign-on "Drill area" 60 coarse >/dev/null || { echo "sign-on did not finish"; return 1; }
  cdp "$l" share-start >/dev/null || { echo "Share did not start (no events at all may mean the page refuses ws://localhost)"; return 1; }
}
