#!/usr/bin/env bash
# hr-backup-poll.sh — picks up "Test drive and share" and "Back up now" from
# Settings → Backups (rows in core.backup_runs with status REQUESTED).
# Runs every 5 minutes from cron; does nothing when nothing is waiting.
#   TEST:   checks the USB drive can be found and opened, and writes, reads
#           and deletes a small file on the network folder. No backup made.
#   BACKUP: runs hr-backup.sh for that request (same as the nightly one).
#   RESTORE: runs hr-restore.sh for an uploaded backup (Restore from a backup).
#   UPDATE: runs hr-update.sh (Settings → Updates → Install).
# It also gives the app a copy of the backup passphrase (share_passphrase_with_app)
# for system administrators to see in Settings → Backups, and keeps marker rows fresh, so the app knows requests are picked up
# (BACKUP_HELPER) and that it can offer Install (UPDATE_HELPER, when updates
# are set up here). POLL_KINDS limits which requests it carries out.
set -uo pipefail
umask 077

CONFIG="${HR_BACKUP_CONFIG:-$HOME/.config/hr-backup/backup.env}"
# shellcheck disable=SC1090
[ -f "$CONFIG" ] && . "$CONFIG"
DB_CONTAINER="${DB_CONTAINER:-turhc-connect-postgres}"
APP_CONTAINER="${APP_CONTAINER:-turhc-connect-app}"
DB_NAME="${DB_NAME:-turhc_connect}"
DB_USER="${DB_USER:-turhc_connect}"
BACKUP_ROOT="${BACKUP_ROOT:-$HOME/backups/hr-payroll}"
USB_BACKUP_LABEL="${USB_BACKUP_LABEL:-HRBACKUP}"
USB_BACKUP_PATH="${USB_BACKUP_PATH:-}"
PASSPHRASE_FILE="${PASSPHRASE_FILE:-$HOME/.config/hr-backup/passphrase}"
HERE="$(dirname "$(readlink -f "$0")")"
# shellcheck source=hr-backup-lib.sh
. "$HERE/hr-backup-lib.sh"

log() { echo "[$(date -u +%FT%TZ)] $*"; logger -t hr-backup-poll -- "$*" 2>/dev/null || true; }

[ "$(docker inspect -f '{{.State.Running}}' "$DB_CONTAINER" 2>/dev/null)" = "true" ] || exit 0
mkdir -p "$BACKUP_ROOT"
exec 8>"$BACKUP_ROOT/.poll.lock"
flock -n 8 || exit 0

# The app shows the backup passphrase to system administrators (after a
# two-step check, audited) beside each download. It reads a copy from its own
# /app/backup-secret volume, readable only by the app's user (1001); the
# original stays here. Written only when missing or changed, through stdin so
# it never appears in a process list. Never in a backup: only the uploads
# volume is backed up.
share_passphrase_with_app() {
  [ -s "$PASSPHRASE_FILE" ] || return 0
  [ "$(docker inspect -f '{{.State.Running}}' "$APP_CONTAINER" 2>/dev/null)" = "true" ] || return 0
  local want have
  want="$(sha256sum < "$PASSPHRASE_FILE" | cut -d' ' -f1)"
  have="$(docker exec -u 0 "$APP_CONTAINER" sh -c 'sha256sum < /app/backup-secret/passphrase' 2>/dev/null | cut -d' ' -f1)"
  [ "$want" = "$have" ] && return 0
  if docker exec -u 0 -i "$APP_CONTAINER" sh -c '
      set -e; umask 077; d=/app/backup-secret; mkdir -p "$d"; chmod 755 "$d"
      t="$d/.passphrase.$$"; cat > "$t"; chown 1001:1001 "$t"; chmod 400 "$t"; mv -f "$t" "$d/passphrase"' < "$PASSPHRASE_FILE"; then
    log "shared the backup passphrase with the app"
  else
    log "could not share the backup passphrase with the app"
  fi
}
share_passphrase_with_app

# Which requests this copy carries out. An install with the helper container
# (docker-compose.install.yml) leaves only UPDATE to the server's cron.
POLL_KINDS="${POLL_KINDS:-BACKUP TEST RESTORE UPDATE}"
handles() { case " $POLL_KINDS " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }

if handles RESTORE; then
  mark_helper BACKUP_HELPER
  # Only one poller runs at a time (the lock above) and hr-restore.sh holds its
  # own lock, so a restore still marked as running here was cut off.
  if flock -n "$BACKUP_ROOT/.restore.lock" true; then
    db_sql >/dev/null 2>&1 <<'SQL' || true
UPDATE core.backup_runs SET status = 'FAILED', "finishedAt" = now(), detail = 'Not restored: the restore was interrupted on the server.', "updatedAt" = now()
WHERE kind = 'RESTORE' AND status = 'RUNNING' AND "updatedAt" < now() - interval '2 minutes';
SQL
  fi
fi

if handles UPDATE; then
  if "$HERE/hr-update.sh" --ready 2>/dev/null; then mark_helper UPDATE_HELPER; fi
  # An update still marked as running here was cut off the same way, e.g. by a
  # server restart (hr-update.sh holds the poll lock while it runs). Soon after
  # Install, put it back in line: it starts again below, and finishes at once
  # if the new version came up anyway. Later than that, close it.
  db_sql -v retry="${UPDATE_RETRY_MINUTES:-180}" >/dev/null 2>&1 <<'SQL' || true
