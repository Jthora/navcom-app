# shellcheck shell=bash
# field-drill.sh: drill-member (tier 4) and long-night (tier 5), the members' side. Sourced by mac-field.
# A timeline in UTC from the job's plan: each member step on its device at its time, and between steps an
# observation of every device, each with its UTC time, for the box to score with its own log. Nothing here
# reads a position. The long night runs on real location, rounded by the app; what is posted is redacted,
# and the raw lines stay on the Mac (0600). Steps that need a person say so ("by hand").

iso() { date -u -r "$1" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d "@$1" +%Y-%m-%dT%H:%M:%SZ; }
record() { # the body of one JSON object: stamped now, kept raw, and redacted into the live file
  local line
  line="{\"at\": \"$(utc)\", $1}"
  printf '%s\n' "$line" >>"$RAW/observations.jsonl"
  printf '%s\n' "$line" | redact >>"$LIVE"
}
role() { cat "$W/dev/role-$1"; }

observe() { # role: what adb reads without waking the screen
  local r=$1 l b pid was svc nt air scr why=""
  l=$(role "$r")
  present "$l" || { record "\"device\": \"$r\", \"kind\": \"observe\", \"present\": false"; return; }
  b=$(A "$l" shell dumpsys battery)
  scr=$(A "$l" shell dumpsys power | sed -n 's/.*mWakefulness=\([A-Za-z]*\).*/\1/p' | head -n 1)
  pid=$(A "$l" shell pidof "$PKG" | awk 'NR == 1 {print $1}' | tr -cd '0-9')
  was=$(cat "$W/dev/role-$r.pid" 2>/dev/null)
  printf '%s' "$pid" >"$W/dev/role-$r.pid"
  if [ -n "$was" ] && [ "$pid" != "$was" ]; then
    why=$(A "$l" shell dumpsys activity exit-info "$PKG" | sed -n 's/.*reason=\([^ ]*\).*/\1/p' | head -n 1)
  fi
  svc=$(A "$l" shell dumpsys activity services "$PKG" | grep -c SharingService)
  nt=$(A "$l" shell dumpsys notification | grep -c "pkg=$PKG")
  air=$(A "$l" shell settings get global airplane_mode_on | head -n 1)
  record "\"device\": \"$r\", \"kind\": \"observe\", \"present\": true, \"battery\": $(num "$(printf '%s\n' "$b" | sed -n 's/^ *level: *//p' | head -n 1)"), \"plugged\": $([ "$(printf '%s\n' "$b" | grep -c -E '(AC|USB|Wireless) powered: true')" -gt 0 ] && echo true || echo false), \"temp_c10\": $(num "$(printf '%s\n' "$b" | sed -n 's/^ *temperature: *//p' | head -n 1)"), \"screen\": $(jsn "$scr"), \"app_running\": $([ -n "$pid" ] && echo true || echo false), \"app_restarted\": $([ -n "$was" ] && [ "$pid" != "$was" ] && echo true || echo false), \"last_exit\": $(jsn "$why"), \"sharing_service\": $([ "$svc" -gt 0 ] && echo true || echo false), \"notification\": $([ "$nt" -gt 0 ] && echo true || echo false), \"airplane\": $([ "$air" = 1 ] && echo true || echo false)"
}
observe_all() { local r; for r in $ROLES; do observe "$r"; done; }
until_time() { # epoch: wait for it, observing every device when an observation is due
  local t=$1 n
  while [ "$(now)" -lt "$t" ]; do
    if [ "$(now)" -ge "$NEXT_OBS" ]; then observe_all; NEXT_OBS=$((NEXT_OBS + OBS_S)); continue; fi
    n=$NEXT_OBS
    [ "$t" -lt "$n" ] && n=$t
    nap $((n - $(now) > 0 ? n - $(now) : 1)) || return 124
  done
}

