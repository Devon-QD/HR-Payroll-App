#!/usr/bin/env bash
# hr-update.sh RUN_ID — install the released version asked for in
# Settings → Updates. Started by hr-backup-poll.sh.
#
#   1. Checks that the version asked for is still the newest one on GitHub.
#   2. Checks Docker Hub will let this server download the base images
#      (anonymous servers get 100 a hour), then backs up the install
#      (hr-backup.sh) and stops if either fails.
#   3. Waits for a free build slot and enough memory on this server.
#      When the server can't start yet (Docker Hub's limit, short of memory,
#      another build, GitHub out of reach), the request goes back in line and
#      hr-backup-poll.sh tries again every 5 minutes, for UPDATE_RETRY_MINUTES.
#   4. Starts the update one of two ways (backup.env):
#        UPDATE_WEBHOOK_FILE  a file (mode 600) holding the Portainer stack's
#                             webhook address; Portainer pulls and rebuilds.
#        UPDATE_REPO + UPDATE_STACK_ENV
#                             a folder for this script's own copy of the code
#                             (downloaded the first time) and the install's
#                             stack.env, for an install without Portainer.
#        UPDATE_REPO + UPDATE_PROJECT
#                             the same from inside an install's helper
#                             container (deploy/backup/helper): the stack's
#                             settings come from the helper's environment and
#                             UPDATE_PROJECT names its Compose project. After
#                             the app, the helper swaps itself for the new
#                             version too (HELPER_STATE_VOLUME).
#   5. Waits until the app reports the new version, and records the result.
#      If Docker Hub refuses a download meanwhile, it says so at once.
#   6. Removes earlier versions' images and old build cache (hr-image-clean.sh).
# A build that fails leaves the running version in place.
#
#   hr-update.sh --ready   exit 0 when one of the two ways is set up.
set -Eeuo pipefail
umask 077

CONFIG="${HR_BACKUP_CONFIG:-$HOME/.config/hr-backup/backup.env}"
# shellcheck disable=SC1090
[ -f "$CONFIG" ] && . "$CONFIG"
DB_CONTAINER="${DB_CONTAINER:-turhc-connect-postgres}"
APP_CONTAINER="${APP_CONTAINER:-turhc-connect-app}"
DB_NAME="${DB_NAME:-turhc_connect}"
DB_USER="${DB_USER:-turhc_connect}"
BACKUP_ROOT="${BACKUP_ROOT:-$HOME/backups/hr-payroll}"
UPDATE_WEBHOOK_FILE="${UPDATE_WEBHOOK_FILE:-}"
UPDATE_REPO="${UPDATE_REPO:-}"
UPDATE_STACK_ENV="${UPDATE_STACK_ENV:-}"
UPDATE_PROJECT="${UPDATE_PROJECT:-}"
HELPER_STATE_VOLUME="${HELPER_STATE_VOLUME:-}"
UPDATE_REMOTE="${UPDATE_REMOTE:-https://github.com/Devon-QD/HR-Payroll-App.git}"
UPDATE_BRANCH="${UPDATE_BRANCH:-deploy/ubuntu-portainer}"
UPDATE_RELEASE_URL="${UPDATE_RELEASE_URL:-https://raw.githubusercontent.com/Devon-QD/HR-Payroll-App/deploy/ubuntu-portainer/release.json}"
UPDATE_MIN_MEM_MIB="${UPDATE_MIN_MEM_MIB:-4096}"
UPDATE_WAIT_SECONDS="${UPDATE_WAIT_SECONDS:-1500}"
# Downloads from Docker Hub an update may need (base images); fewer left = wait.
UPDATE_MIN_HUB_PULLS="${UPDATE_MIN_HUB_PULLS:-10}"
# How long after Install a request that can't start yet keeps being retried.
UPDATE_RETRY_MINUTES="${UPDATE_RETRY_MINUTES:-180}"
GUARD="$HOME/.local/lib/host-guard/safe-build.sh"
BUILD_LOCK="${HOST_GUARD_LOCK:-$HOME/.local/state/host-guard/build.lock}"
HERE="$(dirname "$(readlink -f "$0")")"
# shellcheck source=hr-backup-lib.sh
. "$HERE/hr-backup-lib.sh"

way() {
  if [ -n "$UPDATE_WEBHOOK_FILE" ]; then
    [ -s "$UPDATE_WEBHOOK_FILE" ] && echo webhook
  elif [ -n "$UPDATE_REPO" ] && [ -n "$UPDATE_STACK_ENV" ]; then
    [ -s "$UPDATE_STACK_ENV" ] && command -v git >/dev/null && echo compose
  elif [ -n "$UPDATE_REPO" ] && [ -n "$UPDATE_PROJECT" ]; then
    [ -n "${INSTANCE_NAME:-}" ] && command -v git >/dev/null && echo compose
  fi
  return 0
}
WAY="$(way)"
if [ "${1:-}" = "--ready" ]; then [ -n "$WAY" ]; exit $?; fi

