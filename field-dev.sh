# shellcheck shell=bash
# field-dev.sh: the attached devices, for mac-field. Sourced, never run. Serials stay in $W/dev (deleted at
# the end) and never reach the log or the JSON: a device is d1, d2... Settings change only through
# field-undo.sh, which writes each one down before it changes.

PKG=app.navcom
MOCK_SPOT=12.3456,-45.6789 # open ocean: a made-up spot for the test location provider, nobody's place

ser() { cat "$W/dev/$1.serial"; }
A() { # label adb-args... : output with CRs removed; the adb exit code; ${ATMO:-60}s at most
  local s
  s=$(ser "$1")
  shift
  tmo "${ATMO:-60}" adb -s "$s" "$@" 2>&1 | tr -d '\r'
  return "${PIPESTATUS[0]}"
}
secs() { echo $(($1 * M / 60)); } # a fixed wait, shortened only when a test shortens the minute

dev_list() { # attached and allowed devices, labelled in serial order
  local n=0 s
  mkdir -p "$W/dev"
  DEVS="" UNAUTH=0
  tmo 30 adb devices 2>/dev/null | tr -d '\r' >"$W/dev/list"
  while IFS= read -r s; do
    [ -n "$s" ] || continue
    n=$((n + 1))
    printf '%s\n' "$s" >"$W/dev/d$n.serial"
    DEVS="$DEVS d$n"
  done <<EOF
$(awk -F'\t' 'NF == 2 && $2 == "device" {print $1}' "$W/dev/list" | sort)
EOF
  UNAUTH=$(awk -F'\t' 'NF == 2 && $2 == "unauthorized"' "$W/dev/list" | grep -c .)
  log "devices: $n ready, $UNAUTH not yet allowed (serials not logged)"
}
present() { tmo 20 adb devices 2>/dev/null | tr -d '\r' | awk -F'\t' -v s="$(ser "$1")" '$1 == s && $2 == "device" {f = 1} END {exit !f}'; }
sdk() { A "$1" shell getprop ro.build.version.sdk | head -n 1 | tr -cd '0-9'; }
describe() { # label -> its file of facts, and "maker model" on stdout
  local l=$1 f=$W/dev/$1.facts
  {
    printf 'maker=%s\n' "$(A "$l" shell getprop ro.product.manufacturer | head -n 1)"
    printf 'model=%s\n' "$(A "$l" shell getprop ro.product.model | head -n 1)"
    printf 'android=%s\n' "$(A "$l" shell getprop ro.build.version.release | head -n 1)"
    printf 'sdk=%s\n' "$(sdk "$l")"
    printf 'hid=%s\n' "$(hid "$(ser "$l")")"
  } >"$f"
  printf '%s %s\n' "$(sed -n 's/^maker=//p' "$f")" "$(sed -n 's/^model=//p' "$f")"
}
fact() { sed -n "s/^$2=//p" "$W/dev/$1.facts" 2>/dev/null | head -n 1; }
facts_json() { # label -> {"maker": ..., ...}
  printf '{"maker": %s, "model": %s, "android": %s, "sdk": %s, "id": %s}' "$(js "$(fact "$1" maker)")" \
    "$(js "$(fact "$1" model)")" "$(js "$(fact "$1" android)")" "$(num "$(fact "$1" sdk)")" "$(js "$(fact "$1" hid)")"
}

