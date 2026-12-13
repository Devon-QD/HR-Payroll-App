#!/usr/bin/env bash
# hr-backup-poll.sh — picks up "Test drive and share" and "Back up now" from
# Settings → Backups (rows in core.backup_runs with status REQUESTED).
# Runs every 5 minutes from cron; does nothing when nothing is waiting.
#   TEST:   checks the USB drive can be found and opened, and writes, reads
#           and deletes a small file on the network folder. No backup made.
#   BACKUP: runs hr-backup.sh for that request (same as the nightly one).
#   RESTORE: runs hr-restore.sh for an uploaded backup (Restore from a backup).
#   UPDATE: runs hr-update.sh (Settings → Updates → Install).
# When updates are set up here (hr-update.sh --ready) it also refreshes one
# marker row, so the app knows it can offer the Install button.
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
HERE="$(dirname "$(readlink -f "$0")")"
# shellcheck source=hr-backup-lib.sh
. "$HERE/hr-backup-lib.sh"

log() { echo "[$(date -u +%FT%TZ)] $*"; logger -t hr-backup-poll -- "$*" 2>/dev/null || true; }

[ "$(docker inspect -f '{{.State.Running}}' "$DB_CONTAINER" 2>/dev/null)" = "true" ] || exit 0
mkdir -p "$BACKUP_ROOT"
exec 8>"$BACKUP_ROOT/.poll.lock"
flock -n 8 || exit 0

if "$HERE/hr-update.sh" --ready 2>/dev/null; then
  # Dated 2000 so it never shows among recent backups; "updatedAt" is what counts.
  db_sql >/dev/null 2>&1 <<'SQL' || true
INSERT INTO core.backup_runs (id, kind, trigger, status, "requestedAt", "createdAt", "updatedAt")
VALUES ('update_helper', 'UPDATE_HELPER', 'SCHEDULED', 'OK', '2000-01-01', now(), now())
ON CONFLICT (id) DO UPDATE SET "updatedAt" = now();
SQL
fi

# Only one poller runs at a time (the lock above), so an update still marked as
# running here was cut off, e.g. by a server restart. Close it.
db_sql >/dev/null 2>&1 <<'SQL' || true
UPDATE core.backup_runs SET status = 'FAILED', "finishedAt" = now(), detail = 'The update was interrupted. Check which version is running, then try again.', "updatedAt" = now()
WHERE kind = 'UPDATE' AND status = 'RUNNING';
SQL

# Oldest waiting request (ids are app-generated cuids: letters and digits).
REQ="$(db_sql <<'SQL' 2>/dev/null || true
SELECT id || '|' || kind FROM core.backup_runs
WHERE status = 'REQUESTED' AND "requestedAt" > now() - interval '1 day'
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
