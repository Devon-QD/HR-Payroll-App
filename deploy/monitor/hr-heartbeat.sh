#!/usr/bin/env bash
# hr-heartbeat.sh: tells an outside watcher that the HR app is working.
#
# Every 5 minutes (cron) this checks the sign-in page and the database. If both
# are fine it opens the watcher's private link; if not, it opens the link's
# /fail address so the alert goes out at once. If the server, its power or its
# internet is down nothing is sent at all, and the watcher warns by itself.
#
# Nothing about the app, staff or pay is sent: only the link is opened.
#
# The link is kept in HEARTBEAT_URL_FILE (mode 600). No file: does nothing.
# "hr-heartbeat.sh --test-alert" sends a failure on purpose, to prove that the
# warning arrives; the next good check clears it.
set -uo pipefail

HEARTBEAT_URL_FILE="${HEARTBEAT_URL_FILE:-$HOME/.config/hr-secrets/heartbeat-url}"
APP_URL="${APP_URL:-https://127.0.0.1/login}"
DB_CONTAINER="${DB_CONTAINER:-turhc-connect-postgres}"
TRIES="${TRIES:-3}"
WAIT="${WAIT:-20}"

[ -s "$HEARTBEAT_URL_FILE" ] || exit 0
url="$(head -1 "$HEARTBEAT_URL_FILE" | tr -d '[:space:]')"
case "$url" in https://*) ;; *) echo "heartbeat: the saved link must start with https://" >&2; exit 2 ;; esac

send() { curl -fsS --max-time 15 --retry 3 -o /dev/null "$1"; }
app_works() {
  [ "$(curl -sk --max-time 15 -o /dev/null -w '%{http_code}' "$APP_URL")" = 200 ] &&
    timeout 15 docker exec "$DB_CONTAINER" pg_isready -q
}

if [ "${1:-}" = "--test-alert" ]; then send "$url/fail"; exit; fi

# An update restarts the app for a few seconds, so one miss is not a failure.
for try in $(seq 1 "$TRIES"); do
  if app_works; then send "$url"; exit; fi
  [ "$try" = "$TRIES" ] || sleep "$WAIT"
done
echo "[$(date -u +%FT%TZ)] heartbeat: the app or its database did not answer"
send "$url/fail"
