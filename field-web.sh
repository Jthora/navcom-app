# shellcheck shell=bash
# field-web.sh: web-engines, tier 2. Sourced by mac-field. The site built as it deploys, the full web vitest,
# then Playwright on Chromium (the suite, the journeys, the slow-network journeys), WebKit (the suite as an
# iPhone 13, and test:journeys:iphone) and Firefox (the suite and the journeys). WebKit green is what the
# approved deploy waits on, so it is reported on its own.

# Firefox has no config in the repository: this one is written into the checkout for the run (git clean
# removes it next time). Firefox has no isMobile, so the phone is a phone-sized window, and the desktop
# project keeps the one desktop spec, as playwright.config.ts does.
FIREFOX_CONFIG="import { devices } from '@playwright/test';
import base from './playwright.config';
import relay from './playwright.relay.config';
const phone = { ...devices['Desktop Firefox'], viewport: { width: 393, height: 851 }, hasTouch: true };
const journeys = process.env.FIELD_SET === 'journeys';
export default {
  ...(journeys ? relay : base),
  projects: journeys
    ? [{ name: 'firefox', use: phone }]
    : [
        { name: 'firefox-phone', testIgnore: /root-console\\.spec\\.ts/, use: phone },
        { name: 'firefox-desktop', testMatch: /root-console\\.spec\\.ts/, use: { ...devices['Desktop Firefox'], viewport: { width: 1280, height: 900 } } }
      ]
};
"

pw() { # engine set [VAR=value...] -- cmd... : one Playwright run, its JSON report summed into the result
  local engine=$1 set=$2 rep rc
  shift 2
  local envs=()
  while [ $# -gt 0 ] && [ "$1" != -- ]; do envs+=("$1"); shift; done
  shift
  rep=$W/pw-$engine-$set.json
  rm -f "$rep"
  step "$engine $set" "$SRC/web" env PLAYWRIGHT_JSON_OUTPUT_FILE="$rep" ${envs[@]+"${envs[@]}"} "$@" --reporter=list,json
  rc=$?
  if [ -s "$rep" ] && node "$KIT/field-sum.mjs" pw "$rep" >"$rep.sum" 2>>"$LOG"; then
    put "engines.$engine.$set" "@$rep.sum"
  else
    put "engines.$engine.$set" "=$(printf '{"ran": false, "exit": %s}' "$(num "$rc")")"
    note "$engine $set wrote no report (exit $rc)"
  fi
  [ $rc -eq 124 ] && return 124
  [ $rc -eq 0 ] && return 0
  FAILS="$FAILS $engine/$set"
  STEP_FAILED=""
  return 0
}

job_web_engines() {
  local rc green
  FAILS=""
  need node npm || return $?
  checkout_ref || return $?
  info_versions
  step "npm ci" "$SRC" npm ci || return $?
  step "core build" "$SRC" npm --prefix packages/core run build || return $?
  step "web build" "$SRC/web" npm run build || return $?
  step "prune" "$SRC/web" npm run prune || return $?
  step "car" "$SRC/web" npm run car || return $?
  step "well-known" "$SRC/web" npm run wellknown || return $?
  step "vitest (the full web suite)" "$SRC/web" npm test
  rc=$?
  [ $rc -eq 124 ] && return 124
  if node "$KIT/field-sum.mjs" vitest "$SRC/web/.vitest.json" >"$W/vitest.sum" 2>>"$LOG"; then put vitest "@$W/vitest.sum"
  else put vitest '={"ran": false}'; note "vitest wrote no report"; fi
  [ $rc -eq 0 ] || FAILS="$FAILS vitest"
  STEP_FAILED=""
  step "playwright browsers" "$SRC/web" npx playwright install chromium webkit firefox || return $?
  printf '%s' "$FIREFOX_CONFIG" >"$SRC/web/playwright.field-firefox.config.ts"

  pw chromium suite -- npx playwright test || return 124
  pw chromium journeys -- npm run test:journeys -- || return 124
  pw chromium slow-network JOURNEY_THROTTLE=1 -- npm run test:journeys -- || return 124
  pw webkit suite -- npx playwright test --config playwright.webkit.config.ts || return 124
  pw webkit journeys -- npm run test:journeys:iphone -- || return 124
  pw firefox suite -- npx playwright test --config playwright.field-firefox.config.ts || return 124
  pw firefox journeys FIELD_SET=journeys "JOURNEY_DEVICE=Desktop Firefox" -- npx playwright test journey --config playwright.field-firefox.config.ts --workers=1 || return 124

  green=$(node -e '
    const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).engines?.webkit ?? {};
    const ok = (x) => x && x.ran !== false && x.failed === 0 && x.passed > 0;
    console.log(ok(r.suite) && ok(r.journeys) ? "true" : "false");' "$RESULT" 2>>"$LOG")
  put webkit_green "=${green:-false}"
  put notes_for_reading '=["The slow-network run throttles Chromium only (the journey harness applies it through Chromium DevTools).", "Firefox journeys run as Desktop Firefox (1280 wide): the harness passes the Pixel 5 descriptor, whose isMobile Firefox refuses.", "Playwright WebKit is close to Safari, not the same: a short look in real Safari on the Mac is by hand."]'
  if [ -n "$FAILS" ]; then STEP_FAILED=$(printf '%s' "$FAILS" | sed 's/^ //'); return 1; fi
  return 0
}

info_versions() {
  put tools "=$(printf '{"node": %s, "npm": %s}' "$(js "$(node --version 2>&1 | head -n 1)")" "$(js "$(npm --version 2>&1 | head -n 1)")")"
}
