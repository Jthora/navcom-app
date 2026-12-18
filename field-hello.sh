# shellcheck shell=bash
# field-hello.sh: hello (what this Mac has, changing nothing) and restore (put back what a cut-off run left
# changed on a device). Sourced by mac-field.

job_hello() {
  local ok=1 v maj l pend_n
  put kit "=$(printf '{"version": %s, "checked": %s}' "$VERSION" "$([ -f "$KIT/SHA256SUMS" ] && echo true || echo false)")"
  [ -f "$KIT/SHA256SUMS" ] || note "the kit has no SHA256SUMS, so its files were not checked (MAC-FIELD-SETUP.md, step 3)"
  for v in git node npm java adb; do command -v "$v" >/dev/null 2>&1 || { ok=0; note "$v was not found (field.conf, or the PATH mac-job hands over)"; }; done
  if command -v node >/dev/null 2>&1; then
    v=$(node --version 2>&1 | head -n 1)
    put tools.node "$v"
    node -e 'process.exit(typeof WebSocket === "function" ? 0 : 1)' 2>/dev/null || { ok=0; note "this Node has no built-in WebSocket: the device jobs need Node 22.4 or newer"; }
    maj=$(printf '%s' "$v" | sed -n 's/^v\([0-9]*\).*/\1/p')
    [ "${maj:-0}" = 22 ] || note "Navcom's .nvmrc pins Node 22; its npm scripts refuse another major"
  fi
  command -v java >/dev/null 2>&1 && put tools.java "$(java -version 2>&1 | head -n 1)"
  command -v adb >/dev/null 2>&1 && put tools.adb "$(adb version 2>&1 | head -n 1)"
  put tools.java_home "${JAVA_HOME:-}"
  put tools.android_home "${ANDROID_HOME:-}"
  [ -n "${ANDROID_HOME:-}" ] && [ -d "$ANDROID_HOME" ] || { ok=0; note "no Android SDK found (ANDROID_HOME in field.conf)"; }
  if command -v git >/dev/null 2>&1; then
    tmo 60 git ls-remote --heads "$ORIGIN" 'relay/*' main 2>/dev/null | awk '{ sub("refs/heads/", "", $2); print $2 "=" $1 }' >"$W/heads"
    sed 's/=\(........\).*/=\1/' "$W/heads" >"$W/heads8"
    put origin.heads "$(tr '\n' ' ' <"$W/heads8")"
    [ -s "$W/heads" ] || note "origin answered with no main and no relay/* branch (offline, or not pushed yet)"
    previews
  fi
  if command -v adb >/dev/null 2>&1; then
    dev_list
    put devices_waiting_for_allow "=$UNAUTH"
    for l in $DEVS; do
      describe "$l" >/dev/null
      put "devices.$l" "=$(facts_json "$l")"
      put "devices.$l.navcom" "$(A "$l" shell pm path "$PKG" | grep -q '^package:' && echo installed || echo absent)"
      A "$l" shell dumpsys package "$PKG" | grep -q 'DEBUGGABLE' && put "devices.$l.debuggable" '=true'
      if [ "$(fact "$l" maker | tr '[:upper:]' '[:lower:]')" = xiaomi ]; then
        put "devices.$l.usb_debugging_security_settings" "$(A "$l" shell getprop persist.security.adbinput | head -n 1)"
      fi
      pend_n=$(grep -c . "$(pend "$(ser "$l")")" 2>/dev/null)
      [ "${pend_n:-0}" -gt 0 ] && note "$l has $pend_n settings left changed by a cut-off run: mac-field restore"
    done
    [ -n "$DEVS" ] || note "no device ready: the device jobs will be skipped"
  fi
  [ $ok = 1 ] || { STEP_FAILED=hello; return 1; }
}

job_restore() {
  local f left=0
  need adb || return $?
  dev_list
  restore_pending
  for f in "$FIELD_HOME"/pending/*.tsv; do
    [ -s "$f" ] || continue
    left=$((left + $(grep -c . "$f")))
    put "pending.$(basename "$f" .tsv)" "=$(grep -c . "$f")"
  done
  put settings_still_changed "=$left"
  [ $left = 0 ] || { STEP_FAILED=restore; note "attach the device(s) named under pending (by hash) and run restore again"; return 1; }
}

previews() { # each relay/* head's Vercel preview (from GitHub's public deployments), and whether it is open
  local repo name sha url
  case "$ORIGIN" in https://github.com/*) repo=${ORIGIN#https://github.com/}; repo=${repo%.git} ;; *) return 0 ;; esac
  grep '^relay/' "$W/heads" | while IFS='=' read -r name sha; do
    # shellcheck disable=SC2016
    url=$(tmo 60 node -e '(async () => {
      const [repo, sha] = process.argv.slice(1), h = { headers: { "user-agent": "mac-field" } };
      const ds = await (await fetch(`https://api.github.com/repos/${repo}/deployments?ref=${sha}`, h)).json();
      for (const d of Array.isArray(ds) ? ds : []) {
        const st = await (await fetch(d.statuses_url, h)).json();
        const ok = (Array.isArray(st) ? st : []).find((x) => x.state === "success" && x.environment_url);
        if (ok) { console.log(ok.environment_url.replace(/\/$/, "")); return; }
      }
    })().catch(() => {})' "$repo" "$sha" 2>/dev/null)
    if [ -z "$url" ]; then put "previews.$name" "none recorded on GitHub yet"
    else put "previews.$name" "$url ($(preview_state "$url"))"; fi
  done
}