do_step() { # epoch role action args...
  local t=$1 r=$2 act=$3 a1=${4:-} a2=${5:-} a3=${6:-} l out="" ok=true say="" i=0 CDP_BROWSER
  l=$(role "$r")
  CDP_BROWSER=$(cat "$W/dev/role-$r.browser" 2>/dev/null) # the browser version in Chrome, for this member
  if [ "$act" != plug ] && [ "$act" != unplug ] && [ "$act" != note ] && ! present "$l"; then
    record "\"device\": \"$r\", \"kind\": \"step\", \"do\": \"$act\", \"planned\": \"$(iso "$t")\", \"ok\": false, \"note\": \"the device is not attached\""
    STEPS_BAD=$((STEPS_BAD + 1))
    return
  fi
  case "$act" in
    open) if [ -n "$CDP_BROWSER" ]; then chrome "$l" "$CDP_BROWSER/terminal/"; else front "$l" || ok=false; fi ;;
    join | rejoin)
      if [ -n "$CDP_BROWSER" ]; then chrome "$l" "$CDP_BROWSER${a1#https://navcom.app}"
      else A "$l" shell am start -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d "'$a1'" -p "$PKG" >/dev/null; fi
      sleep 3
      out=$(cdp "$l" join "$a2") || ok=false
      say="join link opened (its fragment is not logged)" ;;
    sign-on) out=$(cdp "$l" sign-on "$a1" "$a2" "$a3") || ok=false ;;
    profile | burn) out=$(cdp "$l" "$act" "$a1") || ok=false ;;
    check-in | share-start | share-stop | distress-stop | wipe | observe-ui) out=$(cdp "$l" "$([ "$act" = observe-ui ] && echo state || echo "$act")") || ok=false ;;
    distress-hold) out=$(cdp "$l" distress-hold "$a1") || ok=false ;;
    airplane-on) airplane "$l" on ;;
    airplane-off) airplane "$l" off ;;
    wifi-off) wifi "$l" off ;;
    wifi-on) wifi "$l" on ;;
    screen-off) dark "$l" ;;
    screen-on) wake "$l" ;;
    observe) observe "$r"; return ;;
    note) say=$a1 ;;
    unplug) say="by hand on the Mac: unplug device $r now, and note the time" ;;
    plug)
      while ! present "$l" && [ $i -lt $((a1 * 60)) ]; do nap 15 || break; i=$((i + 15)); done
      present "$l" || ok=false
      say="waited for device $r to be plugged back in" ;;
  esac
  case "$act" in check-in | share-start | share-stop | sign-on | profile | burn | wipe | join | rejoin | observe-ui | distress-stop) dark "$l" ;; esac
  [ "$ok" = true ] || STEPS_BAD=$((STEPS_BAD + 1))
  record "\"device\": \"$r\", \"kind\": \"step\", \"do\": \"$act\", \"planned\": \"$(iso "$t")\", \"ok\": $ok, \"screen\": ${out:-null}, \"note\": $(jsn "$say")"
}

job_drill() { # drill-member | long-night
  local k t r act a1 a2 a3 m l n d start end
  need adb node || return $?
  node "$KIT/field-plan.mjs" "$JOB" "$W/plan.json" >"$W/plan.txt" 2>"$W/plan.err" || { FORCED=refused; note "$(head -c 300 "$W/plan.err")"; return 2; }
  start=$(awk -F'\t' '$1 == "start" {print $2}' "$W/plan.txt")
  end=$(awk -F'\t' '$1 == "end" {print $2}' "$W/plan.txt")
  OBS_S=$(awk -F'\t' '$1 == "observe" {print $2}' "$W/plan.txt")
  [ "$TIMEOUT_GIVEN" = 1 ] || { DEADLINE=$((end + 1800)); TIMEOUT_S=$((DEADLINE - START_S)); }
  put start "$(iso "$start")"; put end "$(iso "$end")"
  dev_list
  for l in $DEVS; do describe "$l" | tr '[:upper:]' '[:lower:]' >"$W/dev/$l.name"; done
  ROLES=""
  while IFS=$'\t' read -r -u 8 k r m b; do
    [ "$k" = device ] || continue
    m=$(printf '%s' "$m" | tr '[:upper:]' '[:lower:]') n=0
    for l in $DEVS; do case "$(cat "$W/dev/$l.name")" in *"$m"*) n=$((n + 1)); printf '%s' "$l" >"$W/dev/role-$r" ;; esac; done
    [ $n = 1 ] || { FORCED=skipped; STEP_FAILED=devices; note "device $r: $n attached devices match \"$m\"; exactly one must"; return 4; }
    ROLES="$ROLES $r"
    if [ -n "$b" ]; then # a member on the browser version, from the branch's preview over real Wi-Fi
      d=$(preview_state "$b")
      [ "$d" = open ] || { FORCED=error; STEP_FAILED=preview; note "device $r's preview: $([ "$d" = login ] && echo "it asks for a Vercel login (deployment protection); not worked around. The operator can turn protection off for previews, or give $r the app" || echo "$d")"; return 5; }
      printf '%s' "$b" >"$W/dev/role-$r.browser"
      put "devices.$r.version" "browser, from the preview over Wi-Fi"
    fi
    put "devices.$r" "=$(facts_json "$(role "$r")")"
    put "devices.$r.label" "$(role "$r")"
  done 8<"$W/plan.txt"
  restore_pending
  if [ "$(awk -F'\t' '$1 == "location" {print $2}' "$W/plan.txt")" = mock ]; then
    for r in $ROLES; do
      if d=$(location_on "$(role "$r")"); then feed "$(role "$r")"; else note "device $r: $d; its location is off for the drill"; A "$(role "$r")" shell cmd location set-location-enabled false >/dev/null; fi
    done
    put location "test provider, a made-up spot"
  else
    put location "real, rounded by the app; never read here"
  fi
  STEPS_BAD=0 NEXT_OBS=$start
  until_time "$start" || return 124
  while IFS=$'\t' read -r -u 8 k t r act a1 a2 a3; do
    [ "$k" = step ] || continue
    until_time "$t" || return 124
    do_step "$t" "$r" "$act" "$a1" "$a2" "$a3"
  done 8<"$W/plan.txt"
  until_time "$end" || return 124
  observe_all
  node "$KIT/field-sum.mjs" obs "$LIVE" >"$W/obs.json" 2>>"$LOG" && put observations "@$W/obs.json"
  put steps_not_ok "=$STEPS_BAD"
  [ "$STEPS_BAD" = 0 ] || { STEP_FAILED="$STEPS_BAD step(s) did not finish"; return 1; }
}
