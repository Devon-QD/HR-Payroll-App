#!/usr/bin/env bash
# Sets up a NEW install from a backup bundle, so the app can be moved to
# another server or rebuilt after a failure.
#
# Usage:
#   deploy/install/restore-install.sh <bundle.tar.gpg> <instance-name> <server-address> [https-port] [http-port]
#
#   bundle          hr-payroll-<stamp>.tar.gpg, from the server's backups or
#                   downloaded in Settings → Backups → Download a backup
#   instance-name   short id for the new install, e.g. turhc2 (see new-install.sh)
#   server-address  IP address or DNS name people will type
#
# The backup passphrase is read from $PASSPHRASE_FILE (default
# ~/.config/hr-backup/passphrase); if that file is missing you are asked for it.
#
# What it does:
#   1. Decrypts the bundle and checks every file against its checksums.
#   2. Refuses a backup newer than this copy of the code (its last database
#      change must exist in prisma/migrations).
#   3. Runs new-install.sh with the backup's encryption keys, so bank details,
#      two-step setups, messages and the saved share password still open.
#   4. Starts only the new install's database, restores the backup into it,
#      restores the uploaded files, and compares row and file counts.
#   5. Stops that database again. You then deploy the stack as usual.
#
# Only ever writes to a brand-new install: it refuses if the install folder,
# its database volume or its uploads volume already exists. Nothing on any
# other install (including production) is read or changed.
#
# The new install starts with background jobs OFF (no reminders, no queued
# emails sent) until an administrator has checked it.
set -Eeuo pipefail
umask 077