wake() { A "$1" shell input keyevent KEYCODE_WAKEUP >/dev/null; A "$1" shell wm dismiss-keyguard >/dev/null; sleep "$(secs 1)"; }
dark() { A "$1" shell input keyevent KEYCODE_SLEEP >/dev/null; }
front() { # label: the app in front and resumed (a screen lock with a code stops this)
  wake "$1"
  A "$1" shell am start -n "$PKG/.MainActivity" >/dev/null
  sleep "$(secs 2)"
  A "$1" shell dumpsys activity activities | grep -E 'mResumedActivity|topResumedActivity|ResumedActivity:' | grep -q "$PKG"
}
cdp() { # label action args... : the page's own buttons over DevTools; one JSON line out. With CDP_BROWSER
  # set (an origin), the browser version's tab in Chrome; otherwise the debug app's WebView.
  local l=$1 pid port out sock
  shift
  if [ -n "${CDP_BROWSER:-}" ]; then
    wake "$l"; sock=chrome_devtools_remote
  else
    front "$l" || { echo '{"ok":false,"why":"the app is not in front: the screen may be locked with a code"}'; return 1; }
    pid=$(A "$l" shell pidof "$PKG" | awk 'NR == 1 {print $1}')
    case "$pid" in '' | *[!0-9]*) echo '{"ok":false,"why":"the app is not running"}'; return 1 ;; esac
    sock=webview_devtools_remote_$pid
  fi
  port=$(A "$l" forward tcp:0 "localabstract:$sock" | tail -n 1 | tr -cd '0-9')
  [ -n "$port" ] || { echo '{"ok":false,"why":"no DevTools socket: a release build has none"}'; return 1; }
  snap "$l" "forward.$port" forward "$port"
  out=$(export FIELD_CDP_PREFIX="${CDP_BROWSER:-}"; tmo 110 node "$KIT/field-cdp.mjs" "$port" "$@" 2>>"$LOG" | tail -n 1)
  undo "$l" "forward.$port"
  [ -n "$out" ] || out='{"ok":false,"why":"no answer from the page"}'
  log "$l: $1${CDP_BROWSER:+ (browser)} -> $(printf '%s' "$out" | redact | cut -c 1-300)"
  printf '%s\n' "$out"
  case "$out" in *'"ok":true'*) return 0 ;; *) return 1 ;; esac
}
chrome() { A "$1" shell am start -a android.intent.action.VIEW -d "'$2'" -p com.android.chrome >/dev/null; sleep "$(secs 8)"; }
browser_up() { # the browser version's address: the branch's preview, or the build served from this Mac
  WEBPORT=7460 NOBROWSER="" BROWSER_URL=""
  if [ "$BROWSER" = local ]; then
    (cd "$SRC/web" && exec node scripts/serve-build.mjs --port "$WEBPORT") >>"$LOG" 2>&1 &
    BG="$BG $!"
    BROWSER_URL=http://localhost:$WEBPORT BROWSER_HOW="served from this Mac over the cable (adb reverse), not a real network path"
  else
    case "$(preview_state "$BROWSER")" in
      open) BROWSER_URL=$BROWSER BROWSER_HOW="over real Wi-Fi from the branch's Vercel preview" ;;
      login) NOBROWSER="the preview asks for a Vercel login (deployment protection); not worked around" ;;
      *) NOBROWSER="the preview did not answer" ;;
    esac
  fi
  put browser "${NOBROWSER:-$BROWSER_HOW}"
}
preview_state() { # url -> open, login (Vercel's deployment protection: never worked around) or unreachable
  local r
  r=$(tmo 30 "${MAC_FIELD_CURL:-curl}" -s -o /dev/null -w '%{http_code} %{redirect_url}' "$1/terminal/")
  case "$r" in 200*) echo open ;; 401* | 403* | 30*vercel.com*) echo login ;; *) echo "unreachable (${r%% *})" ;; esac
}
jget() { printf '%s' "$1" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const v=JSON.parse(s)[process.argv[1]];console.log(v===undefined||v===null?"":typeof v==="object"?JSON.stringify(v):v)}catch{console.log("")}})' "$2"; }

install_app() { # label: install -r keeps the data; an incompatible key needs --allow-reinstall (uninstall)
  local l=$1 out
  out=$(ATMO=600 A "$l" install -r "$APK")
  if printf '%s' "$out" | grep -q INSTALL_FAILED_UPDATE_INCOMPATIBLE; then
    [ "$ALLOW_REINSTALL" = 1 ] || { WHY="signed with another key; needs allow_reinstall"; return 1; }
    A "$l" uninstall "$PKG" >/dev/null
    out=$(ATMO=600 A "$l" install "$APK")
    put install "uninstalled first (another key): the app's data on $l was erased"
  else put install "install -r: the app's data kept"; fi
  printf '%s' "$out" | grep -q Success || { WHY="adb install failed"; log "$l: $(printf '%s' "$out" | tail -n 2)"; return 1; }
}

instrumented() { # label: the instrumented tests by am instrument; only the test package is removed after
  local l=$1 f=$RAW/instrument-$1.txt
  ATMO=600 A "$l" install -r -t "$TAPK" >/dev/null || { put instrumented '={"ran": false}'; return; }
  ATMO=900 A "$l" shell am instrument -w -r "$PKG.test/androidx.test.runner.AndroidJUnitRunner" >"$f"
  A "$l" uninstall "$PKG.test" >/dev/null
  put instrumented "=$(awk '
    /^INSTRUMENTATION_STATUS: class=/ { c = substr($0, index($0, "=") + 1) }
    /^INSTRUMENTATION_STATUS: test=/ { t = substr($0, index($0, "=") + 1) }
    /^INSTRUMENTATION_STATUS_CODE: / { k = $2; if (k == 1) next; n++
      if (k == -1 || k == -2) { f++; if (f <= 20) bad = bad (f > 1 ? ", " : "") "\"" c "#" t "\"" } else if (k == -3 || k == -4) s++ }
    /^INSTRUMENTATION_RESULT: shortMsg=/ { crash = 1 }
    END { printf "{\"ran\": true, \"total\": %d, \"failed\": %d, \"skipped\": %d, \"crashed\": %s, \"failed_names\": [%s]}", n, f + crash, s, crash ? "true" : "false", bad }' "$f")"
}
