#!/usr/bin/env bash
# hr-restore.sh RUN_ID — restore a saved or uploaded backup, as asked for in
# Settings → Backups → Restore from a backup. Started by hr-backup-poll.sh.
#
# Replaces ALL of the install's data with the backup's, safely:
#   1. Reads the request (uploaded bundle + encrypted passphrase) and clears
#      the passphrase from the database straight away.
#   2. Decrypts the bundle and checks every checksum; refuses a backup newer
#      than the running app (its last database change must be in the image).
#   3. Takes a normal backup of the CURRENT data first (hr-backup.sh); stops
#      if that fails.
#   4. Loads the backup into a separate database and compares row counts,
#      while the app keeps running.
#   5. Stops the app, renames the current database to <db>_pre_restore_<stamp>
#      (kept, never dropped by this script) and the new one into its place,
#      swaps the uploaded files, applies newer database changes, converts
#      encrypted fields if the backup came from an install with other keys,
#      signs everyone out, pauses background jobs and email, records the
#      result, and starts the app again.
# If anything fails after the app stops, the previous database and files are
# put back and the app restarted, so the install is as it was before.
#
# Settings: the same backup.env as hr-backup.sh (DB_CONTAINER, APP_CONTAINER,
# DB_NAME, DB_USER, UPLOADS_VOLUME, BACKUP_ROOT) plus RESTORE_VOLUME.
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
RESTORE_VOLUME="${RESTORE_VOLUME:-turhc-connect-restore}"
BACKUP_ROOT="${BACKUP_ROOT:-$HOME/backups/hr-payroll}"
HELPER_IMAGE="${HELPER_IMAGE:-alpine:latest}"
HERE="$(dirname "$(readlink -f "$0")")"
# shellcheck source=hr-backup-lib.sh
. "$HERE/hr-backup-lib.sh"

RUN_ID="${1:-}"
[[ "$RUN_ID" =~ ^[A-Za-z0-9_-]{1,64}$ ]] || { echo "usage: hr-restore.sh RUN_ID" >&2; exit 2; }
[[ "$DB_NAME" =~ ^[a-z_][a-z0-9_]{0,40}$ ]] || { echo "unexpected DB_NAME" >&2; exit 2; }

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
STAMP_ID="$(echo "$STAMP" | tr 'A-Z' 'a-z')"
STARTED_EPOCH="$(date -u +%s)"
RESTORING_DB="${DB_NAME}_restoring"
PREVIOUS_DB="${DB_NAME}_pre_restore_${STAMP_ID}"
PHASE="checking"     # checking → loaded → stopped → db-swapped → files-swapped → done
UPLOAD_NAME=""
SAFETY=""
WORK=""

log() { echo "[$(date -u +%FT%TZ)] $*"; logger -t hr-restore -- "$*" 2>/dev/null || true; }
pg_admin() { docker exec -i "$DB_CONTAINER" psql -U "$DB_USER" -d postgres -At -q -v ON_ERROR_STOP=1 "$@"; }
progress() { # progress STAGE PERCENT DETAIL (stages: src/modules/admin/lib/restore-progress.ts)
  record_run "$RUN_ID" RUNNING "detail=$3"; record_stage "$RUN_ID" "$1" "$2"; log "$3"
}

app_healthy() {
  local health=""
  for _ in $(seq 1 90); do
    health="$(docker exec "$APP_CONTAINER" node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>r.text()).then(t=>console.log(t)).catch(()=>process.exit(1))" 2>/dev/null || true)"
    case "$health" in *'"status":"ok"'*'"db":"up"'*) return 0 ;; esac
    sleep 2
  done
  return 1
}

files_rollback() {
  docker run --rm -v "$UPLOADS_VOLUME":/data "$HELPER_IMAGE" sh -c '
    set -e; cd /data; [ -d .restore-old ] || exit 0
    mkdir -p .restore-failed
    find . -mindepth 1 -maxdepth 1 ! -name .restore-old ! -name .restore-failed -exec mv {} .restore-failed/ \;
    find .restore-old -mindepth 1 -maxdepth 1 -exec mv {} . \;
    rm -rf .restore-old .restore-failed' || log "could not put the previous files back"
}

