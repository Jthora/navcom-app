# shellcheck shell=bash
# field-run.sh: how a mac-field run ends, whatever ends it: the trap stops what runs, puts every device
# setting back, redacts the log, frees the lock, and prints the one JSON result. Sourced, never run.

emit() {
  local res=null tail='""' esc dur=0 out notes
  if [ -n "$RESULT" ] && [ -s "$RESULT" ] && node "$KIT/field-sum.mjs" redact "$RESULT" 2>/dev/null; then res=$(cat "$RESULT"); fi
  esc=$(printf '%s' "$HOME" | sed 's/[][\\.*^$|]/\\&/g')
  [ -n "$LOG" ] && [ -f "$LOG" ] && tail=$(tail -n 120 "$LOG" | cut -c 1-300 | sed "s|$esc|~|g" | json_esc)
  [ -n "$START_S" ] && dur=$(($(now) - START_S))
  notes=$(printf '%s' "$NOTES" | redact | awk 'NF' | { first=1; printf '['; while IFS= read -r l; do [ $first = 1 ] || printf ', '; js "$l"; first=0; done; printf ']'; })
  out=$(printf '{\n "tool": "mac-field",\n "version": %s,\n "id": %s,\n "job": %s,\n "ref": %s,\n "commit": %s,\n "status": %s,\n "exit_code": %s,\n "failed_step": %s,\n "allow_reinstall": %s,\n "started": %s,\n "finished": %s,\n "duration_s": %s,\n "time_limit_s": %s,\n "result": %s,\n "notes": %s,\n "log_path": %s,\n "raw_path": %s,\n "log_tail": %s\n}' \
    "$VERSION" "$(jsn "$ID")" "$(jsn "$JOB")" "$(jsn "$REF")" "$(jsn "$COMMIT")" "$(js "$R_STATUS")" "$(num "$R_EXIT")" \
    "$(jsn "$STEP_FAILED")" "$([ "$ALLOW_REINSTALL" = 1 ] && echo true || echo false)" "$(jsn "$STARTED")" "$(js "$(utc)")" \
    "$(num "$dur")" "$(num "$TIMEOUT_S")" "$res" "$notes" "$(jsn "${LOG:+$RUN/log.txt}")" "$(jsn "$RAW")" "$tail")
  [ -n "$RUN" ] && [ -d "$RUN" ] && printf '%s\n' "$out" >"$RUN/result.json" && rm -f "$RESULT"
  printf '%s\n' "$out" >&3
}

cleanup() { # any ending: stop what runs, put every device back, redact the log, free the lock
  local p l
  [ -n "$CUR_PID" ] && stop_group "$CUR_PID"
  for p in $WORKERS; do stop_group "$p"; done
  for p in $BG; do kill "$p" 2>/dev/null; done
  if [ -n "$W" ] && [ -d "$W/dev" ]; then
    for l in $DEVS; do
      [ -f "$W/dev/$l.serial" ] || continue
      undo_file "$(ser "$l")"
      [ -s "$(pend "$(ser "$l")")" ] && note "$l: some settings could not be put back yet (unplugged?); run mac-field restore once it is attached"
    done
  fi
  if [ -n "$LOG" ] && [ -f "$LOG" ]; then redact <"$LOG" >"$LOG.r" && mv "$LOG.r" "$LOG"; fi
  [ -n "$W" ] && [ -d "$W" ] && { chmod -R u+w "$W" 2>/dev/null; rm -rf "$W"; }
  [ "$LOCKED" = 1 ] && rm -rf "$FIELD_HOME/lock" && LOCKED=0
  return 0
}
finish() { # status exit [note]
  [ "$FINISHED" = 1 ] && exit "$R_EXIT"
  FINISHED=1 R_STATUS=$1 R_EXIT=$2
  [ $# -ge 3 ] && [ -n "$3" ] && note "$3"
  trap - INT TERM HUP
  log "finish: status=$R_STATUS exit=$R_EXIT"
  cleanup
  emit
  exit "$R_EXIT"
}
