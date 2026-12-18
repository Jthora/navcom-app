# shellcheck shell=bash
# field-lib.sh: helpers shared by mac-field's jobs. Sourced by mac-field, never run. bash 3.2, BSD tools.

NL='
'
now() { date +%s; }
utc() { date -u +%Y-%m-%dT%H:%M:%SZ; }
json_esc() { # stdin -> one JSON string: valid UTF-8, no control characters
  if command -v iconv >/dev/null 2>&1; then iconv -c -f UTF-8 -t UTF-8 2>/dev/null; else cat; fi |
    tr '\t' ' ' | tr -d '\000-\010\013-\037\177' | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' |
    awk 'BEGIN { printf "\"" } NR > 1 { printf "\\n" } { printf "%s", $0 } END { printf "\"" }'
}
js() { printf '%s' "$1" | json_esc; }
jsn() { if [ -n "$1" ]; then js "$1"; else printf 'null'; fi; }
num() { case "$1" in '' | *[!0-9]*) printf '0' ;; *) printf '%d' "$((10#$1))" ;; esac; }
log() { [ -n "${LOG:-}" ] && printf '%s %s\n' "$(date -u +%H:%M:%S)" "$*" >>"$LOG"; return 0; }
note() { NOTES="$NOTES$(printf '%s' "$1" | tr '\n\r\t' '   ')$NL"; log "note: $1"; }

# Coordinates never leave the Mac: long decimals, lat/lon/geo values. What is posted passes through this.
redact() {
  sed -E -e 's/-?[0-9]{1,3}\.[0-9]{4,}/[x]/g' -e 's/([Gg][Ee][Oo]:)[^ ;&"]+/\1[x]/g' \
    -e 's/([Ll][Aa][Tt]([Ii][Tt][Uu][Dd][Ee])?|[Ll][Oo][Nn][Gg]?([Ii][Tt][Uu][Dd][Ee])?|[Ll][Nn][Gg])(["=: ]+)[^ ,;&"]+/\1\4[x]/g'
}

stop_group() { # pid: its whole process group, gently first
  local i=0
  kill -TERM -- "-$1" 2>/dev/null || kill -TERM "$1" 2>/dev/null
  while kill -0 "$1" 2>/dev/null && [ $i -lt 15 ]; do sleep 1; i=$((i + 1)); done
  kill -KILL -- "-$1" 2>/dev/null
  return 0
}

left() { echo $((DEADLINE - $(now))); }
nap() { # seconds: sleep, but never past the job's time limit (124 if it was reached)
  local s=$1 l
  l=$(left)
  [ "$l" -gt 0 ] || return 124
  [ "$s" -le "$l" ] || { sleep "$l"; return 124; }
  sleep "$s"
}

run_limited() { # secs out dir cmd... -> the command's code, or 124 at the limit; its own process group
  local secs=$1 out=$2 dir=$3 end rc naps=0
  shift 3
  end=$(($(now) + secs))
  set -m
  (cd "$dir" && exec nice -n 10 "$@") </dev/null >>"$out" 2>&1 &
  CUR_PID=$!
  set +m
  while kill -0 "$CUR_PID" 2>/dev/null; do
    if [ "$(now)" -ge "$end" ]; then stop_group "$CUR_PID"; wait "$CUR_PID" 2>/dev/null; CUR_PID=""; return 124; fi
    if [ $naps -lt 20 ]; then sleep 0.1; naps=$((naps + 1)); else sleep 1; fi
  done
  wait "$CUR_PID"
  rc=$?
  kill -TERM -- "-$CUR_PID" 2>/dev/null
  CUR_PID=""
  return $rc
}

tmo() { # secs cmd... : a short command with a limit, output to the caller's stdout (124 at the limit)
  local secs=$1 pid n=0
  shift
  "$@" &
  pid=$!
  while kill -0 "$pid" 2>/dev/null; do
    if [ $n -ge $((secs * 5)) ]; then kill -TERM "$pid" 2>/dev/null; sleep 1; kill -KILL "$pid" 2>/dev/null; wait "$pid" 2>/dev/null; return 124; fi
    sleep 0.2; n=$((n + 1))
  done
  wait "$pid"
}

step() { # label dir cmd... : one build or test command, logged, under what is left of the time limit
  local label=$1 dir=$2 l rc
  shift 2
  l=$(left)
  if [ "$l" -le 0 ]; then STEP_FAILED=$label; return 124; fi
  [ -d "$dir" ] || { STEP_FAILED=$label; note "$label: no folder $(basename "$dir")"; return 1; }
  log "== $label (${l}s left)"
  run_limited "$l" "$LOG" "$dir" "$@"
  rc=$?
  log "== $label: exit $rc"
  if [ $rc -ne 0 ]; then
    [ -n "$STEP_FAILED" ] || STEP_FAILED=$label
    [ $rc -eq 124 ] && note "the time limit was reached during: $label"
  fi
  return $rc
}

need() {
  local t
  for t in "$@"; do
    command -v "$t" >/dev/null 2>&1 || { FORCED=error; STEP_FAILED=tools; note "$t was not found (see MAC-FIELD-SETUP.md, field.conf)"; return 5; }
  done
}

sha256_of() { if command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | awk '{print $1}'; else sha256sum "$1" | awk '{print $1}'; fi; }
hid() { printf '%s' "$1" | { if command -v shasum >/dev/null 2>&1; then shasum -a 256; else sha256sum; fi; } | cut -c 1-10; }