rollback() {
  case "$PHASE" in
    files-swapped) files_rollback ;&
    db-swapped)
      pg_admin -v db="$DB_NAME" -v prev="$PREVIOUS_DB" -v failed="${DB_NAME}_failed_restore_${STAMP_ID}" <<'SQL' || log "could not put the previous database back"
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = :'db' AND pid <> pg_backend_pid();
ALTER DATABASE :"db" RENAME TO :"failed";
ALTER DATABASE :"prev" RENAME TO :"db";
DROP DATABASE IF EXISTS :"failed";
SQL
      ;&
    stopped) docker start "$APP_CONTAINER" >/dev/null 2>&1 || true ;;
  esac
  pg_admin -v r="$RESTORING_DB" <<'SQL' >/dev/null 2>&1 || true
DROP DATABASE IF EXISTS :"r";
SQL
  docker run --rm -v "$UPLOADS_VOLUME":/data "$HELPER_IMAGE" rm -rf /data/.restore-new >/dev/null 2>&1 || true
}

fail() {
  local reason="$1"
  trap - ERR
  log "FAILED: $reason"
  local undone="Nothing was changed."
  case "$PHASE" in stopped|db-swapped|files-swapped) undone="The previous data was put back." ;; esac
  rollback
  [ "$PHASE" = "checking" ] || [ "$PHASE" = "loaded" ] || app_healthy || log "app not healthy after rollback"
  record_run "$RUN_ID" FAILED finished=1 "detail=Not restored: $reason $undone"
  notify_admins ERROR "Restore failed" "The restore asked for in Settings → Backups did not finish: $reason $undone" "restore-$RUN_ID-failed"
  exit 1
}
trap 'fail "unexpected error (step at line $LINENO)."' ERR
cleanup() {
  [ -n "$WORK" ] && rm -rf "$WORK"
  # Never leave the app stopped.
  [ "$(docker inspect -f '{{.State.Running}}' "$APP_CONTAINER" 2>/dev/null)" = "true" ] || docker start "$APP_CONTAINER" >/dev/null 2>&1 || true
}
trap cleanup EXIT

mkdir -p "$BACKUP_ROOT"
exec 7>"$BACKUP_ROOT/.restore.lock"
flock -n 7 || { log "another restore is running"; exit 0; }

# --- 1. The request -------------------------------------------------------------
# Claimed in one step, so two helpers can never both run it, and the passphrase
# is cleared at the same time.
REQ="$(db_sql -v id="$RUN_ID" <<'SQL'
WITH asked AS (
  SELECT id, "uploadName", "secretCipher" FROM core.backup_runs
  WHERE id = :'id' AND kind = 'RESTORE' AND status = 'REQUESTED' FOR UPDATE
)
UPDATE core.backup_runs r SET status = 'RUNNING', "secretCipher" = NULL, "startedAt" = now(), "updatedAt" = now()
FROM asked WHERE r.id = asked.id
RETURNING COALESCE(asked."uploadName", '') || '|' || COALESCE(asked."secretCipher", '');
SQL
)"
[ -n "$REQ" ] || { log "restore $RUN_ID is not waiting"; exit 0; }
UPLOAD_NAME="${REQ%%|*}"; CIPHER="${REQ#*|}"
progress CHECK 3 "Opening and checking the backup."
log "restore $RUN_ID started ($UPLOAD_NAME)"
# Either an upload in the restore volume, or a backup saved on this server
# ("saved:<daily|weekly|monthly>/hr-payroll-<stamp>.tar.gpg", read from BACKUP_ROOT).
SAVED_PATH=""
if [[ "$UPLOAD_NAME" =~ ^saved:(daily|weekly|monthly)/(hr-payroll-[0-9]{8}T[0-9]{6}Z\.tar\.gpg)$ ]]; then
  SAVED_PATH="$BACKUP_ROOT/${BASH_REMATCH[1]}/${BASH_REMATCH[2]}"
  [ -f "$SAVED_PATH" ] && [ ! -L "$SAVED_PATH" ] || fail "that backup is no longer on the server."
else
  [[ "$UPLOAD_NAME" =~ ^[a-f0-9]{32}\.tar\.gpg$ ]] || fail "the upload is missing."
fi
[[ "$CIPHER" == v1:* ]] || fail "the passphrase is missing."
for c in "$DB_CONTAINER" "$APP_CONTAINER"; do
  [ "$(docker inspect -f '{{.State.Running}}' "$c" 2>/dev/null)" = "true" ] || fail "container $c is not running."
done

WORK="$(mktemp -d "$BACKUP_ROOT/.restore-XXXXXX")"
mkdir "$WORK/x"
CIPHER="$CIPHER" docker exec -i -e CIPHER "$APP_CONTAINER" node --input-type=module - < "$HERE/decrypt-share-password.mjs" > "$WORK/pass" 2>/dev/null \
  || fail "the passphrase could not be read."
