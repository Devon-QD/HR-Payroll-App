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
#   - Retention: 14 daily, 8 weekly, 12 monthly. Pruning only ever touches
#     files this script created (hr-payroll-*.tar.gpg in those three folders);
#     anything else under $BACKUP_ROOT is left alone.
#   - Optional off-server copy via rsync to $OFFSITE_TARGET.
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
KEEP_DAILY="${KEEP_DAILY:-14}"
KEEP_WEEKLY="${KEEP_WEEKLY:-8}"
KEEP_MONTHLY="${KEEP_MONTHLY:-12}"
OFFSITE_TARGET="${OFFSITE_TARGET:-}"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
NAME="hr-payroll-${STAMP}.tar.gpg"
STARTED_EPOCH="$(date -u +%s)"
STATUS_FILE="$BACKUP_ROOT/last-status.json"
WORK=""
OFFSITE_STATE="not-configured"

log() { echo "[$(date -u +%FT%TZ)] $*"; logger -t hr-backup -- "$*" 2>/dev/null || true; }

write_status() {
  local result="$1" detail="$2" size="${3:-0}"
  local duration=$(( $(date -u +%s) - STARTED_EPOCH ))
  printf '{"result":"%s","stamp":"%s","file":"%s","bytes":%s,"durationSeconds":%s,"offsite":"%s","detail":"%s"}\n' \
    "$result" "$STAMP" "$NAME" "$size" "$duration" "$OFFSITE_STATE" "$detail" > "$STATUS_FILE.tmp"
  mv "$STATUS_FILE.tmp" "$STATUS_FILE"
}

on_error() {
  local line="$1"
  log "FAILED at line $line"
  write_status "failed" "error at line $line" 0 || true
}
trap 'on_error $LINENO' ERR
trap '[ -n "$WORK" ] && rm -rf "$WORK"' EXIT

mkdir -p "$BACKUP_ROOT/daily" "$BACKUP_ROOT/weekly" "$BACKUP_ROOT/monthly"
exec 9>"$BACKUP_ROOT/.lock"
flock -n 9 || { log "another backup is running; exiting"; exit 0; }

[ -s "$PASSPHRASE_FILE" ] || { log "passphrase file missing: $PASSPHRASE_FILE"; false; }
for c in "$DB_CONTAINER" "$APP_CONTAINER"; do
  [ "$(docker inspect -f '{{.State.Running}}' "$c" 2>/dev/null)" = "true" ] || { log "container not running: $c"; false; }
done

WORK="$(mktemp -d "$BACKUP_ROOT/.work-XXXXXX")"
log "backup $STAMP started"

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
SIZE="$(stat -c %s "$OUT")"

# 6. Weekly (Sunday) and monthly (1st) copies — hard links, no extra space.
if [ "$(date -u +%u)" = "7" ]; then ln -f "$OUT" "$BACKUP_ROOT/weekly/$NAME"; ln -f "$OUT.sha256" "$BACKUP_ROOT/weekly/$NAME.sha256"; fi
if [ "$(date -u +%d)" = "01" ]; then ln -f "$OUT" "$BACKUP_ROOT/monthly/$NAME"; ln -f "$OUT.sha256" "$BACKUP_ROOT/monthly/$NAME.sha256"; fi

# 7. Retention — only this script's files in these three folders.
prune() {
  local dir="$1" keep="$2"
  find "$dir" -maxdepth 1 -type f -name 'hr-payroll-*.tar.gpg' | sort -r | tail -n +"$((keep + 1))" | while read -r old; do
    rm -f -- "$old" "$old.sha256"
    log "pruned $(basename "$old") from $(basename "$dir")"
  done
}
prune "$BACKUP_ROOT/daily" "$KEEP_DAILY"
prune "$BACKUP_ROOT/weekly" "$KEEP_WEEKLY"
prune "$BACKUP_ROOT/monthly" "$KEEP_MONTHLY"

# 8. Off-server copy (mirrors the three folders; never deletes remotely).
if [ -n "$OFFSITE_TARGET" ]; then
  if rsync -a --include='*/' --include='hr-payroll-*.tar.gpg*' --exclude='*' \
       "$BACKUP_ROOT/daily" "$BACKUP_ROOT/weekly" "$BACKUP_ROOT/monthly" "$OFFSITE_TARGET/"; then
    OFFSITE_STATE="ok"
  else
    OFFSITE_STATE="failed"
  fi
fi

if [ "$OFFSITE_STATE" = "failed" ]; then
  write_status "partial" "local backup ok; off-server copy failed" "$SIZE"
  log "backup $STAMP done locally ($SIZE bytes) but OFF-SERVER COPY FAILED"
  exit 2
fi
write_status "ok" "local backup verified" "$SIZE"
log "backup $STAMP ok ($SIZE bytes, offsite=$OFFSITE_STATE)"
