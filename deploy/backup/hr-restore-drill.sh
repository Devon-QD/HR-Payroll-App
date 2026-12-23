#!/usr/bin/env bash
# hr-restore-drill.sh — prove a backup can be restored, without touching production.
#
# Restores one bundle (default: newest daily) into throwaway containers on an
# internal Docker network with no outbound access:
#   - checks the bundle checksum and every file in its manifest
#   - restores the database into a fresh postgres and compares row counts
#   - restores uploads into a fresh volume and compares the file count
#   - starts the app image against the copy with email and jobs switched off,
#     then checks /api/health and that no migration was pending
# Everything it creates is named hr-drill-* and removed at the end.
# Evidence: $BACKUP_ROOT/drills/drill-<UTC stamp>.md (timings and counts only).
#
# Usage: hr-restore-drill.sh [path/to/hr-payroll-<stamp>.tar.gpg]

set -Eeuo pipefail
umask 077

CONFIG="${HR_BACKUP_CONFIG:-$HOME/.config/hr-backup/backup.env}"
# shellcheck disable=SC1090
[ -f "$CONFIG" ] && . "$CONFIG"

BACKUP_ROOT="${BACKUP_ROOT:-$HOME/backups/hr-payroll}"
PASSPHRASE_FILE="${PASSPHRASE_FILE:-$HOME/.config/hr-backup/passphrase}"
DB_NAME="${DB_NAME:-turhc_connect}"
DB_USER="${DB_USER:-turhc_connect}"
HELPER_IMAGE="${HELPER_IMAGE:-alpine:latest}"
DRILL_PG_IMAGE="${DRILL_PG_IMAGE:-postgres:16-alpine}"

BUNDLE="${1:-$(ls -1 "$BACKUP_ROOT"/daily/hr-payroll-*.tar.gpg 2>/dev/null | sort | tail -1)}"
[ -n "$BUNDLE" ] && [ -f "$BUNDLE" ] || { echo "no backup bundle found"; exit 1; }

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
ID="$$"
NET="hr-drill-net-$ID"
PG="hr-drill-pg-$ID"
APP="hr-drill-app-$ID"
VOL="hr-drill-uploads-$ID"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/hr-drill-XXXXXX")"
mkdir -p "$BACKUP_ROOT/drills"
REPORT="$BACKUP_ROOT/drills/drill-$STAMP.md"
T0="$(date -u +%s)"
ISSUES=()

now() { date -u +%s; }
log() { echo "[$(date -u +%FT%TZ)] $*"; logger -t hr-restore-drill -- "$*" 2>/dev/null || true; }