unset CIPHER
if [ -n "$SAVED_PATH" ]; then
  # Copied now: the backup of the current data (below) may prune old dailies.
  cp "$SAVED_PATH" "$WORK/bundle.tar.gpg" || fail "the saved backup could not be read."
  if [ -s "$SAVED_PATH.sha256" ]; then
    [ "$(sha256sum "$WORK/bundle.tar.gpg" | cut -d' ' -f1)" = "$(cut -d' ' -f1 "$SAVED_PATH.sha256")" ] \
      || fail "the saved backup is damaged (checksum mismatch)."
  fi
else
  docker run --rm -v "$RESTORE_VOLUME":/in:ro "$HELPER_IMAGE" cat "/in/$UPLOAD_NAME" > "$WORK/bundle.tar.gpg" 2>/dev/null \
    || fail "the uploaded file could not be read."
fi

# --- 2. Decrypt, verify, version ---------------------------------------------------
if ! gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$WORK/pass" -d "$WORK/bundle.tar.gpg" 2>/dev/null | tar -xf - -C "$WORK/x" 2>/dev/null; then
  rm -f "$WORK/pass"
  fail "the file could not be opened (wrong passphrase, or not a backup from this app)."
fi
rm -f "$WORK/pass" "$WORK/bundle.tar.gpg"
for f in db.dump uploads.tgz app-env.json counts.txt info.txt manifest.sha256; do
  [ -s "$WORK/x/$f" ] || fail "the backup is missing $f."
done
(cd "$WORK/x" && sha256sum -c --quiet manifest.sha256 >/dev/null 2>&1) || fail "a file inside the backup is damaged (checksum mismatch)."
LATEST="$(sed -n 's/^latest_migration=//p' "$WORK/x/info.txt")"
BACKUP_STAMP="$(sed -n 's/^stamp=//p' "$WORK/x/info.txt")"
[[ "$LATEST" =~ ^[0-9]{14}_[A-Za-z0-9_]+$ ]] || fail "the backup doesn't record its database version."
docker exec "$APP_CONTAINER" test -d "/app/prisma/migrations/$LATEST" \
  || fail "the backup is from a newer version of the app than this one. Update the app first."

# Keys: the backup's (old) and this install's (new), with the app's fallbacks.
docker inspect "$APP_CONTAINER" --format '{{json .Config.Env}}' > "$WORK/current-env.json"
python3 -I - "$WORK/x/app-env.json" "$WORK/current-env.json" "$WORK/keys.json" "$WORK/app.env" <<'PY'
import json, sys
def load(path):
    return dict(item.split("=", 1) for item in json.load(open(path)) if "=" in item)
def resolve(env):
    g = lambda name: env.get(name, "").strip()
    auth = g("AUTH_SECRET")
    return {
        "bank": g("BANK_ACCOUNT_ENCRYPTION_KEY") or auth,
        "mfa": g("MFA_ENCRYPTION_KEY"),
        "messages": g("MESSAGES_ENCRYPTION_KEY"),
        "smtp": g("SMTP_ENCRYPTION_KEY") if len(g("SMTP_ENCRYPTION_KEY")) >= 16 else auth,
        "share": g("BACKUP_ENCRYPTION_KEY") or auth,
    }
old, cur = load(sys.argv[1]), load(sys.argv[2])
json.dump({"old": resolve(old), "new": resolve(cur)}, open(sys.argv[3], "w"))
# The running app's environment, for one-off containers of its image.
with open(sys.argv[4], "w") as out:
    for item in json.load(open(sys.argv[2])):
        if "=" in item and "\n" not in item:
            out.write(item + "\n")
PY
rm -f "$WORK/x/app-env.json" "$WORK/current-env.json"
NEEDS_REKEY="$(python3 -I -c 'import json,sys; k=json.load(open(sys.argv[1])); print("yes" if any(k["old"][n] and k["new"][n] and k["old"][n]!=k["new"][n] for n in k["old"]) else "no")' "$WORK/keys.json")"
log "backup $BACKUP_STAMP verified (database $LATEST; other keys: $NEEDS_REKEY)"

# --- 3. Back up the current data first ----------------------------------------------
progress SAVE_CURRENT 12 "Backing up the current data first."
HR_RESTORE_SAFETY_BACKUP=1 "$HERE/hr-backup.sh" >> "$BACKUP_ROOT/backup.log" 2>&1 || true
SAFETY="$(python3 -I - "$BACKUP_ROOT/last-status.json" "$STARTED_EPOCH" <<'PY'
import json, sys, datetime
try:
    s = json.load(open(sys.argv[1]))
    when = datetime.datetime.strptime(s["stamp"], "%Y%m%dT%H%M%SZ").replace(tzinfo=datetime.timezone.utc).timestamp()
    ok = s.get("result") in ("ok", "partial") and when >= int(sys.argv[2]) - 5 and "local backup verified" in s.get("detail", "")
    print(s["file"] if ok else "")
