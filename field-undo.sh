# shellcheck shell=bash
# field-undo.sh: every device setting mac-field changes goes through here. It is written down first (snap),
# in $FIELD_HOME/pending/<device hash>.tsv, and put back by undo: by the row itself, by the trap in mac-field
# on any ending, or later by `mac-field restore` for a device that was unplugged. Only the forms in
# restore_one are ever run from that file, with plain values.

pend() { echo "$FIELD_HOME/pending/$(hid "$1").tsv"; }
snap() { # label key kind args... : how to put one thing back, written once per key, before it changes
  local f k=$2 l=$1
  f=$(pend "$(ser "$l")")
  shift 2
  grep -q "^$k"$'\t' "$f" 2>/dev/null && return 0
  (IFS=$'\t'; printf '%s\t%s\n' "$k" "$*") >>"$f"
}
# A reset that fails on an attached device was already undone (a reboot clears it); on an absent one it waits.
attached() { tmo 20 adb devices 2>/dev/null | tr -d '\r' | awk -F'\t' -v s="$1" '$1 == s && $2 == "device" {f = 1} END {exit !f}'; }
restore_one() { # serial kind a b c : only these forms, with plain values
  local s=$1 k=$2 a=${3:-} b=${4:-} c=${5:-} x v_re='^[A-Za-z0-9._:-]*$'
  for x in "$a" "$b" "$c"; do [[ $x =~ $v_re ]] || return 2; done
  case "$k" in
    setting)
      case "$a" in global | secure | system) ;; *) return 2 ;; esac
      if [ "$c" = null ]; then tmo 30 adb -s "$s" shell settings delete "$a" "$b"; else tmo 30 adb -s "$s" shell settings put "$a" "$b" "$c"; fi ;;
    airplane) tmo 30 adb -s "$s" shell cmd connectivity airplane-mode "$a" ;;
    wifi) tmo 30 adb -s "$s" shell svc wifi "$a" ;;
    location) tmo 30 adb -s "$s" shell cmd location set-location-enabled "$a" ;;
    bucket) tmo 30 adb -s "$s" shell am set-standby-bucket "$a" "$b" ;;
    battery) tmo 30 adb -s "$s" shell dumpsys battery reset || attached "$s" ;;
    idle) tmo 30 adb -s "$s" shell dumpsys deviceidle unforce || attached "$s" ;;
    perm) tmo 30 adb -s "$s" shell pm "$c" "$a" "$b" ;;
    permflag) tmo 30 adb -s "$s" shell pm clear-permission-flags "$a" "$b" "$c" ;;
    appop) tmo 30 adb -s "$s" shell appops set "$a" "$b" "$c" ;;
    provider) tmo 30 adb -s "$s" shell cmd location providers remove-test-provider "$a" || attached "$s" ;;
    reverse) tmo 30 adb -s "$s" reverse --remove "tcp:$a" || attached "$s" ;;
    forward) tmo 30 adb -s "$s" forward --remove "tcp:$a" || attached "$s" ;;
    gap) tmo 30 adb -s "$s" shell am start -n "$PKG/.MainActivity" --ei app.navcom.debug.SHARING_MINUTES 0 ;;
    *) return 2 ;;
  esac >/dev/null 2>&1
}
undo_file() { # serial [key]: put back (newest first) every line, or the one key; keep what failed
  local s=$1 only=${2:-} f k kind a b c keep
  f=$(pend "$s")
  [ -s "$f" ] || return 0
  keep=$f.keep
  : >"$keep"
  awk '{ l[NR] = $0 } END { for (i = NR; i > 0; i--) print l[i] }' "$f" | while IFS=$'\t' read -r k kind a b c; do
    if [ -n "$only" ] && [ "$k" != "$only" ]; then printf '%s\t%s\t%s\t%s\t%s\n' "$k" "$kind" "$a" "$b" "$c" >>"$keep"; continue; fi
    restore_one "$s" "$kind" "$a" "$b" "$c" || printf '%s\t%s\t%s\t%s\t%s\n' "$k" "$kind" "$a" "$b" "$c" >>"$keep"
  done
  awk '{ l[NR] = $0 } END { for (i = NR; i > 0; i--) print l[i] }' "$keep" >"$f"
  rm -f "$keep"
  [ -s "$f" ] || rm -f "$f"
}
undo() { undo_file "$(ser "$1")" "$2"; }
restore_pending() { # every attached device: what a cut-off run left changed
  local l f n
  for l in $DEVS; do
    f=$(pend "$(ser "$l")")
    [ -s "$f" ] || continue
    n=$(grep -c . "$f")
    undo_file "$(ser "$l")"
    if [ -s "$f" ]; then note "$l: $(grep -c . "$f") of $n settings left by an earlier run could not be put back yet"
    else note "$l: put back $n settings an earlier run had left changed"; fi
  done
}

