#!/usr/bin/env bash
# hr-backup.sh — encrypted backup of the HR/payroll production stack.
#
# Read-only on production: it dumps the database (pg_dump, a consistent
# snapshot), archives the uploads volume through a read-only mount, and
# captures the app container's environment (needed to decrypt bank data on
# restore). Nothing in the database or volumes is changed.
#
# Output: $BACKUP_ROOT/daily/hr-payroll-<UTC stamp>.tar.gpg (+ .sha256)
#   - GPG symmetric AES-256 with the passphrase in $PASSPHRASE_FILE
#   - Sunday runs are also kept in weekly/, the 1st of the month in monthly/
#   - Retention: the last backup of each of 14 days, 8 Sundays and 12 months,
#     plus the newest 14 of any day. Pruning only ever touches
#     files this script created (hr-payroll-*.tar.gpg in those three folders);
#     anything else under $BACKUP_ROOT is left alone.
#   - Off-server copies: USB drive and/or a Windows share / NAS, as chosen in
#     the app (Settings → Backups); backup.env values are used until those
#     settings are saved. An rsync/folder copy to $NAS_TARGET still works.
#   - Each run is recorded in core.backup_runs for the settings page.
#
# Status: $BACKUP_ROOT/last-status.json and syslog tag "hr-backup".
# Settings: ~/.config/hr-backup/backup.env (see deploy/backup/README.md).

set -Eeuo pipefail
umask 077

CONFIG="${HR_BACKUP_CONFIG:-$HOME/.config/hr-backup/backup.env}"
# shellcheck disable=SC1090
[ -f "$CONFIG" ] && . "$CONFIG"

DB_CONTAINER="${DB_CONTAINER:-turhc-connect-postgres}"
APP_CONTAINER="${APP_CONTAINER:-turhc-connect-app}"
DB_NAME="${DB_NAME:-turhc_connect}"
DB_USER="${DB_USER:-turhc_connect}"
UPLOADS_VOLUME="${UPLOADS_VOLUME:-turhc-connect-data}"
HELPER_IMAGE="${HELPER_IMAGE:-alpine:latest}"
BACKUP_ROOT="${BACKUP_ROOT:-$HOME/backups/hr-payroll}"
PASSPHRASE_FILE="${PASSPHRASE_FILE:-$HOME/.config/hr-backup/passphrase}"
# Days, Sundays and months (not numbers of files), plus the newest few.
KEEP_DAILY="${KEEP_DAILY:-14}"
KEEP_WEEKLY="${KEEP_WEEKLY:-8}"
KEEP_MONTHLY="${KEEP_MONTHLY:-12}"
KEEP_RECENT="${KEEP_RECENT:-14}"
# Off-server copies (both optional):
#   USB  — a drive labelled $USB_BACKUP_LABEL (default HRBACKUP), mounted on
#          demand with udisksctl (no sudo) or already mounted at $USB_BACKUP_PATH.
#   NAS  — $NAS_TARGET: a mounted folder or an rsync target (user@host:/path).
USB_BACKUP_LABEL="${USB_BACKUP_LABEL:-HRBACKUP}"
USB_BACKUP_PATH="${USB_BACKUP_PATH:-}"
USB_REQUIRED="${USB_REQUIRED:-true}"
NAS_TARGET="${NAS_TARGET:-${OFFSITE_TARGET:-}}"
# shellcheck source=hr-backup-lib.sh
. "$(dirname "$(readlink -f "$0")")/hr-backup-lib.sh"

# Settings saved in the app win over backup.env (USB on/off and label, share).
USB_ENABLED="true"
NET_ENABLED="false"
load_app_settings
[ "$APP_SETTINGS" = "1" ] && USB_REQUIRED="$USB_ENABLED"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
# A run asked for from the settings page passes its row id; nightly runs get one.
RUN_ID="${BACKUP_RUN_ID:-bk_$STAMP}"
RUN_TRIGGER="${BACKUP_RUN_ID:+REQUESTED}"
NET_STATE="off"
NET_DETAIL=""
NAME="hr-payroll-${STAMP}.tar.gpg"
STARTED_EPOCH="$(date -u +%s)"
STATUS_FILE="$BACKUP_ROOT/last-status.json"
WORK=""
USB_STATE="not-attempted"
NAS_STATE="not-configured"

log() { echo "[$(date -u +%FT%TZ)] $*"; logger -t hr-backup -- "$*" 2>/dev/null || true; }

write_status() {
  local result="$1" detail="$2" size="${3:-0}"
  local duration=$(( $(date -u +%s) - STARTED_EPOCH ))
  printf '{"result":"%s","stamp":"%s","file":"%s","bytes":%s,"durationSeconds":%s,"usb":"%s","nas":"%s","detail":"%s"}\n' \
    "$result" "$STAMP" "$NAME" "$size" "$duration" "$USB_STATE" "$NAS_STATE/share=$NET_STATE" "$detail" > "$STATUS_FILE.tmp"
  mv "$STATUS_FILE.tmp" "$STATUS_FILE"
}