except Exception:
    print("")
PY
)"
[ -n "$SAFETY" ] || fail "the backup of the current data did not succeed, so nothing was restored."
log "current data saved in $SAFETY"

# --- 4. Load the backup beside the live database --------------------------------------
progress LOAD 25 "Loading the records (the app keeps running)."
pg_admin -v r="$RESTORING_DB" -v owner="$DB_USER" >/dev/null <<'SQL'
DROP DATABASE IF EXISTS :"r";
CREATE DATABASE :"r" OWNER :"owner";
SQL
# pg_restore names each table as it loads it: that moves the bar from 25 to 60.
TABLES="$(docker exec -i "$DB_CONTAINER" pg_restore -l < "$WORK/x/db.dump" | grep -c ' TABLE DATA ' || true)"
follow_load() {
  local line loaded=0 pct shown=25
  while IFS= read -r line; do
    case "$line" in *"processing data for table"*) loaded=$((loaded + 1)) ;; *) continue ;; esac
    [ "$TABLES" -gt 0 ] || continue
    pct=$(( 25 + loaded * 35 / TABLES ))
    if [ "$pct" -ge $((shown + 2)) ] && [ "$pct" -le 60 ]; then shown=$pct; record_stage "$RUN_ID" LOAD "$pct"; fi
  done
  return 0
}
docker exec -i "$DB_CONTAINER" pg_restore -U "$DB_USER" -d "$RESTORING_DB" --verbose \
  --no-owner --no-privileges --exit-on-error --single-transaction < "$WORK/x/db.dump" 2>&1 >/dev/null | follow_load \
  || fail "the backup's database could not be loaded."
PHASE="loaded"
grep -v '^uploads.files=' "$WORK/x/counts.txt" | sort > "$WORK/expected.txt"
docker exec "$DB_CONTAINER" psql -U "$DB_USER" -d "$RESTORING_DB" -At -F'=' -c "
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
diff -q "$WORK/expected.txt" "$WORK/actual.txt" >/dev/null || fail "the loaded backup's row counts don't match the backup."
EXPECTED_FILES="$(sed -n 's/^uploads.files=//p' "$WORK/x/counts.txt")"
EMPLOYEES="$(sed -n 's/^hr.employees=//p' "$WORK/expected.txt")"

progress FILES 62 "Copying documents and photos."
# Files go into a side folder first, so the swap is quick.
docker run --rm -i -v "$UPLOADS_VOLUME":/data "$HELPER_IMAGE" sh -c \
  'rm -rf /data/.restore-new && mkdir /data/.restore-new && tar -xzf - -C /data/.restore-new' < "$WORK/x/uploads.tgz" \
  || fail "the backup's files could not be unpacked."
GOT_FILES="$(docker run --rm -v "$UPLOADS_VOLUME":/data:ro "$HELPER_IMAGE" sh -c 'find /data/.restore-new -type f | wc -l' | tr -d ' ')"
[ "$GOT_FILES" = "$EXPECTED_FILES" ] || fail "the backup's file count doesn't match ($GOT_FILES of $EXPECTED_FILES)."

# --- 5. Switch over (app offline) ----------------------------------------------------
progress SWITCH 75 "Switching to the backup. The app is offline for a few minutes."
APP_IMAGE="$(docker inspect -f '{{.Image}}' "$APP_CONTAINER")"
APP_NETWORK="$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$APP_CONTAINER" | awk '{print $1}')"
docker stop "$APP_CONTAINER" >/dev/null
PHASE="stopped"
pg_admin -v db="$DB_NAME" -v prev="$PREVIOUS_DB" -v r="$RESTORING_DB" >/dev/null <<'SQL'
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN (:'db', :'r') AND pid <> pg_backend_pid();
ALTER DATABASE :"db" RENAME TO :"prev";
ALTER DATABASE :"r" RENAME TO :"db";
SQL
PHASE="db-swapped"
docker run --rm -v "$UPLOADS_VOLUME":/data "$HELPER_IMAGE" sh -c '
  set -e; cd /data; rm -rf .restore-old; mkdir .restore-old
  find . -mindepth 1 -maxdepth 1 ! -name .restore-old ! -name .restore-new -exec mv {} .restore-old/ \;
  find .restore-new -mindepth 1 -maxdepth 1 -exec mv {} . \;
  rmdir .restore-new' || fail "the files could not be switched."