RUN_ID="${1:-}"
[[ "$RUN_ID" =~ ^[A-Za-z0-9_-]{1,64}$ ]] || { echo "usage: hr-update.sh RUN_ID | --ready" >&2; exit 2; }

log() { echo "[$(date -u +%FT%TZ)] $*"; logger -t hr-update -- "$*" 2>/dev/null || true; }
progress() { record_run "$RUN_ID" RUNNING started=1 "detail=$1"; log "$1"; }
FINISHED=""
finish() { # finish STATUS MESSAGE
  FINISHED=1
  # The database may be restarting with the stack: make sure this is written.
  for _ in $(seq 30); do
    record_run "$RUN_ID" "$1" finished=1 "detail=$2"
    [ "$(echo "SELECT status FROM core.backup_runs WHERE id = '$RUN_ID';" | db_sql 2>/dev/null || true)" = "$1" ] && break
    sleep 5
  done
  log "$1: $2"
}
fail() { finish FAILED "$1"; exit 1; }
trap '[ -n "$FINISHED" ] || finish FAILED "The update stopped unexpectedly. See update.log on the server."' EXIT

running_version() {
  docker exec "$APP_CONTAINER" node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>r.json()).then(h=>{if(h.status==='ok'&&h.db==='up')console.log('v'+h.build.version)}).catch(()=>process.exit(1))" 2>/dev/null || true
}

# Downloads this server may still make from Docker Hub this hour, or nothing
# when Docker Hub can't be asked. Asking doesn't use one up.
docker_hub_left() {
  local token
  token="$(curl -fsS --max-time 15 'https://auth.docker.io/token?service=registry.docker.io&scope=repository:ratelimitpreview/test:pull' 2>/dev/null \
    | python3 -I -c 'import json,sys; print(json.load(sys.stdin)["token"])' 2>/dev/null)" || return 0
  [ -n "$token" ] || return 0
  printf 'header = "Authorization: Bearer %s"\n' "$token" \
    | curl -sI --max-time 15 -K - https://registry-1.docker.io/v2/ratelimitpreview/test/manifests/latest 2>/dev/null \
    | tr -d '\r' | sed -n 's/^ratelimit-remaining: *\([0-9]*\).*/\1/Ip' | head -1 || true
}
HUB_REFUSED="Docker Hub refused to let this server download what the update needs (too many downloads from this server this hour)."
# Since SINCE (epoch seconds), did Docker refuse a download with "429 Too Many
# Requests"? Only where this script can read Docker's log (journalctl).
docker_refused_since() {
  command -v journalctl >/dev/null || return 1
  # grep reads it all (not -q), so pipefail doesn't see journalctl cut off.
  journalctl -u docker --since "@$1" --no-pager -q 2>/dev/null | grep '429 Too Many Requests' >/dev/null
}