setting() { # label ns key value
  local was
  was=$(A "$1" shell settings get "$2" "$3" | head -n 1)
  snap "$1" "setting.$3" setting "$2" "$3" "${was:-null}"
  A "$1" shell settings put "$2" "$3" "$4" >/dev/null
}
perm() { # label permission grant|revoke
  local was
  was=$(A "$1" shell dumpsys package "$PKG" | grep -m 1 "$2: granted=" | sed -n 's/.*granted=\([a-z]*\).*/\1/p')
  snap "$1" "perm.$2" perm "$PKG" "$2" "$([ "$was" = true ] && echo grant || echo revoke)"
  A "$1" shell pm "$3" "$PKG" "$2" >/dev/null
}
airplane() { # label on|off
  local was
  was=$(A "$1" shell settings get global airplane_mode_on | head -n 1)
  snap "$1" airplane airplane "$([ "$was" = 1 ] && echo enable || echo disable)"
  A "$1" shell cmd connectivity airplane-mode "$([ "$2" = on ] && echo enable || echo disable)" >/dev/null
}
wifi() { # label on|off (both devices are Wi-Fi only: this is the other way a network is lost)
  local was
  was=$(A "$1" shell settings get global wifi_on | head -n 1)
  snap "$1" wifi wifi "$([ "$was" = 0 ] && echo disable || echo enable)"
  A "$1" shell svc wifi "$([ "$2" = on ] && echo enable || echo disable)" >/dev/null
}
unplugged() { snap "$1" battery battery reset; A "$1" shell dumpsys battery unplug >/dev/null; }
reverse() { snap "$1" "reverse.$2" reverse "$2"; A "$1" reverse "tcp:$2" "tcp:$2" >/dev/null; }

location_on() { # label: location on, and the made-up spot from test providers, so no real place is read
  local l=$1 p mode was
  [ "$(sdk "$l")" -ge 31 ] 2>/dev/null || { echo "Android below 12 has no shell test location provider"; return 1; }
  mode=$(A "$l" shell appops get com.android.shell android:mock_location | sed -n 's/.*MOCK_LOCATION: \([a-z]*\).*/\1/p' | head -n 1)
  snap "$l" appop.mock appop com.android.shell android:mock_location "${mode:-default}"
  A "$l" shell appops set com.android.shell android:mock_location allow >/dev/null || { echo "appops refused the test location"; return 1; }
  for p in gps network fused; do
    snap "$l" "provider.$p" provider "$p"
    A "$l" shell cmd location providers add-test-provider "$p" >"$W/dev/$l.p" 2>&1
    A "$l" shell cmd location providers set-test-provider-enabled "$p" true >>"$W/dev/$l.p" 2>&1
    if grep -q -i -E 'exception|error|unknown' "$W/dev/$l.p"; then echo "the $p test provider was refused"; return 1; fi
  done
  was=$(A "$l" shell cmd location is-location-enabled | head -n 1)
  case "$was" in true | false) snap "$l" location location "$was" ;; esac
  A "$l" shell cmd location set-location-enabled true >/dev/null
}
feed() { # label: the spot every 5 s while the job lives; never logged
  local s
  s=$(ser "$1")
  (while :; do
    tmo 20 adb -s "$s" shell "for p in gps network fused; do cmd location providers set-test-provider-location \$p --location $MOCK_SPOT --accuracy 12; done" >/dev/null 2>&1
    sleep 5
  done) &
  BG="$BG $!"
}
