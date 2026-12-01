#!/usr/bin/env bash
# hr-backup-check.sh — morning check that last night's backup actually ran.
# Catches what hr-backup.sh cannot report itself: cron not running, the host
# down at 02:00, or the script hanging. Alerts administrators in the app.
set -uo pipefail

CONFIG="${HR_BACKUP_CONFIG:-$HOME/.config/hr-backup/backup.env}"
# shellcheck disable=SC1090
[ -f "$CONFIG" ] && . "$CONFIG"
BACKUP_ROOT="${BACKUP_ROOT:-$HOME/backups/hr-payroll}"
MAX_AGE_HOURS="${MAX_AGE_HOURS:-26}"
# shellcheck source=hr-backup-lib.sh
. "$(dirname "$(readlink -f "$0")")/hr-backup-lib.sh"

TODAY="$(date -u +%F)"
STATUS_FILE="$BACKUP_ROOT/last-status.json"
newest="$(find "$BACKUP_ROOT/daily" -maxdepth 1 -name 'hr-payroll-*.tar.gpg' -printf '%T@\n' 2>/dev/null | sort -nr | head -1)"
now="$(date -u +%s)"

if [ -z "$newest" ] || [ $(( now - ${newest%.*} )) -gt $(( MAX_AGE_HOURS * 3600 )) ]; then
  notify_admins CRITICAL "No recent backup" \
    "No HR and payroll backup has been made in the last $MAX_AGE_HOURS hours. The nightly backup may not be running. Check the server and $BACKUP_ROOT/backup.log." \
    "$TODAY-stale"
  echo "[$(date -u +%FT%TZ)] ALERT: no backup newer than $MAX_AGE_HOURS h"
  exit 1
fi

if [ -f "$STATUS_FILE" ] && grep -q '"result":"failed"' "$STATUS_FILE"; then
  notify_admins ERROR "Last backup attempt failed" \
    "The most recent backup attempt failed. An older backup exists, but last night's did not complete. Check $BACKUP_ROOT/backup.log." \
    "$TODAY-last-failed"
  echo "[$(date -u +%FT%TZ)] ALERT: last attempt failed"
  exit 1
fi

echo "[$(date -u +%FT%TZ)] ok: latest backup within $MAX_AGE_HOURS h"