on_error() {
  local line="$1"
  log "FAILED at line $line"
  write_status "failed" "error at line $line" 0 || true
  record_run "$RUN_ID" FAILED finished=1 "detail=Stopped at step (line $line); no new backup was made." || true
  notify_admins ERROR "Backup failed" \
    "The nightly HR and payroll backup failed (step at line $line). No new backup was made. Check $BACKUP_ROOT/backup.log on the server." \
    "$(date -u +%F)-failed"
}
trap 'on_error $LINENO' ERR
trap '[ -n "$WORK" ] && rm -rf "$WORK"' EXIT

mkdir -p "$BACKUP_ROOT/daily" "$BACKUP_ROOT/weekly" "$BACKUP_ROOT/monthly"
chmod 755 "$BACKUP_ROOT/daily" "$BACKUP_ROOT/weekly" "$BACKUP_ROOT/monthly"
exec 9>"$BACKUP_ROOT/.lock"
flock -n 9 || { log "another backup is running; exiting"; exit 0; }
# A restore (hr-restore.sh) is switching data over: skip, unless it is the
# restore itself asking for its backup of the current data.
if [ "${HR_RESTORE_SAFETY_BACKUP:-}" != "1" ] && ! flock -n "$BACKUP_ROOT/.restore.lock" true; then
  log "a restore is running; skipping this backup"; exit 0
fi

[ -s "$PASSPHRASE_FILE" ] || { log "passphrase file missing: $PASSPHRASE_FILE"; false; }
for c in "$DB_CONTAINER" "$APP_CONTAINER"; do
  [ "$(docker inspect -f '{{.State.Running}}' "$c" 2>/dev/null)" = "true" ] || { log "container not running: $c"; false; }
done

WORK="$(mktemp -d "$BACKUP_ROOT/.work-XXXXXX")"
log "backup $STAMP started"
record_run "$RUN_ID" RUNNING started=1 kind=BACKUP "trigger=${RUN_TRIGGER:-SCHEDULED}"

# 1. Database — custom format, consistent snapshot. Verify the archive lists.
docker exec "$DB_CONTAINER" pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc > "$WORK/db.dump"
docker exec -i "$DB_CONTAINER" pg_restore -l < "$WORK/db.dump" > /dev/null

# 2. Reference counts for restore verification (counts only, no content).
docker exec "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -At -F'=' -c "
  select 'core.users', count(*) from core.users
  union all select 'hr.employees', count(*) from hr.employees
  union all select 'hr.employment_contracts', count(*) from hr.employment_contracts
  union all select 'hr.leave_requests', count(*) from hr.leave_requests
  union all select 'hr.stored_files', count(*) from hr.stored_files
  union all select 'payroll.pay_runs', count(*) from payroll.pay_runs
  union all select 'payroll.payslips', count(*) from payroll.payslips
  union all select 'payroll.employee_bank_accounts', count(*) from payroll.employee_bank_accounts
  union all select 'payroll.payroll_payment_allocations', count(*) from payroll.payroll_payment_allocations
  union all select 'payroll.nis_earnings_classes', count(*) from payroll.nis_earnings_classes
  union all select 'assets.assets', count(*) from assets.assets
  union all select 'audit.audit_events', count(*) from audit.audit_events
  union all select 'prisma.applied_migrations', count(*) from public._prisma_migrations where finished_at is not null and rolled_back_at is null
  order by 1" > "$WORK/counts.txt"

# 3. Uploads — read-only mount; files are archived right after the DB dump.
docker run --rm -v "$UPLOADS_VOLUME":/data:ro "$HELPER_IMAGE" tar -C /data -czf - . > "$WORK/uploads.tgz"
UPLOAD_FILES="$(docker run --rm -v "$UPLOADS_VOLUME":/data:ro "$HELPER_IMAGE" sh -c 'find /data -type f | wc -l' | tr -d ' ')"
echo "uploads.files=$UPLOAD_FILES" >> "$WORK/counts.txt"

# 4. Recovery configuration — the app's environment (secrets stay inside the
#    encrypted bundle only) and the image identity.
docker inspect "$APP_CONTAINER" --format '{{json .Config.Env}}' > "$WORK/app-env.json"
{
  echo "stamp=$STAMP"
  echo "host=$(hostname)"
  echo "app_image_id=$(docker inspect -f '{{.Image}}' "$APP_CONTAINER")"
  echo "app_image_ref=$(docker inspect -f '{{.Config.Image}}' "$APP_CONTAINER")"
  echo "db_image_ref=$(docker inspect -f '{{.Config.Image}}' "$DB_CONTAINER")"
  echo "pg_dump=$(docker exec "$DB_CONTAINER" pg_dump --version)"
  echo "latest_migration=$(docker exec "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -At -c "select max(migration_name) from public._prisma_migrations where finished_at is not null and rolled_back_at is null")"
} > "$WORK/info.txt"