load_conf() { # KEY=value lines, never run; owned by this user and writable by nobody else
  local f=$FIELD_HOME/field.conf line k v perm uid path_re='^/[A-Za-z0-9 ._/+@-]*$' url_re='^https://[A-Za-z0-9.-]+/[A-Za-z0-9._/-]+$'
  [ -f "$f" ] || return 0
  # shellcheck disable=SC2012,SC2046
  set -- $(ls -ln "$f" 2>/dev/null)
  perm=${1:-} uid=${3:-}
  case "$perm" in ?????w* | ????????w*) note "ignored field.conf: others may write to it"; return 0 ;; esac
  [ "$uid" = "$(id -u)" ] || { note "ignored field.conf: not owned by $(id -un)"; return 0; }
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in '' | '#'*) continue ;; esac
    k=${line%%=*} v=${line#*=}
    v=${v#\"} v=${v%\"}
    case "$k" in
      JAVA_HOME | ANDROID_HOME | NODE_DIR) if [[ $v =~ $path_re ]]; then eval "C_$k=\$v"; else note "ignored $k in field.conf"; fi ;;
      ORIGIN) if [[ $v =~ $url_re ]] || [[ $v =~ $path_re ]]; then C_ORIGIN=$v; else note "ignored ORIGIN in field.conf"; fi ;;
      *) note "ignored an unknown key in field.conf: $k" ;;
    esac
  done <"$f"
}

setup_env() {
  C_JAVA_HOME="" C_ANDROID_HOME="" C_NODE_DIR="" C_ORIGIN=""
  load_conf
  [ -n "$C_JAVA_HOME" ] && JAVA_HOME=$C_JAVA_HOME
  if [ -z "${JAVA_HOME:-}" ] && [ -x /usr/libexec/java_home ]; then JAVA_HOME=$(/usr/libexec/java_home -v 21 2>/dev/null || true); fi
  [ -n "$C_ANDROID_HOME" ] && ANDROID_HOME=$C_ANDROID_HOME
  [ -n "${ANDROID_HOME:-}" ] || ANDROID_HOME=${ANDROID_SDK_ROOT:-}
  for d in /opt/homebrew/share/android-commandlinetools "$HOME/Library/Android/sdk"; do
    [ -n "${ANDROID_HOME:-}" ] || { [ -d "$d" ] && ANDROID_HOME=$d; }
  done
  PATH="${C_NODE_DIR:+$C_NODE_DIR:}${JAVA_HOME:+$JAVA_HOME/bin:}${ANDROID_HOME:+$ANDROID_HOME/platform-tools:}$PATH:/opt/homebrew/bin:/usr/local/bin"
  export PATH JAVA_HOME ANDROID_HOME
  [ -n "${ANDROID_HOME:-}" ] && export ANDROID_SDK_ROOT=$ANDROID_HOME
  ORIGIN=${C_ORIGIN:-https://github.com/Jthora/navcom-app}
  export GIT_TERMINAL_PROMPT=0 NPM_CONFIG_AUDIT=false NPM_CONFIG_FUND=false NPM_CONFIG_UPDATE_NOTIFIER=false
  export GRADLE_OPTS="-Dorg.gradle.daemon=false${GRADLE_OPTS:+ $GRADLE_OPTS}"
  unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE ANDROID_SERIAL
}

g() { git -c core.hooksPath=/dev/null -c advice.detachedHead=false -C "$SRC" "$@"; }

checkout_ref() { # the ref from origin, never a bundle; a clean tree at that commit
  local hex_re='^[0-9a-f]{7,40}$' c=""
  need git || return $?
  if [ ! -d "$SRC/.git" ]; then
    step "clone origin" "$FIELD_HOME" git -c core.hooksPath=/dev/null clone -q --no-checkout "$ORIGIN" "$SRC" || { FORCED=error; return 5; }
  fi
  g remote set-url origin "$ORIGIN" >/dev/null 2>&1
  if [[ $REF =~ $hex_re ]]; then
    step "fetch origin" "$SRC" git -c core.hooksPath=/dev/null fetch -q --no-tags origin '+refs/heads/*:refs/remotes/origin/*'
    c=$(g rev-parse -q --verify "$REF^{commit}" 2>/dev/null)
  fi
  if [ -z "$c" ]; then
    step "fetch $REF" "$SRC" git -c core.hooksPath=/dev/null fetch -q --no-tags origin "+refs/heads/$REF:refs/remotes/origin/$REF" ||
      { FORCED=error; STEP_FAILED=ref; note "$REF is not a branch on origin (push it, e.g. as relay/<name>), nor a commit it holds"; return 5; }
    c=$(g rev-parse -q --verify "refs/remotes/origin/$REF^{commit}" 2>/dev/null)
  fi
  [ -n "$c" ] || { FORCED=error; STEP_FAILED=ref; note "the ref $REF did not resolve to a commit"; return 5; }
  COMMIT=$c
  if ! g checkout -q -f --detach "$COMMIT" >>"$LOG" 2>&1 || ! g clean -ffdxq >>"$LOG" 2>&1; then
    FORCED=error; STEP_FAILED=checkout; note "could not check out $COMMIT"; return 5
  fi
  log "== $REF is $COMMIT"
}

put() { node "$KIT/field-sum.mjs" put "$RESULT" "$@" 2>>"$LOG" || log "put $1 failed"; }
