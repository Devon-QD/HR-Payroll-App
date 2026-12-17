#!/usr/bin/env bash
# The install stack's backup helper. Finds this stack's own app and database
# (by Compose project, whatever the stack is called), then for as long as it
# runs:
#   - every few seconds carries out what was asked for in Settings → Backups
#     (hr-backup-poll.sh: back up now, test, restore), and
#   - once a night makes the encrypted backup (hr-backup.sh), and
#   - installs a new version when Settings → Updates → Install asks
#     (hr-update.sh): it downloads the release into /state/code, builds it,
#     restarts the app, then swaps itself for the new version. The stack's
#     settings reach it through its environment (docker-compose.install.yml).
set -uo pipefail
umask 077

STATE=/state
BACKUPS=/backups
POLL_SECONDS="${POLL_SECONDS:-5}"
BACKUP_HOUR_UTC="${BACKUP_HOUR_UTC:-6}"
[[ "$BACKUP_HOUR_UTC" =~ ^([01]?[0-9]|2[0-3])$ ]] || BACKUP_HOUR_UTC=6
BACKUP_HOUR_UTC=$((10#$BACKUP_HOUR_UTC))
export HR_BACKUP_CONFIG="$STATE/backup.env"

log() { echo "[$(date -u +%FT%TZ)] helper: $*"; }
stop() { log "stopping"; exit 0; }
trap stop TERM INT

mkdir -p "$STATE" "$BACKUPS"
# The app (another user) lists and downloads the encrypted bundles in here.
chmod 755 "$BACKUPS"
mkdir -p "$BACKUPS/daily" "$BACKUPS/weekly" "$BACKUPS/monthly"
chmod 755 "$BACKUPS/daily" "$BACKUPS/weekly" "$BACKUPS/monthly"

# --- Passphrase: never in the backups folder, which the app can read ----------
if [ -n "${BACKUP_PASSPHRASE:-}" ]; then
  printf '%s' "$BACKUP_PASSPHRASE" > "$STATE/passphrase"
elif [ ! -s "$STATE/passphrase" ]; then
  head -c 32 /dev/urandom | base64 | tr -d '\n' > "$STATE/passphrase"
  log "made a backup passphrase for this install. Read it with 'docker exec <this container> cat $STATE/passphrase' and keep a copy off the server."
fi
unset BACKUP_PASSPHRASE

# --- This stack's containers ---------------------------------------------------
PROJECT=""
for _ in $(seq 30); do
  PROJECT="$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$(hostname)" 2>/dev/null || true)"
  [ -n "$PROJECT" ] && break
  sleep 2
done
[ -n "$PROJECT" ] || { log "can't find this stack; is /var/run/docker.sock mounted?"; sleep 30; exit 1; }
SELF_IMAGE="$(docker inspect -f '{{.Image}}' "$(hostname)")"
SELF_STATE="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/state"}}{{.Name}}{{end}}{{end}}' "$(hostname)")"

service() { docker ps -a --filter "label=com.docker.compose.project=$PROJECT" --filter "label=com.docker.compose.service=$1" --filter "label=com.docker.compose.oneoff=False" --format '{{.Names}}' | head -1; }
volume() { docker inspect -f "{{range .Mounts}}{{if eq .Destination \"$2\"}}{{.Name}}{{end}}{{end}}" "$1" 2>/dev/null; }
db_env() { docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$DB" | sed -n "s/^$1=//p" | head -1; }

# Writes backup.env for the scripts; fails until the app and database exist.
configure() {
  local app uploads restore
  DB="$(service postgres)"; app="$(service app)"
  [ -n "$DB" ] && [ -n "$app" ] || return 1
  uploads="$(volume "$app" /app/uploads)"; restore="$(volume "$app" /app/restore-incoming)"
  [ -n "$uploads" ] && [ -n "$restore" ] || return 1
  {
    printf '%s=%q\n' DB_CONTAINER "$DB" APP_CONTAINER "$app" DB_NAME "$(db_env POSTGRES_DB)" DB_USER "$(db_env POSTGRES_USER)" \
      UPLOADS_VOLUME "$uploads" RESTORE_VOLUME "$restore" BACKUP_ROOT "$BACKUPS" PASSPHRASE_FILE "$STATE/passphrase" \
      HELPER_IMAGE "$SELF_IMAGE" USB_REQUIRED false SMB_LOCAL 1 POLL_KINDS "BACKUP TEST RESTORE UPDATE" \
      UPDATE_REPO "$STATE/code" UPDATE_PROJECT "$PROJECT" HELPER_STATE_VOLUME "$SELF_STATE"
  } > "$STATE/backup.env.new" && mv "$STATE/backup.env.new" "$STATE/backup.env"
}

# The first night starts after today's hour, not the moment the stack is made.
[ -s "$STATE/last-nightly" ] || { [ "$((10#$(date -u +%H)))" -ge "$BACKUP_HOUR_UTC" ] && date -u +%F > "$STATE/last-nightly"; }

log "watching $PROJECT; nightly backup at ${BACKUP_HOUR_UTC}:00 UTC"
while true; do
  if configure; then
    /opt/hr/hr-backup-poll.sh
    TODAY="$(date -u +%F)"
    if [ "$((10#$(date -u +%H)))" -ge "$BACKUP_HOUR_UTC" ] && [ "$(cat "$STATE/last-nightly" 2>/dev/null)" != "$TODAY" ]; then
      echo "$TODAY" > "$STATE/last-nightly"
      log "nightly backup"
      /opt/hr/hr-backup.sh >> "$BACKUPS/backup.log" 2>&1 || log "nightly backup needs attention; see backup.log"
    fi
  fi
  touch "$STATE/alive"
  sleep "$POLL_SECONDS" & wait $!
done
