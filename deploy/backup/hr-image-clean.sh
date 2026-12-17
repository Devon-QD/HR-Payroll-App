#!/usr/bin/env bash
# hr-image-clean.sh [--dry-run] — free the disk space earlier versions leave
# behind, keeping only the version that is running. hr-update.sh runs this
# after each successful update; it can also be run by hand.
#
# Removes HR app images older than the running one. Keeps:
#   - any image a container uses, running or stopped (staging, other installs)
#   - any image tagged :local, the tag a stack starts from
#   - images newer than the running one (a build waiting to be released)
# Then trims Docker's build cache to the newest CLEAN_CACHE_KEEP (default 10gb;
# "off" leaves it alone), so the next build is still quick.
# Other apps' images, volumes, databases and backups are never touched.
set -uo pipefail

CONFIG="${HR_BACKUP_CONFIG:-$HOME/.config/hr-backup/backup.env}"
# shellcheck disable=SC1090
[ -f "$CONFIG" ] && . "$CONFIG"
APP_CONTAINER="${APP_CONTAINER:-turhc-connect-app}"
CLEAN_CACHE_KEEP="${CLEAN_CACHE_KEEP:-10gb}"
BUILD_LOCK="${HOST_GUARD_LOCK:-$HOME/.local/state/host-guard/build.lock}"
DRY=""
case "${1:-}" in --dry-run) DRY=1 ;; "") ;; *) echo "usage: hr-image-clean.sh [--dry-run]" >&2; exit 2 ;; esac

log() { echo "[$(date -u +%FT%TZ)] clean-up: $*"; }

# Never during a build. hr-update.sh already holds the lock in the webhook way.
if [ -z "$DRY" ] && [ -z "${HR_BUILD_LOCK_HELD:-}" ] && [ -d "$(dirname "$BUILD_LOCK")" ]; then
  exec 9>"$BUILD_LOCK"
  flock -w 120 9 || { log "skipped, a build is running. The next update cleans up."; exit 0; }
fi

[ "$(docker inspect -f '{{.State.Running}}' "$APP_CONTAINER" 2>/dev/null)" = "true" ] \
  || { log "skipped, $APP_CONTAINER isn't running."; exit 1; }
LIVE="$(docker inspect -f '{{.Image}}' "$APP_CONTAINER")"
LIVE_AT="$(docker image inspect -f '{{.Created}}' "$LIVE" 2>/dev/null)"
[ -n "$LIVE_AT" ] || { log "skipped, the running image couldn't be read."; exit 1; }
# If the containers can't all be read, stop: an image in use might look unused.
CONTAINERS="$(docker ps -aq)" || { log "skipped, Docker didn't answer."; exit 1; }
# shellcheck disable=SC2086
USED="$(docker inspect -f '{{.Image}}' $CONTAINERS)" || { log "skipped, the containers changed meanwhile."; exit 1; }

removed=0
for id in $(docker images -aq --no-trunc | sort -u); do
  # An HR app image is known by its start script and user, not by its name:
  # replaced images have no name (and only -a lists them).
  info="$(docker image inspect -f '{{json .Config.Entrypoint}}|{{.Config.User}}|{{.Created}}|{{join .RepoTags " "}}' "$id" 2>/dev/null)" || continue
  IFS='|' read -r entry user created tags <<< "$info"
  [ "$entry" = '["/app/deploy/docker-entrypoint.sh"]' ] && [ "$user" = "nextjs" ] || continue
  [[ "$created" < "$LIVE_AT" ]] || continue
  grep -qxF "$id" <<< "$USED" && continue
  case " $tags " in *":local "*) continue ;; esac
  if [ -n "$DRY" ]; then
    log "would remove ${id:7:12} ${tags:-(no name)} from $created"; removed=$((removed + 1)); continue
  fi
  # By name first, then by ID. Never forced, so Docker refuses one in use.
  # shellcheck disable=SC2086
  if docker rmi ${tags:-"$id"} >/dev/null 2>&1; then removed=$((removed + 1)); else log "couldn't remove ${id:7:12} ${tags:-(no name)}"; fi
done

if [ "$CLEAN_CACHE_KEEP" != "off" ]; then
  # Portainer and plain builds use "default"; safe-build.sh has its own builder.
  for b in $(docker buildx ls --format '{{.Name}}' 2>/dev/null | grep -E '^(default|host-guard-capped-[0-9]+[a-z]+)$' | sort -u); do
    if [ -n "$DRY" ]; then log "would trim the $b build cache to $CLEAN_CACHE_KEEP"; continue; fi
    if [ "$b" = default ]; then
      out="$(docker buildx prune --builder "$b" -a -f --max-used-space "$CLEAN_CACHE_KEEP" 2>&1)" \
        && log "$b build cache trimmed ($(tail -1 <<< "$out" | tr -s '[:space:]' ' '))" || log "couldn't trim the $b build cache"
      continue
    fi
    # safe-build stops its builder after each build (it holds about 1.4 GB of
    # RAM), and a stopped builder can't be trimmed. Start it, trim it and stop
    # it again, all while holding the host build lock; skip while a build runs.
    lock="${HOST_GUARD_LOCK:-$HOME/.local/state/host-guard/build.lock}"
    out="$( (
      flock -n 9 || { echo "a build is running"; exit 3; }
      docker buildx inspect --bootstrap --builder "$b" >/dev/null 2>&1 || { echo "couldn't start it"; exit 1; }
      rc=0; docker buildx prune --builder "$b" -a -f --max-used-space "$CLEAN_CACHE_KEEP" 2>&1 || rc=$?
      docker buildx stop "$b" >/dev/null 2>&1 || true
      exit "$rc"
    ) 9>"$lock")" && rc=0 || rc=$?
    case "$rc" in
      0) log "$b build cache trimmed ($(tail -1 <<< "$out" | tr -s '[:space:]' ' ')); builder stopped again" ;;
      3) log "$b build cache not trimmed: a build is running" ;;
      *) log "couldn't trim the $b build cache: $(tail -1 <<< "$out")" ;;
    esac
  done
fi
if [ -n "$DRY" ]; then verb="would remove"; else verb="removed"; fi
log "$verb $removed old image(s); free disk: $(df -h --output=avail / | tail -1 | tr -d ' ')"