TARGET="$(echo "SELECT \"uploadName\" FROM core.backup_runs WHERE id = '$RUN_ID' AND kind = 'UPDATE' AND status = 'REQUESTED';" | db_sql)"
[[ "$TARGET" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "The request didn't name a version."
[ -n "$WAY" ] || fail "Updating from the app isn't set up on this server."

# The server can't start the update yet (REASON). Soon after Install, put the
# request back in line for hr-backup-poll.sh to try again in 5 minutes;
# after UPDATE_RETRY_MINUTES, give up.
wait_and_retry() { # wait_and_retry REASON
  local age hours=$(( (UPDATE_RETRY_MINUTES + 59) / 60 ))
  age="$(echo "SELECT floor(extract(epoch FROM now() - \"requestedAt\") / 60)::int FROM core.backup_runs WHERE id = '$RUN_ID';" | db_sql 2>/dev/null || true)"
  if [[ "$age" =~ ^[0-9]+$ ]] && [ "$age" -lt "$UPDATE_RETRY_MINUTES" ]; then
    record_run "$RUN_ID" REQUESTED "detail=$1 The update is waiting and nothing was changed: the server tries again by itself every 5 minutes, for up to $hours hours after Install was pressed."
    FINISHED=1
    log "Waiting to try again: $1"
    exit 0
  fi
  fail "$1 Nothing was changed. The server kept trying for $hours hours; press Install again later."
}
enough_memory() { [ "$(awk '$1=="MemAvailable:"{print int($2/1024)}' /proc/meminfo)" -ge "$UPDATE_MIN_MEM_MIB" ]; }
WAS="$(running_version)"

progress "Checking the release on GitHub."
LATEST="$(curl -fsS --max-time 20 "$UPDATE_RELEASE_URL" 2>/dev/null | python3 -I -c 'import json,sys; print(json.load(sys.stdin)["tag"])' 2>/dev/null || true)"
[ -n "$LATEST" ] || wait_and_retry "The server couldn't reach GitHub."
[ "$LATEST" = "$TARGET" ] || fail "GitHub now has $LATEST, not $TARGET. Nothing was changed. Check for updates again."
if [ "$WAS" = "$TARGET" ]; then finish OK "$TARGET was already installed."; exit 0; fi

LEFT="$(docker_hub_left || true)"
if [ -n "$LEFT" ] && [ "$LEFT" -lt "$UPDATE_MIN_HUB_PULLS" ]; then
  wait_and_retry "Docker Hub is limiting downloads from this server right now ($LEFT left this hour)."
fi
# Checked before the backup too, so waiting doesn't make a backup each time.
enough_memory || wait_and_retry "The server is short of memory."

progress "Backing up before the update."
BEFORE="$(date +%s)"
# Exit 2 = saved and checked on the server, but a USB or network copy didn't work.
rc=0; env -u BACKUP_RUN_ID "$HERE/hr-backup.sh" >> "$BACKUP_ROOT/backup.log" 2>&1 || rc=$?
python3 -I - "$BACKUP_ROOT/last-status.json" "$BEFORE" <<'PY' || fail "The backup failed, so the update wasn't started. Nothing was changed."
import json, os, sys
path, before = sys.argv[1], int(sys.argv[2])
ok = os.path.getmtime(path) >= before - 1 and "local backup verified" in json.load(open(path)).get("detail", "")
sys.exit(0 if ok else 1)
PY
[ "$rc" = 0 ] || [ "$rc" = 2 ] || fail "The backup failed, so the update wasn't started. Nothing was changed."

progress "Waiting until the server has room to build."
at_least() { [ -n "$1" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | head -1)" = "$2" ]; } # at_least VERSION WANTED
for _ in $(seq 30); do enough_memory && break; sleep 20; done
enough_memory || wait_and_retry "The server is short of memory."

if [ "$WAY" = "webhook" ]; then
  # Held while Portainer builds, so nothing else on this server builds too.
  if [ -d "$(dirname "$BUILD_LOCK")" ]; then
    exec 9>"$BUILD_LOCK"
    flock -w 900 9 || wait_and_retry "Another build is running on the server."
    export HR_BUILD_LOCK_HELD=1
  fi
  progress "Installing $TARGET. The app restarts when it is ready."
  STARTED="$(date +%s)"
  # The address is a secret: passed on stdin, never on the command line or in a log.
  rc=0; code="$(printf 'url = "%s"\n' "$(tr -d '\r\n' < "$UPDATE_WEBHOOK_FILE")" | curl -sk --max-time 60 -o /dev/null -w '%{http_code}' -X POST -K -)" || rc=$?
  # 28 = Portainer took the request but is still working on it after a minute.
  [ "$rc" = 28 ] && code=202
  case "$code" in 2??) ;; *) fail "Portainer didn't accept the update (answer ${code:-none}). Nothing was changed." ;; esac
else
  if [ ! -e "$UPDATE_REPO" ]; then
    git init -q "$UPDATE_REPO" || fail "The server couldn't make a folder for the new version. Nothing was changed."
  fi
  [ -e "$UPDATE_REPO/.git" ] || fail "The server's folder for the code holds something else. Nothing was changed."
  [ -z "$(git -C "$UPDATE_REPO" status --porcelain --untracked-files=no)" ] || fail "The server's copy of the code has local changes. Nothing was changed."
  git -C "$UPDATE_REPO" fetch -q --depth 1 "$UPDATE_REMOTE" "refs/heads/$UPDATE_BRANCH" || fail "The server couldn't download the new version. Nothing was changed."
  git -C "$UPDATE_REPO" show FETCH_HEAD:release.json | grep -q "\"$TARGET\"" || fail "The downloaded code isn't $TARGET. Nothing was changed."
  git -C "$UPDATE_REPO" checkout -q --detach FETCH_HEAD || fail "The server couldn't switch to the new version. Nothing was changed."
  if [ -n "$UPDATE_STACK_ENV" ]; then
    INSTANCE="$(sed -n 's/^INSTANCE_NAME=//p' "$UPDATE_STACK_ENV" | head -1)"
  else
    INSTANCE="$INSTANCE_NAME"
  fi
  [[ "$INSTANCE" =~ ^[a-z0-9][a-z0-9-]{1,30}$ ]] || fail "The install's settings don't name it."
  progress "Building $TARGET. The app keeps running meanwhile."
  STARTED="$(date +%s)"
  if [ -x "$GUARD" ]; then
    build=("$GUARD" --wait 900 -- -q -t "hr-app-$INSTANCE:local" .)
  else
    build=(docker build -q -t "hr-app-$INSTANCE:local" .)
  fi
  if ! (cd "$UPDATE_REPO" && "${build[@]}"); then
    [ "$(docker_hub_left || true)" = 0 ] && wait_and_retry "$HUB_REFUSED The app is still on ${WAS:-the previous version}."
    fail "The new version couldn't be built. The app is still on ${WAS:-the previous version}."
  fi
  # Inside the helper: build its own new version too, swapped in at the end.
  NEW_HELPER=""
  if [ -n "$UPDATE_PROJECT" ] && [ -n "$HELPER_STATE_VOLUME" ]; then
    if (cd "$UPDATE_REPO" && docker build -q -f deploy/backup/helper/Dockerfile -t "hr-helper-$INSTANCE:local" .) >/dev/null; then
      NEW_HELPER="hr-helper-$INSTANCE:local"
    else
      log "the helper's new version couldn't be built; the app is updated and the helper stays as it is"
    fi
  fi
  progress "Installing $TARGET. The app restarts now."
  OVERRIDE="$(mktemp --suffix=.yml)"
  printf 'services:\n  app:\n    pull_policy: never\n' > "$OVERRIDE"
  COMPOSE=(docker compose -f "$UPDATE_REPO/docker-compose.install.yml" -f "$OVERRIDE")
  [ -n "$UPDATE_PROJECT" ] && COMPOSE+=(-p "$UPDATE_PROJECT")
  [ -n "$UPDATE_STACK_ENV" ] && COMPOSE+=(--env-file "$UPDATE_STACK_ENV")
  up=0; "${COMPOSE[@]}" up -d --no-build app edge || up=$?
  rm -f "$OVERRIDE"
  [ "$up" = 0 ] || fail "The new version was built but couldn't be started. Check the app's containers on the server."
fi

# Replaces the helper this script runs in with NEW_HELPER. A container can't
# recreate itself (it would stop halfway), so a short-lived one made from the
# new image does it a few seconds after this script has finished. It gets the
# stack's settings by name from this environment and the code from the
# helper's own volume.
swap_helper() {
  local names args=() n
  names="$(grep -o '\${[A-Z_][A-Z0-9_]*' "$UPDATE_REPO/docker-compose.install.yml" | cut -c3- | sort -u)"
  for n in $names; do [ -n "${!n+x}" ] && args+=(-e "$n"); done
  # shellcheck disable=SC2016
  if docker run -d --rm --name "$UPDATE_PROJECT-helper-swap" --network none \
      -v /var/run/docker.sock:/var/run/docker.sock -v "$HELPER_STATE_VOLUME:/state" \
      -e "SWAP_PROJECT=$UPDATE_PROJECT" "${args[@]}" "$NEW_HELPER" sh -c '
        sleep 15
        printf "services:\n  helper:\n    pull_policy: never\n" > /tmp/override.yml
        docker compose -p "$SWAP_PROJECT" -f /state/code/docker-compose.install.yml -f /tmp/override.yml up -d --no-deps --no-build helper' >/dev/null; then
    log "the helper restarts in its new version in a few seconds"
  else
    log "the helper's new version couldn't be started; it stays as it is until the stack is next redeployed"
  fi
}

DEADLINE=$(( $(date +%s) + UPDATE_WAIT_SECONDS ))
while [ "$(date +%s)" -lt "$DEADLINE" ]; do
  NOW="$(running_version)"
  if at_least "$NOW" "$TARGET"; then
    finish OK "Updated from ${WAS:-an earlier version} to $NOW."
    # The result is already recorded: a failed clean-up never fails the update.
    if [ -x "$HERE/hr-image-clean.sh" ]; then "$HERE/hr-image-clean.sh" || true; fi
    [ -n "${NEW_HELPER:-}" ] && swap_helper
    exit 0
  fi
  # Portainer gives up at once when Docker Hub refuses a download, and says
  # nothing back: don't wait the whole time for a version that isn't coming.
  if docker_refused_since "$STARTED"; then
    [ -n "$NOW" ] && wait_and_retry "$HUB_REFUSED The app is still on $NOW."
    fail "$HUB_REFUSED The app isn't answering: check its containers on the server. Its data was backed up first."
  fi
  sleep 10
done
NOW="$(running_version)"
if [ -n "$NOW" ]; then
  fail "$TARGET didn't start in time. The app is still on $NOW; the server's build log says why."
fi
fail "The app hasn't come back after the update. Its data was backed up first. Check the app's containers on the server."
