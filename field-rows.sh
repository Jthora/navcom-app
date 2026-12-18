# shellcheck shell=bash
# field-rows.sh: the condition rows of tier 3, one function each (label port). Sourced by mac-field. Each
# row changes one thing through field-dev.sh (written down first), holds it for its window with the screen
# off, puts it back, and writes its window for field-sum.mjs to score against what the test relay saw.

win_start() { T0=$(now); }
win_end() { printf '%s\t%s\t%s\t%s\t%s\n' "$1" "$T0" "$(now)" "$GAP" "$(printf '%s' "${2:-}" | tr '\t\n' '  ')" >>"$WIN"; }
skip_row() { T0=$(now); win_end "$1" "pass=;why=not run: $(printf '%s' "$2" | tr ';=' ',:')"; log "$1 not run: $2"; }
held() { nap "$1" || log "the time limit ended a window early"; }
ok() { case "$1" in *'"ok":true'*) echo 1 ;; *) echo 0 ;; esac; }

row_screen_off() {
  dark "$1"; win_start; held "$MINS"; win_end screen-off
}
row_doze() {
  unplugged "$1"; dark "$1"
  snap "$1" idle idle
  A "$1" shell dumpsys deviceidle force-idle >/dev/null
  win_start; held "$MINS"; win_end doze
  undo "$1" idle; undo "$1" battery
}
row_standby_rare() {
  local was
  was=$(A "$1" shell am get-standby-bucket "$PKG" | tr -cd '0-9')
  snap "$1" bucket bucket "$PKG" "${was:-10}"
  A "$1" shell am set-standby-bucket "$PKG" rare >/dev/null
  dark "$1"; win_start; held "$MINS"; win_end standby-rare
  undo "$1" bucket
}
row_battery_saver() {
  unplugged "$1"
  setting "$1" global low_power 1
  dark "$1"; win_start; held "$MINS"; win_end battery-saver
  undo "$1" setting.low_power; undo "$1" battery
}
row_control_stop() { # the control: sharing stopped on purpose, so a share arriving here would be a false pass
  local st
  st=$(cdp "$1" share-stop)
  dark "$1"; win_start; held $((2 * GAP)); win_end control-stop "stopped=$(ok "$st")"
  cdp "$1" share-start >/dev/null
}
row_airplane() { cut_row airplane "$1" "$2"; }
row_wifi_off() { cut_row wifi-off "$1" "$2"; }
cut_row() { # name label port: no network and no cable path to the relay; a check-in pressed meanwhile is held
  local n=$1 l=$2 st press k=wifi
  win_start
  if [ "$n" = airplane ]; then k=airplane; airplane "$l" on; else wifi "$l" off; fi
  A "$l" reverse --remove "tcp:$3" >/dev/null
  st=$(cdp "$l" check-in)
  press=$(now)
  dark "$l"; held "$MINS"
  win_end "$n" "press=$press;screen=$(jget "$st" check_in)"
  undo "$l" "$k"
  A "$l" reverse "tcp:$3" "tcp:$3" >/dev/null
  front "$l"; held "$(secs 240)"; dark "$l"
}
row_browser_load() { # the browser version in Chrome: from the preview over Wi-Fi, or from this Mac by cable
  local st
  win_start
  chrome "$1" "$BROWSER_URL/terminal/"
  st=$(CDP_BROWSER=$BROWSER_URL cdp "$1" open /terminal/)
  sleep "$(secs 20)" # time for its service worker to keep the site
  win_end browser-load "pass=$(ok "$st");why=the browser version opened and drew Status, $BROWSER_HOW"
}
row_browser_offline() { # network off: the browser version still draws Status and the map from what it kept
  local a b
  win_start
  airplane "$1" on
  [ "$BROWSER" = local ] && A "$1" reverse --remove "tcp:$WEBPORT" >/dev/null
  a=$(CDP_BROWSER=$BROWSER_URL cdp "$1" open /terminal/)
  b=$(CDP_BROWSER=$BROWSER_URL cdp "$1" map "$RAW/browser-map-$1.png")
  undo "$1" airplane
  [ "$BROWSER" = local ] && A "$1" reverse "tcp:$WEBPORT" "tcp:$WEBPORT" >/dev/null
  win_end browser-offline "pass=$([ "$(ok "$a")" = 1 ] && [ "$(ok "$b")" = 1 ] && echo 1 || echo 0);why=network off: Status $([ "$(ok "$a")" = 1 ] && echo drew || echo "did not draw"), the map page $([ "$(ok "$b")" = 1 ] && echo drew || echo "did not draw") (screenshot kept on the Mac)"
  dark "$1"
}
row_location_off() {
  local st said=""
  A "$1" shell cmd location set-location-enabled false >/dev/null
  dark "$1"; win_start; held $((2 * GAP))
  st=$(cdp "$1" state)
  case "$(jget "$st" sharing_text)" in *"location is off"*) said=location-off ;; esac
  win_end location-off "said=$said"
  A "$1" shell cmd location set-location-enabled true >/dev/null
}
row_approximate() { # only approximate allowed: revoking precise location stops the app; one tap restarts
  local st
  perm "$1" android.permission.ACCESS_FINE_LOCATION revoke
  st=$(cdp "$1" share-start)
  dark "$1"; win_start; held $((2 * GAP)); win_end approximate "restarted=$(ok "$st")"
  A "$1" shell pm grant "$PKG" android.permission.ACCESS_FINE_LOCATION >/dev/null
  cdp "$1" share-start >/dev/null
}
row_notifications_denied() {
  local st
  if [ "$(fact "$1" sdk)" -lt 33 ] 2>/dev/null; then
    skip_row notifications-denied "Android below 13 asks no notification permission. By hand: Settings, Apps, NavCom, Notifications off; Status should then say Android isn't showing the notification"
    return
  fi
  win_start
  perm "$1" android.permission.POST_NOTIFICATIONS revoke
  snap "$1" permflag.notif permflag "$PKG" android.permission.POST_NOTIFICATIONS user-fixed
  A "$1" shell pm set-permission-flags "$PKG" android.permission.POST_NOTIFICATIONS user-fixed >/dev/null
  cdp "$1" share-start >/dev/null
  st=$(cdp "$1" state)
  win_end notifications-denied "pass=$([ "$(jget "$st" no_notice)" = true ] && echo 1 || echo 0);why=the app says on Status that Android is not showing the notification"
  undo "$1" permflag.notif
  A "$1" shell pm grant "$PKG" android.permission.POST_NOTIFICATIONS >/dev/null
  cdp "$1" share-start >/dev/null
}
row_reboot() { # sharing pauses on a restart, the phone says so, and one tap resumes it (decision 27a)
  local i=0 svc told st
  win_start
  A "$1" reboot >/dev/null
  ATMO=300 A "$1" wait-for-device >/dev/null
  while [ $i -lt "$(secs 300)" ] && [ "$(A "$1" shell getprop sys.boot_completed | tr -cd '0-9')" != 1 ]; do sleep 5; i=$((i + 5)); done
  sleep "$(secs 20)"
  A "$1" reverse "tcp:$2" "tcp:$2" >/dev/null
  location_on "$1" >/dev/null
  svc=$(A "$1" shell dumpsys activity services "$PKG" | grep -c SharingService)
  told=$(A "$1" shell dumpsys notification --noredact | grep -A 40 "pkg=$PKG" | grep -c -i restart)
  st=$(cdp "$1" share-start)
  win_end reboot "pass=$([ "$svc" = 0 ] && [ "$(ok "$st")" = 1 ] && echo 1 || echo 0);why=paused $([ "$svc" = 0 ] && echo yes || echo no), told $([ "$told" -gt 0 ] && echo yes || echo no), one tap resumed $([ "$(ok "$st")" = 1 ] && echo yes || echo no)"
}
row_offline_map() {
  local st
  win_start
  airplane "$1" on
  A "$1" reverse --remove "tcp:$2" >/dev/null
  st=$(cdp "$1" map "$RAW/map-$1.png")
  undo "$1" airplane
  A "$1" reverse "tcp:$2" "tcp:$2" >/dev/null
  win_end offline-map "pass=$(ok "$st");why=network off: the map page drew $(jget "$st" canvas) (loading $(jget "$st" loading)), its screenshot kept on the Mac for a look by hand"
  dark "$1"
}
row_wipe_burn() { # last: Panic wipe, then Burn; what is left is read through run-as on the debug build
  local l=$1 s0 w s1 b s2 wb files pass=0
  win_start
  s0=$(cdp "$l" storage)
  w=$(cdp "$l" wipe)
  wb=$(A "$l" shell "run-as $PKG sh -c 'ls -A no_backup/wipeable 2>/dev/null | wc -l'" | tr -cd '0-9')
  s1=$(cdp "$l" storage)
  b=$(cdp "$l" burn "Drill-$l")
  s2=$(cdp "$l" storage)
  files=$(A "$l" shell "run-as $PKG sh -c 'find files no_backup shared_prefs -type f -size +0 2>/dev/null | wc -l'" | tr -cd '0-9')
  A "$l" shell "run-as $PKG sh -c 'ls shared_prefs no_backup 2>/dev/null'" | tr '\n' ' ' >"$W/dev/$l.left"
  [ "$(ok "$w")" = 1 ] && [ "$(ok "$b")" = 1 ] && [ "${wb:-1}" = 0 ] && [ "$(jget "$s2" local_keys)" = "[]" ] && [ "$(jget "$s2" idb)" = 0 ] && pass=1
  put wipe_burn "={\"before\": $s0, \"wipe\": $w, \"wipeable_files_after_wipe\": $(num "$wb"), \"after_wipe\": $s1, \"burn\": $b, \"after_burn\": $s2, \"app_files_left\": $(num "$files"), \"names_left\": $(js "$(cat "$W/dev/$l.left")")}"
  win_end wipe-burn "pass=$pass;why=after Burn: no navcom keys in the page's storage, no databases, nothing in no_backup/wipeable"
}