cleanup() {
  docker rm -f "$APP" "$PG" >/dev/null 2>&1 || true
  docker volume rm "$VOL" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT
trap 'log "drill FAILED at line $LINENO"; printf "\n**Result: FAILED at line %s**\n" "$LINENO" >> "$REPORT"' ERR

{
  echo "# Restore drill $STAMP"
  echo
  echo "- Bundle: \`$(basename "$BUNDLE")\`"
  echo "- Host: $(hostname)"
} > "$REPORT"

# 1. Integrity
log "verifying $(basename "$BUNDLE")"
if [ -f "$BUNDLE.sha256" ]; then (cd "$(dirname "$BUNDLE")" && sha256sum -c --quiet "$(basename "$BUNDLE").sha256"); fi
gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$PASSPHRASE_FILE" -d "$BUNDLE" | tar -xf - -C "$WORK"
(cd "$WORK" && sha256sum -c --quiet manifest.sha256)
T_VERIFY="$(now)"
echo "- Integrity: bundle and manifest checksums OK ($(( T_VERIFY - T0 ))s)" >> "$REPORT"
APP_IMAGE="${DRILL_APP_IMAGE:-$(grep '^app_image_id=' "$WORK/info.txt" | cut -d= -f2)}"
docker image inspect "$APP_IMAGE" >/dev/null 2>&1 || APP_IMAGE="$(grep '^app_image_ref=' "$WORK/info.txt" | cut -d= -f2)"
echo "- Backed-up migration head: \`$(grep '^latest_migration=' "$WORK/info.txt" | cut -d= -f2)\`" >> "$REPORT"

# 2. Isolated database restore
docker network create --internal "$NET" >/dev/null
DRILL_DB_PASSWORD="$(openssl rand -hex 24)"
docker run -d --name "$PG" --network "$NET" \
  -e POSTGRES_USER="$DB_USER" -e POSTGRES_DB="$DB_NAME" -e POSTGRES_PASSWORD="$DRILL_DB_PASSWORD" \
  "$DRILL_PG_IMAGE" >/dev/null
for _ in $(seq 1 60); do docker exec "$PG" pg_isready -U "$DB_USER" -d "$DB_NAME" >/dev/null 2>&1 && break; sleep 1; done
sleep 2
docker exec -i "$PG" pg_restore -U "$DB_USER" -d "$DB_NAME" --no-owner --exit-on-error < "$WORK/db.dump"
T_DB="$(now)"
echo "- Database restore: OK ($(( T_DB - T_VERIFY ))s)" >> "$REPORT"

# 3. Counts
grep -v '^uploads.files=' "$WORK/counts.txt" > "$WORK/expected.txt"
docker exec "$PG" psql -U "$DB_USER" -d "$DB_NAME" -At -F'=' -c "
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
  order by 1" > "$WORK/actual.txt"
{
  echo
  echo "| Table | Backed up | Restored |"
  echo "|---|---|---|"
  awk -F= 'NR==FNR { got[$1]=$2; next } { r = ($1 in got) ? got[$1] : "missing"; print "| " $1 " | " $2 " | " r " |" }' \
    "$WORK/actual.txt" "$WORK/expected.txt"
} >> "$REPORT"
if ! diff -q "$WORK/expected.txt" "$WORK/actual.txt" >/dev/null; then ISSUES+=("row counts differ"); fi

# 4. Uploads
docker volume create "$VOL" >/dev/null
docker run --rm -v "$VOL":/data -v "$WORK":/in:ro "$HELPER_IMAGE" tar -xzf /in/uploads.tgz -C /data
EXPECTED_FILES="$(grep '^uploads.files=' "$WORK/counts.txt" | cut -d= -f2)"
ACTUAL_FILES="$(docker run --rm -v "$VOL":/data:ro "$HELPER_IMAGE" sh -c 'find /data -type f | wc -l' | tr -d ' ')"
echo "| uploads (files) | $EXPECTED_FILES | $ACTUAL_FILES |" >> "$REPORT"
[ "$EXPECTED_FILES" = "$ACTUAL_FILES" ] || ISSUES+=("upload file count differs")
T_FILES="$(now)"

# 5. App start against the copy — no outbound network, email and jobs off.
python3 -I - "$WORK/app-env.json" "$WORK/app.env" <<'PY'
import json, sys
env = json.load(open(sys.argv[1]))
drop = {"DATABASE_URL", "SMTP_ENABLED", "ENABLE_BACKGROUND_JOBS", "APP_BASE_URL", "HOSTNAME", "PORT"}
with open(sys.argv[2], "w") as out:
    for item in env:
        key = item.split("=", 1)[0]
        if key not in drop and "\n" not in item:
            out.write(item + "\n")
PY
{
  echo "DATABASE_URL=postgresql://$DB_USER:$DRILL_DB_PASSWORD@$PG:5432/$DB_NAME"
  echo "SMTP_ENABLED=false"
  echo "ENABLE_BACKGROUND_JOBS=false"
  echo "APP_BASE_URL=http://restore-drill.invalid"
  echo "HOSTNAME=0.0.0.0"
  echo "PORT=3000"
} >> "$WORK/app.env"
docker run -d --name "$APP" --network "$NET" --env-file "$WORK/app.env" -v "$VOL":/app/uploads "$APP_IMAGE" >/dev/null
HEALTH=""
for _ in $(seq 1 120); do
  HEALTH="$(docker exec "$APP" node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>r.text()).then(t=>{console.log(t)}).catch(()=>process.exit(1))" 2>/dev/null || true)"
  case "$HEALTH" in *'"status":"ok"'*) break ;; esac
  sleep 2
done
T_APP="$(now)"
case "$HEALTH" in
  *'"status":"ok"'*'"db":"up"'*) echo "- App start against restored copy: healthy ($(( T_APP - T_FILES ))s)" >> "$REPORT" ;;
  *) ISSUES+=("app did not report healthy"); echo "- App start: NOT healthy" >> "$REPORT" ;;
esac
# Bank numbers must decrypt with the backed-up key (counts only, never values).
BANK_CHECK="$(docker exec -w /app "$APP" node -e '
const crypto = require("node:crypto"); const pg = require("pg");
const key = crypto.createHash("sha256").update((process.env.BANK_ACCOUNT_ENCRYPTION_KEY || "").trim(), "utf8").digest();
const ok = (v) => { try { const p = Buffer.from(v.slice(3), "base64url");
  const d = crypto.createDecipheriv("aes-256-gcm", key, p.subarray(0, 12)); d.setAuthTag(p.subarray(12, 28));
  Buffer.concat([d.update(p.subarray(28)), d.final()]); return true; } catch { return false; } };