(cd "$WORK" && sha256sum db.dump uploads.tgz app-env.json counts.txt info.txt > manifest.sha256)

# 5. Bundle + encrypt, then prove the bundle decrypts and lists.
OUT="$BACKUP_ROOT/daily/$NAME"
tar -C "$WORK" -cf - db.dump uploads.tgz app-env.json counts.txt info.txt manifest.sha256 \
  | gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-file "$PASSPHRASE_FILE" \
        --symmetric --cipher-algo AES256 --compress-algo none -o "$OUT.tmp"
gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$PASSPHRASE_FILE" -d "$OUT.tmp" | tar -tf - > /dev/null
mv "$OUT.tmp" "$OUT"
(cd "$BACKUP_ROOT/daily" && sha256sum "$NAME" > "$NAME.sha256")
# Settings → Backups → Download: the app container (uid 1001) reads bundles
# through read-only mounts of daily/, weekly/ and monthly/ only. Bundles are
# encrypted, so they may be readable; logs and locks in $BACKUP_ROOT stay 0600/0700.
chmod 644 "$OUT" "$OUT.sha256"
SIZE="$(stat -c %s "$OUT")"

# 6. Weekly (Sunday) and monthly (1st) copies — hard links, no extra space.
if [ "$(date -u +%u)" = "7" ]; then ln -f "$OUT" "$BACKUP_ROOT/weekly/$NAME"; ln -f "$OUT.sha256" "$BACKUP_ROOT/weekly/$NAME.sha256"; fi
if [ "$(date -u +%d)" = "01" ]; then ln -f "$OUT" "$BACKUP_ROOT/monthly/$NAME"; ln -f "$OUT.sha256" "$BACKUP_ROOT/monthly/$NAME.sha256"; fi

# 7. Retention — only this script's files in these three folders.
prune() {
  local dir="$1" keep="$2"
  find "$dir" -maxdepth 1 -type f -name 'hr-payroll-*.tar.gpg' -printf '%f\n' | expired_backups "$(basename "$dir")" "$keep" | while read -r old; do
    rm -f -- "$dir/$old" "$dir/$old.sha256"
    log "pruned $old from $(basename "$dir")"
  done
}
prune "$BACKUP_ROOT/daily" "$KEEP_DAILY"
prune "$BACKUP_ROOT/weekly" "$KEEP_WEEKLY"
prune "$BACKUP_ROOT/monthly" "$KEEP_MONTHLY"

# 8. Off-server copies. Each copy is verified by checksum; copies never delete
#    anything except this script's own bundles beyond retention.
copy_to_dir() {
  local root="$1/hr-payroll"
  mkdir -p "$root/daily" "$root/weekly" "$root/monthly" || return 1
  local need=$(( SIZE * 2 ))
  local avail; avail=$(( $(df -P -B1 "$1" | awk 'NR==2{print $4}') ))
  [ "$avail" -gt "$need" ] || { log "not enough space on $1"; return 1; }
  cp -f "$OUT" "$OUT.sha256" "$root/daily/" || return 1
  (cd "$root/daily" && sha256sum -c --quiet "$NAME.sha256") || return 1
  if [ -e "$BACKUP_ROOT/weekly/$NAME" ]; then cp -f "$OUT" "$OUT.sha256" "$root/weekly/"; fi
  if [ -e "$BACKUP_ROOT/monthly/$NAME" ]; then cp -f "$OUT" "$OUT.sha256" "$root/monthly/"; fi
  prune "$root/daily" "$KEEP_DAILY"; prune "$root/weekly" "$KEEP_WEEKLY"; prune "$root/monthly" "$KEEP_MONTHLY"
  sync
}

USB_MOUNTED_BY_US=""
USB_MP=""
find_usb() {
  if [ -n "$USB_BACKUP_PATH" ]; then
    mountpoint -q "$USB_BACKUP_PATH" && { USB_MP="$USB_BACKUP_PATH"; return 0; }
    return 1
  fi
  local dev="/dev/disk/by-label/$USB_BACKUP_LABEL"
  [ -e "$dev" ] || return 1
  local mp; mp="$(findmnt -n -o TARGET --source "$(readlink -f "$dev")" | head -1)"
  if [ -z "$mp" ]; then
    mp="$(udisksctl mount -b "$dev" --no-user-interaction 2>/dev/null | sed -n 's/^Mounted .* at \(.*\)$/\1/p' | sed 's/\.$//')"
    [ -n "$mp" ] || return 2
    USB_MOUNTED_BY_US="$dev"
  fi
  USB_MP="$mp"
}