PHASE="files-swapped"
# Drill hook: proves the rollback (used by the release test, never set in cron).
[ "${HR_RESTORE_DRILL_FAIL:-}" = "after-swap" ] && fail "drill: stopped on purpose after the switch."

# Newer database changes, then keys, as the app image itself would.
docker run --rm --network "$APP_NETWORK" --env-file "$WORK/app.env" -v "$UPLOADS_VOLUME":/app/uploads \
  "$APP_IMAGE" --migrate-only >> "$BACKUP_ROOT/restore.log" 2>&1 || fail "the app's newer database changes could not be applied."
REKEY_NOTE=""
if [ "$NEEDS_REKEY" = "yes" ]; then
  REKEY_OUT="$( { printf 'const KEYS = %s;\n' "$(cat "$WORK/keys.json")"; cat "$HERE/rekey-restored.mjs"; } \
    | docker run --rm -i --network "$APP_NETWORK" --env-file "$WORK/app.env" --entrypoint node "$APP_IMAGE" --input-type=module - 2>&1 )" \
    || fail "encrypted details could not be converted to this install's keys."
  log "keys converted: $REKEY_OUT"
  REKEY_NOTE=" It came from another install, so bank numbers, two-step set-ups and messages were converted to this install's keys; people who use two-step recovery codes need new ones."
fi
rm -f "$WORK/keys.json"

# Everyone signs in again; jobs and email wait for an administrator.
REASON="Restored from backup $BACKUP_STAMP on $(date -u +'%d %b %Y %H:%M') UTC."
db_sql -v id="$RUN_ID" -v reason="$REASON" -v bk="bk_$BACKUP_STAMP" >/dev/null <<'SQL'
-- A backup's dump holds its own run (and any other in flight) as unfinished;
-- close them so the restored install doesn't show "Backup running…" forever.
UPDATE core.backup_runs SET
  status = CASE WHEN id = :'bk' THEN 'OK' ELSE 'FAILED' END,
  "finishedAt" = COALESCE("finishedAt", now()), "secretCipher" = NULL, "updatedAt" = now(),
  detail = CASE WHEN id = :'bk' THEN 'Saved on the server. This is the backup that was restored.'
                ELSE 'Not finished: the data was replaced by a restore while this was in progress.' END
WHERE status IN ('REQUESTED', 'RUNNING') AND id <> :'id';
UPDATE core.user_sessions SET "revokedAt" = now(), "revokeReason" = 'system_restore' WHERE "revokedAt" IS NULL;
INSERT INTO core.operation_holds (id, scope, reason, "createdAt")
VALUES ('hold_jobs_' || :'id', 'JOBS', :'reason', now()), ('hold_email_' || :'id', 'EMAIL', :'reason', now())
ON CONFLICT (id) DO NOTHING;
SQL
DETAIL="Restored backup $BACKUP_STAMP ($EMPLOYEES people, $EXPECTED_FILES files). Today's data was saved first in $SAFETY.${REKEY_NOTE} Background jobs and email are paused until you resume them."
record_run "$RUN_ID" OK kind=RESTORE trigger=REQUESTED started=1 finished=1 "file=$SAFETY" "detail=$DETAIL"
record_stage "$RUN_ID" DONE 100
db_sql -v id="$RUN_ID" -v detail="$DETAIL" >/dev/null <<'SQL'
INSERT INTO audit.audit_events (id, "moduleKey", action, "entityType", "entityId", description, "createdAt")
VALUES ('restore_' || :'id', 'admin', 'RESTORE', 'BackupRun', :'id', :'detail', now())
ON CONFLICT (id) DO NOTHING;
SQL

docker start "$APP_CONTAINER" >/dev/null
app_healthy || fail "the app did not start on the restored data."
PHASE="done"

# --- 6. Tidy up ------------------------------------------------------------------------
docker run --rm -v "$UPLOADS_VOLUME":/data "$HELPER_IMAGE" rm -rf /data/.restore-old || true
[ -n "$SAVED_PATH" ] || docker run --rm -v "$RESTORE_VOLUME":/in "$HELPER_IMAGE" rm -f "/in/$UPLOAD_NAME" || true
notify_admins SUCCESS "Backup restored" "$DETAIL" "restore-$RUN_ID-ok"
log "restore $RUN_ID done in $(( $(date -u +%s) - STARTED_EPOCH ))s; previous database kept as $PREVIOUS_DB"