(async () => { const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect();
  let good = 0, bad = 0;
  for (const [t, col] of [["payroll.employee_bank_accounts", "accountNumber"], ["payroll.payroll_payment_allocations", "accountNumberEncrypted"]]) {
    const { rows } = await c.query(`select "${col}" as v from ${t} where "${col}" like $1`, ["v1:%"]);
    for (const r of rows) ok(r.v) ? good++ : bad++; }
  await c.end(); console.log(`${good} ${bad}`); })().catch(() => { console.log("error"); });
' 2>/dev/null || echo error)"
case "$BANK_CHECK" in
  error|"") ISSUES+=("could not run the bank decryption check"); echo "- Bank numbers: check could not run" >> "$REPORT" ;;
  *" 0") echo "- Bank numbers: ${BANK_CHECK% *} encrypted values decrypt with the backed-up key" >> "$REPORT" ;;
  *) ISSUES+=("${BANK_CHECK#* } bank values do not decrypt with the backed-up key"); echo "- Bank numbers: ${BANK_CHECK#* } values do NOT decrypt" >> "$REPORT" ;;
esac
# NIS, BIR and ID numbers (id1:, key sha256("identity:" + bank key)) must decrypt too.
IDENTITY_CHECK="$(docker exec -w /app "$APP" node -e '
const crypto = require("node:crypto"); const pg = require("pg");
const key = crypto.createHash("sha256").update("identity:" + (process.env.BANK_ACCOUNT_ENCRYPTION_KEY || "").trim(), "utf8").digest();
const ok = (v) => { try { const p = Buffer.from(v.slice(4), "base64url");
  const d = crypto.createDecipheriv("aes-256-gcm", key, p.subarray(0, 12)); d.setAuthTag(p.subarray(12, 28));
  Buffer.concat([d.update(p.subarray(28)), d.final()]); return true; } catch { return false; } };
(async () => { const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect();
  let good = 0, bad = 0;
  for (const [t, cols] of [["hr.employees", ["nisNumber", "birNumber", "idNumber"]], ["payroll.payslips", ["nisNumber", "birNumber"]]]) {
    for (const col of cols) {
      const { rows } = await c.query(`select "${col}" as v from ${t} where "${col}" like $1`, ["id1:%"]);
      for (const r of rows) ok(r.v) ? good++ : bad++; } }
  await c.end(); console.log(`${good} ${bad}`); })().catch(() => { console.log("error"); });
' 2>/dev/null || echo error)"
case "$IDENTITY_CHECK" in
  error|"") ISSUES+=("could not run the identity number decryption check"); echo "- Identity numbers: check could not run" >> "$REPORT" ;;
  *" 0") echo "- Identity numbers: ${IDENTITY_CHECK% *} encrypted values decrypt with the backed-up key" >> "$REPORT" ;;
  *) ISSUES+=("${IDENTITY_CHECK#* } identity values do not decrypt with the backed-up key"); echo "- Identity numbers: ${IDENTITY_CHECK#* } values do NOT decrypt" >> "$REPORT" ;;
esac
if docker logs "$APP" 2>&1 | grep -q "No pending migrations"; then
  echo "- Schema: no pending migrations (backup matches the image's schema)" >> "$REPORT"
elif docker logs "$APP" 2>&1 | grep -qi "migrations\? .*applied"; then
  ISSUES+=("image applied migrations on top of the backup (schema behind the image)")
fi
AFTER_MIGR="$(docker exec "$PG" psql -U "$DB_USER" -d "$DB_NAME" -At -c "select count(*) from public._prisma_migrations where finished_at is not null and rolled_back_at is null")"
BEFORE_MIGR="$(grep '^prisma.applied_migrations=' "$WORK/expected.txt" | cut -d= -f2)"
[ "$AFTER_MIGR" = "$BEFORE_MIGR" ] || ISSUES+=("migration count changed on start ($BEFORE_MIGR -> $AFTER_MIGR)")

TOTAL=$(( $(now) - T0 ))
{
  echo
  echo "- Total restore time: ${TOTAL}s"
  if [ "${#ISSUES[@]}" -eq 0 ]; then
    echo
    echo "**Result: PASSED**"
  else
    echo
    echo "**Result: PASSED WITH ISSUES**"
    for i in "${ISSUES[@]}"; do echo "- $i"; done
  fi
} >> "$REPORT"
log "drill finished in ${TOTAL}s with ${#ISSUES[@]} issue(s); report $REPORT"
cat "$REPORT"
[ "${#ISSUES[@]}" -eq 0 ]