usage() { sed -n '2,31p' "$0" | sed 's/^# \{0,1\}//'; exit 1; }
[ $# -ge 3 ] || usage
BUNDLE="$1"; INSTANCE="$2"; ADDRESS="$3"; HTTPS_PORT="${4:-443}"; HTTP_PORT="${5:-80}"

HERE="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
COMPOSE="$REPO/docker-compose.install.yml"
PASSPHRASE_FILE="${PASSPHRASE_FILE:-$HOME/.config/hr-backup/passphrase}"
HELPER_IMAGE="${HELPER_IMAGE:-alpine:latest}"
INSTALL_ROOT="${INSTALL_ROOT:-$HOME/hr-installs}"
ROOT="$INSTALL_ROOT/$INSTANCE"
PROJECT="hr-$INSTANCE"

say() { echo "[restore] $*"; }
fail() { echo "[restore] STOPPED: $*" >&2; exit 1; }

for tool in docker gpg python3 sha256sum tar openssl; do
  command -v "$tool" >/dev/null || fail "$tool is required."
done
[ -f "$BUNDLE" ] || fail "bundle not found: $BUNDLE"
[ -f "$COMPOSE" ] || fail "missing $COMPOSE"
[[ "$INSTANCE" =~ ^[a-z0-9][a-z0-9-]{1,30}$ ]] || fail "instance name must be 2-31 lowercase letters, digits or dashes."

# --- Clean-install checks (before anything is created) ------------------------
[ -e "$ROOT" ] && fail "$ROOT already exists. Restore only goes into a new install."
for vol in "${PROJECT}_pgdata" "${PROJECT}_uploads"; do
  docker volume inspect "$vol" >/dev/null 2>&1 && fail "volume $vol already exists. Restore only goes into a new install."
done
[ -n "$(docker ps -aq --filter "label=com.docker.compose.project=$PROJECT")" ] && fail "containers for $PROJECT already exist."

WORK="$(mktemp -d "${TMPDIR:-/tmp}/hr-restore-XXXXXX")"
CREATED_ROOT=""
DB_STARTED=""
compose() { docker compose -f "$COMPOSE" --env-file "$ROOT/stack.env" "$@"; }
cleanup() {
  local code=$?
  if [ -n "$DB_STARTED" ]; then compose rm -fsv postgres >/dev/null 2>&1 || true; fi
  rm -rf "$WORK"
  if [ "$code" -ne 0 ] && [ -n "$CREATED_ROOT" ]; then
    echo "[restore] The restore did not finish. To try again, first remove what it made:" >&2
    echo "    rm -rf '$ROOT'; docker volume rm ${PROJECT}_pgdata ${PROJECT}_uploads" >&2
  fi
}
trap cleanup EXIT

# --- 1. Decrypt and verify ----------------------------------------------------
if [ -f "$BUNDLE.sha256" ]; then
  say "checking the bundle's checksum"
  (cd "$(dirname "$BUNDLE")" && sha256sum -c --quiet "$(basename "$BUNDLE").sha256") || fail "bundle checksum does not match."
fi
PASS="$PASSPHRASE_FILE"
if [ ! -s "$PASS" ]; then
  read -r -s -p "Backup passphrase: " typed; echo
  PASS="$WORK/passphrase"; printf '%s' "$typed" > "$PASS"; unset typed
fi
say "decrypting $(basename "$BUNDLE")"
gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$PASS" -d "$BUNDLE" | tar -xf - -C "$WORK" \
  || fail "could not decrypt the bundle (wrong passphrase or damaged file)."
rm -f "$WORK/passphrase"
for f in db.dump uploads.tgz app-env.json counts.txt info.txt manifest.sha256; do
  [ -s "$WORK/$f" ] || fail "bundle is missing $f."
done
(cd "$WORK" && sha256sum -c --quiet manifest.sha256) || fail "a file inside the bundle does not match its checksum."
say "bundle verified"

# --- 2. Version check -----------------------------------------------------------
LATEST="$(sed -n 's/^latest_migration=//p' "$WORK/info.txt")"
[ -n "$LATEST" ] || fail "the bundle does not record its database version."
[ -d "$REPO/prisma/migrations/$LATEST" ] \
  || fail "this backup is newer than this copy of the code (database change $LATEST is unknown). Update the code first."
say "database version $LATEST is known to this code"

# --- 3. Keys from the backup, then a new install with them -----------------------
python3 -I - "$WORK/app-env.json" "$WORK/keys.env" <<'PY'
import json, re, sys
env = dict(item.split("=", 1) for item in json.load(open(sys.argv[1])) if "=" in item)
names = ["AUTH_SECRET", "BANK_ACCOUNT_ENCRYPTION_KEY", "MFA_ENCRYPTION_KEY", "MESSAGES_ENCRYPTION_KEY",
         "SMTP_ENCRYPTION_KEY", "MESSAGES_ENCRYPTION_KEY_PREVIOUS", "BACKUP_ENCRYPTION_KEY"]
required = names[:5]
safe = re.compile(r"^[A-Za-z0-9+/=._~-]+$")
missing = [n for n in required if not env.get(n, "").strip()]
if missing:
    sys.exit("the backup has no value for: " + ", ".join(missing))
with open(sys.argv[2], "w") as out:
    for n in names:
        v = env.get(n, "").strip()
        if not v:
            continue
        if not safe.match(v):
            sys.exit(f"{n} has characters this script can't copy safely; copy it by hand")
        out.write(f"{n}={v}\n")
PY
CREATED_ROOT=1
RESTORE_KEYS_FILE="$WORK/keys.env" INSTALL_ROOT="$INSTALL_ROOT" \
  "$HERE/new-install.sh" "$INSTANCE" "$ADDRESS" "$HTTPS_PORT" "$HTTP_PORT"
rm -f "$WORK/keys.env" "$WORK/app-env.json"

# shellcheck disable=SC1091
DB_USER="$(sed -n 's/^POSTGRES_USER=//p' "$ROOT/stack.env")"
DB_NAME="$(sed -n 's/^POSTGRES_DB=//p' "$ROOT/stack.env")"

# --- 4. Database -------------------------------------------------------------
say "starting the new install's database"
DB_STARTED=1
compose up -d postgres >/dev/null
for _ in $(seq 1 90); do
  compose exec -T postgres pg_isready -U "$DB_USER" -d "$DB_NAME" >/dev/null 2>&1 && break
  sleep 1
done
compose exec -T postgres pg_isready -U "$DB_USER" -d "$DB_NAME" >/dev/null || fail "the new database did not start."
sleep 2
TABLES="$(compose exec -T postgres psql -U "$DB_USER" -d "$DB_NAME" -At -c \
  "select count(*) from information_schema.tables where table_schema not in ('pg_catalog','information_schema')")"
[ "$TABLES" = "0" ] || fail "the new database is not empty ($TABLES tables)."

say "restoring the database (one transaction: all or nothing)"
compose exec -T postgres pg_restore -U "$DB_USER" -d "$DB_NAME" \
  --no-owner --no-privileges --exit-on-error --single-transaction < "$WORK/db.dump" \
  || fail "database restore failed; nothing was kept."

grep -v '^uploads.files=' "$WORK/counts.txt" | sort > "$WORK/expected.txt"
compose exec -T postgres psql -U "$DB_USER" -d "$DB_NAME" -At -F'=' -c "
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
  order by 1" | sort > "$WORK/actual.txt"
diff "$WORK/expected.txt" "$WORK/actual.txt" >/dev/null || {
  echo "Backed up vs restored:"; diff "$WORK/expected.txt" "$WORK/actual.txt" || true
  fail "row counts differ after the restore."
}
say "row counts match the backup"

# --- 5. Uploaded files ---------------------------------------------------------
say "restoring uploaded files"
docker volume create --label "com.docker.compose.project=$PROJECT" --label "com.docker.compose.volume=uploads" \
  "${PROJECT}_uploads" >/dev/null
docker run --rm -v "${PROJECT}_uploads":/data -v "$WORK":/in:ro "$HELPER_IMAGE" tar -xzf /in/uploads.tgz -C /data
EXPECTED_FILES="$(sed -n 's/^uploads.files=//p' "$WORK/counts.txt")"
ACTUAL_FILES="$(docker run --rm -v "${PROJECT}_uploads":/data:ro "$HELPER_IMAGE" sh -c 'find /data -type f | wc -l' | tr -d ' ')"
[ "$EXPECTED_FILES" = "$ACTUAL_FILES" ] || fail "uploaded file count differs (backup $EXPECTED_FILES, restored $ACTUAL_FILES)."
say "$ACTUAL_FILES uploaded files restored"

# --- 6. Stop the database; the stack deploy starts everything -------------------
compose stop postgres >/dev/null
compose rm -f postgres >/dev/null
DB_STARTED=""

STAMP_INFO="$(sed -n 's/^stamp=//p' "$WORK/info.txt")"
cat <<EOF

Restored backup ${STAMP_INFO} into new install "${INSTANCE}" (${ROOT}).
  Database: ${LATEST}, row counts match.   Uploaded files: ${ACTUAL_FILES}.

Next (details in deploy/install/README.md → "Restoring a backup"):
  1. Deploy the stack hr-${INSTANCE} exactly as for a new install
     (compose path docker-compose.install.yml, env file ${ROOT}/stack.env).
     The app applies any newer database changes on start.
  2. Install ${ROOT}/tls/ca.crt on the PCs that will use this address.
  3. Sign in with an account from the backup (same password and
     authenticator app as before). The first-run administrator is not created.
  4. Check people, payroll and documents. Background jobs are OFF, so no
     reminders or queued emails go out yet. When it looks right, set
     ENABLE_BACKGROUND_JOBS=true in the stack and redeploy.

Keep ${ROOT} safe: stack.env holds the same encryption keys as the backup.
EOF