if [ "$USB_ENABLED" != "true" ]; then rc=3; elif find_usb; then rc=0; else rc=$?; fi
if [ $rc -eq 3 ]; then
  USB_STATE="off"
elif [ $rc -eq 0 ] && [ -n "$USB_MP" ]; then
  if copy_to_dir "$USB_MP"; then USB_STATE="ok"; else USB_STATE="failed"; fi
  if [ -n "$USB_MOUNTED_BY_US" ]; then udisksctl unmount -b "$USB_MOUNTED_BY_US" --no-user-interaction >/dev/null 2>&1 || true; fi
elif [ $rc -eq 2 ]; then
  USB_STATE="mount-failed"
else
  USB_STATE="missing"
fi

if [ -n "$NAS_TARGET" ]; then
  if [[ "$NAS_TARGET" == *:* ]]; then
    if rsync -a --include='*/' --include='hr-payroll-*.tar.gpg*' --exclude='*' \
         "$BACKUP_ROOT/daily" "$BACKUP_ROOT/weekly" "$BACKUP_ROOT/monthly" "$NAS_TARGET/"; then
      NAS_STATE="ok"; else NAS_STATE="failed"; fi
  elif mountpoint -q "$NAS_TARGET" || [ -d "$NAS_TARGET" ]; then
    if copy_to_dir "$NAS_TARGET"; then NAS_STATE="ok"; else NAS_STATE="failed"; fi
  else
    NAS_STATE="unreachable"
  fi
fi

# Windows share / NAS chosen in Settings → Backups (smbclient helper image).
if [ "$NET_ENABLED" = "true" ] && [ -n "$NET_SHARE" ]; then
  IS_WEEKLY=0; IS_MONTHLY=0
  [ -e "$BACKUP_ROOT/weekly/$NAME" ] && IS_WEEKLY=1
  [ -e "$BACKUP_ROOT/monthly/$NAME" ] && IS_MONTHLY=1
  copy_to_share "$OUT" "$KEEP_DAILY" "$KEEP_WEEKLY" "$KEEP_MONTHLY" "$IS_WEEKLY" "$IS_MONTHLY" || true
fi

TODAY="$(date -u +%F)"
DETAIL="local backup verified; usb=$USB_STATE; nas=$NAS_STATE; share=$NET_STATE"
RESULT="ok"
case "$USB_STATE" in
  ok|off) ;;
  missing)
    if [ "$USB_REQUIRED" = "true" ]; then
      RESULT="partial"
      notify_admins WARNING "Backup USB drive not connected" \
        "Last night's HR and payroll backup was saved on the server, but the USB backup drive (label $USB_BACKUP_LABEL) was not connected, so no off-server copy was made. Plug the drive in; the next nightly backup copies to it automatically." \
        "$TODAY-usb-missing"
    fi ;;
  *)
    RESULT="partial"
    notify_admins ERROR "Backup copy to USB failed" \
      "The backup was saved on the server, but copying it to the USB drive failed ($USB_STATE). Check the drive has free space and is not write-protected." \
      "$TODAY-usb-$USB_STATE" ;;
esac
case "$NAS_STATE" in
  ok|not-configured) ;;
  *)
    RESULT="partial"
    notify_admins ERROR "Backup copy to NAS failed" \
      "The backup was saved on the server, but copying it to the NAS failed ($NAS_STATE)." \
      "$TODAY-nas-$NAS_STATE" ;;
esac

case "$NET_STATE" in
  ok|off) ;;
  *)
    RESULT="partial"
    notify_admins ERROR "Backup copy to the network folder failed" \
      "The backup was saved on the server, but copying it to the network folder failed ($NET_STATE${NET_DETAIL:+: $NET_DETAIL}). Check Settings → Backups and use Test drive and share." \
      "$TODAY-share-$NET_STATE" ;;
esac

write_status "$RESULT" "$DETAIL" "$SIZE"
case "$RESULT" in ok) RUN_STATUS=OK ;; partial) RUN_STATUS=PARTIAL ;; *) RUN_STATUS=FAILED ;; esac
RUN_NOTE="Saved on the server and checked."
[ "$USB_STATE" = "missing" ] && [ "$USB_REQUIRED" = "true" ] && RUN_NOTE="$RUN_NOTE The USB drive wasn't connected."
[ -n "$NET_DETAIL" ] && RUN_NOTE="$RUN_NOTE Network folder: $NET_DETAIL."
record_run "$RUN_ID" "$RUN_STATUS" finished=1 "file=$NAME" "bytes=$SIZE" "usb=$USB_STATE" "network=$NET_STATE" "detail=$RUN_NOTE"
log "backup $STAMP $RESULT ($SIZE bytes; usb=$USB_STATE; nas=$NAS_STATE)"
[ "$RESULT" = "ok" ] || exit 2