UPDATE core.backup_runs SET status = 'REQUESTED', detail = 'The update was interrupted (the server may have restarted). It starts again by itself.', "updatedAt" = now()
WHERE kind = 'UPDATE' AND status = 'RUNNING' AND "requestedAt" > now() - make_interval(mins => :'retry'::int);
UPDATE core.backup_runs SET status = 'FAILED', "finishedAt" = now(), detail = 'The update was interrupted. Check which version is running, then try again.', "updatedAt" = now()
WHERE kind = 'UPDATE' AND status = 'RUNNING';
SQL
fi

# Oldest waiting request (ids are app-generated cuids: letters and digits).
REQ="$(db_sql -v kinds="$POLL_KINDS" <<'SQL' 2>/dev/null || true
SELECT id || '|' || kind FROM core.backup_runs
WHERE status = 'REQUESTED' AND kind = ANY (string_to_array(:'kinds', ' ')) AND "requestedAt" > now() - interval '1 day'
ORDER BY "requestedAt" LIMIT 1;
SQL
)"
[ -n "$REQ" ] || exit 0
ID="${REQ%%|*}"; KIND="${REQ#*|}"
[[ "$ID" =~ ^[A-Za-z0-9_-]{1,64}$ ]] || { log "ignoring malformed request id"; exit 0; }

# Requests older than a day are stale (the poller wasn't running): close them.
db_sql >/dev/null 2>&1 <<'SQL' || true
UPDATE core.backup_runs SET status = 'FAILED', "finishedAt" = now(), detail = 'Not picked up by the server within a day.', "updatedAt" = now()
WHERE status = 'REQUESTED' AND "requestedAt" <= now() - interval '1 day';
SQL

if [ "$KIND" = "RESTORE" ]; then
  log "running requested restore $ID"
  "$HERE/hr-restore.sh" "$ID" >> "$BACKUP_ROOT/restore.log" 2>&1
  exit 0
fi

if [ "$KIND" = "UPDATE" ]; then
  log "running requested update $ID"
  "$HERE/hr-update.sh" "$ID" >> "$BACKUP_ROOT/update.log" 2>&1
  exit 0
fi

if [ "$KIND" = "BACKUP" ]; then
  log "running requested backup $ID"
  BACKUP_RUN_ID="$ID" "$HERE/hr-backup.sh" >> "$BACKUP_ROOT/backup.log" 2>&1
  exit 0
fi

# Anything this copy of the script doesn't know must not run as a test.
[ "$KIND" = "TEST" ] || { record_run "$ID" FAILED finished=1 "detail=The server's helper doesn't know this request."; log "unknown request kind"; exit 0; }

# --- TEST -------------------------------------------------------------------
log "running requested test $ID"
record_run "$ID" RUNNING started=1
USB_ENABLED="true"; NET_ENABLED="false"; NET_STATE="off"; NET_DETAIL=""
load_app_settings

USB_STATE="off"
if [ "$USB_ENABLED" = "true" ]; then
  if [ -n "$USB_BACKUP_PATH" ]; then
    if mountpoint -q "$USB_BACKUP_PATH" && [ -w "$USB_BACKUP_PATH" ]; then USB_STATE="ok"; else USB_STATE="missing"; fi
  else
    dev="/dev/disk/by-label/$USB_BACKUP_LABEL"
    if [ ! -e "$dev" ]; then
      USB_STATE="missing"
    else
      mp="$(findmnt -n -o TARGET --source "$(readlink -f "$dev")" | head -1)"
      if [ -n "$mp" ]; then
        [ -w "$mp" ] && USB_STATE="ok" || USB_STATE="failed"
      elif out="$(udisksctl mount -b "$dev" --no-user-interaction 2>/dev/null)"; then
        mp="$(printf '%s' "$out" | sed -n 's/^Mounted .* at \(.*\)$/\1/p' | sed 's/\.$//')"
        [ -n "$mp" ] && [ -w "$mp" ] && USB_STATE="ok" || USB_STATE="failed"
        udisksctl unmount -b "$dev" --no-user-interaction >/dev/null 2>&1 || true
      else
        USB_STATE="mount-failed"
      fi
    fi
  fi
fi

if [ "$NET_ENABLED" = "true" ] && [ -n "$NET_SHARE" ]; then
  test_share || true
fi

STATUS="OK"; NOTE="Everything switched on worked."
case "$USB_STATE" in ok|off) ;; *) STATUS="FAILED"; NOTE="USB drive: $(echo "$USB_STATE" | sed 's/-/ /g')." ;; esac
case "$NET_STATE" in ok|off) ;; *) STATUS="FAILED"; NOTE="${NOTE/Everything switched on worked./} Network folder: ${NET_DETAIL:-$(echo "$NET_STATE" | sed 's/-/ /g')}." ;; esac
[ "$USB_STATE" = "off" ] && [ "$NET_STATE" = "off" ] && NOTE="Nothing is switched on to test."
record_run "$ID" "$STATUS" finished=1 "usb=$USB_STATE" "network=$NET_STATE" "detail=${NOTE# }"
log "test $ID: usb=$USB_STATE share=$NET_STATE"
