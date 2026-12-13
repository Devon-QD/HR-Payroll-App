# shellcheck shell=bash
# Shared helpers for hr-backup.sh and hr-backup-check.sh. Source, don't run.

# notify_admins SEVERITY TITLE MESSAGE DEDUPE_KEY
#   Adds an in-app notification for every active System Administrator,
#   at most once per DEDUPE_KEY (relatedType BACKUP_ALERT). Insert-only:
#   it never changes or removes existing rows. Never fails the caller.
notify_admins() {
  local severity="$1" title="$2" message="$3" key="$4"
  docker exec -i "${DB_CONTAINER:-turhc-connect-postgres}" \
    psql -U "${DB_USER:-turhc_connect}" -d "${DB_NAME:-turhc_connect}" -q -v ON_ERROR_STOP=1 \
      -v sev="$severity" -v title="$title" -v msg="$message" -v key="$key" >/dev/null 2>&1 <<'SQL' || true
WITH existing AS (
  SELECT 1 FROM notifications.notifications
  WHERE "relatedType" = 'BACKUP_ALERT' AND "relatedId" = :'key'
), created AS (
  INSERT INTO notifications.notifications (id, title, message, severity, "moduleKey", "actionUrl", "relatedType", "relatedId", "createdAt")
  SELECT 'bkp' || md5(:'key'), :'title', :'msg', CAST(:'sev' AS notifications."NotificationSeverity"),
         'administration', '/administration', 'BACKUP_ALERT', :'key', now()
  WHERE NOT EXISTS (SELECT 1 FROM existing)
  RETURNING id
)
INSERT INTO notifications.notification_recipients ("notificationId", "userId", status, "createdAt", "updatedAt")
SELECT c.id, u.id, 'UNREAD', now(), now()
FROM created c
JOIN core.users u ON u."isActive" = true AND u."archivedAt" IS NULL
WHERE EXISTS (
  SELECT 1 FROM core.user_roles ur JOIN core.roles r ON r.id = ur."roleId"
  WHERE ur."userId" = u.id AND ur.status = 'ACTIVE' AND r.code IN ('SYSTEM_ADMINISTRATOR', 'SUPER_ADMINISTRATOR')
);
SQL
}

# ---------------------------------------------------------------------------
# Settings → Backups (v0.44.0). The app stores where copies go; these helpers
# read them, copy to a Windows share / NAS with the hr-backup-smb helper
# image (smbclient, no mounts or sudo), and record each run in
# core.backup_runs so the settings page can show it. All tolerate an older
# app without the table or setting (they then do nothing).
# ---------------------------------------------------------------------------
SMB_IMAGE="${SMB_IMAGE:-hr-backup-smb:1}"
LIB_DIR="$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"

db_sql() { # db_sql [psql -v args…] < SQL ; prints rows (-At)
  docker exec -i "${DB_CONTAINER:-turhc-connect-postgres}" \
    psql -U "${DB_USER:-turhc_connect}" -d "${DB_NAME:-turhc_connect}" -At -q -v ON_ERROR_STOP=1 "$@"
}

# load_app_settings: sets APP_SETTINGS=1 and USB_ENABLED, USB_BACKUP_LABEL,
# NET_ENABLED, NET_SHARE, NET_FOLDER, NET_USER, NET_DOMAIN, NET_PASS_CIPHER
# when the app has saved settings; otherwise leaves backup.env values alone.
load_app_settings() {
  APP_SETTINGS=0
  local json
  json="$(db_sql <<'SQL' 2>/dev/null || true
SELECT value::text FROM core.domain_settings
WHERE "settingCode" = 'backup.offsite' AND status = 'ACTIVE'
ORDER BY "updatedAt" DESC LIMIT 1;
SQL
)"
  [ -n "$json" ] || return 0
  eval "$(printf '%s' "$json" | python3 -I -c '
import json, shlex, sys
v = json.load(sys.stdin)
u = v.get("usb") or {}; n = v.get("network") or {}
out = {
  "USB_ENABLED": "true" if u.get("enabled", True) else "false",
  "USB_BACKUP_LABEL": str(u.get("label") or "HRBACKUP"),
  "NET_ENABLED": "true" if n.get("enabled") else "false",
  "NET_SHARE": str(n.get("share") or ""),
  "NET_FOLDER": str(n.get("folder") or "hr-payroll"),
  "NET_USER": str(n.get("username") or ""),
  "NET_DOMAIN": str(n.get("domain") or ""),
  "NET_PASS_CIPHER": str(n.get("passwordCipher") or ""),
}
for k, val in out.items(): print(f"{k}={shlex.quote(val)}")
')"
  APP_SETTINGS=1
}

# smb_auth_file DIR: writes DIR/auth (mode 600) for smbclient -A; returns 1 if
# the password can't be decrypted.
smb_auth_file() {
  local dir="$1" pass
  pass="$(docker exec -i -e CIPHER="$NET_PASS_CIPHER" "${APP_CONTAINER:-turhc-connect-app}" \
    node --input-type=module - < "$LIB_DIR/decrypt-share-password.mjs" 2>/dev/null)" || return 1
  [ -n "$pass" ] || return 1
  ( umask 077; { echo "username = $NET_USER"; echo "password = $pass"; [ -n "$NET_DOMAIN" ] && echo "domain = $NET_DOMAIN"; } > "$dir/auth" )
  chmod 644 "$dir/auth" # read by the helper container's user; DIR itself is 700
}

# smb DIR "commands" : runs smbclient against the share with DIR mounted at
# /work (read-write) and the auth file inside it. Prints smbclient output.
smb() {
  local dir="$1" cmds="$2"
  # In the helper container smbclient is installed, and DIR isn't on the host.
  if [ "${SMB_LOCAL:-}" = "1" ]; then
    smbclient "$NET_SHARE" -A "$dir/auth" -m SMB3 -t 60 -c "${cmds//\/work\//$dir/}" 2>&1
    return
  fi
  docker run --rm -v "$dir":/work "$SMB_IMAGE" \
    smbclient "$NET_SHARE" -A /work/auth -m SMB3 -t 60 -c "$cmds" 2>&1
}

# smb_state OUTPUT : classify smbclient output into a copy state.
smb_state() {
  case "$1" in
    *NT_STATUS_LOGON_FAILURE*|*NT_STATUS_ACCESS_DENIED*|*NT_STATUS_ACCOUNT*|*NT_STATUS_WRONG_PASSWORD*) echo "auth-failed" ;;
    *NT_STATUS_BAD_NETWORK_NAME*|*NT_STATUS_HOST_UNREACHABLE*|*NT_STATUS_IO_TIMEOUT*|*NT_STATUS_CONNECTION_REFUSED*|*NT_STATUS_UNSUCCESSFUL*|*"Connection to"*"failed"*|*NT_STATUS_NETWORK_UNREACHABLE*) echo "unreachable" ;;
    *) echo "failed" ;;
  esac
}

# smb_mkdirs DIR : create NET_FOLDER (and each parent) plus daily/weekly/monthly.
smb_mkdirs() {
  local dir="$1" path="" seg cmds=""
  local IFS='/'
  for seg in $NET_FOLDER; do
    path="${path:+$path/}$seg"; cmds+="mkdir \"$path\"; "
  done
  unset IFS
  cmds+="mkdir \"$NET_FOLDER/daily\"; mkdir \"$NET_FOLDER/weekly\"; mkdir \"$NET_FOLDER/monthly\""
  smb "$dir" "$cmds" >/dev/null || true
}

# expired_backups TIER KEEP : reads bundle names, prints the ones to delete.
# KEEP counts dates, not files: the last backup of each of the newest KEEP days
# (daily), Sundays (weekly) or months (monthly) stays, however many were made on
# one day. In daily the newest KEEP_RECENT stay too, so the backups made just
# before recent updates are still there. Other names are never printed.
expired_backups() {
  local len=8 recent=0
  [ "$1" = "monthly" ] && len=6
  [ "$1" = "daily" ] && recent="${KEEP_RECENT:-14}"
  grep -xE 'hr-payroll-[0-9]{8}T[0-9]{6}Z\.tar\.gpg' | sort -ru \
    | awk -v keep="$2" -v recent="$recent" -v len="$len" '
        BEGIN { keep = int(keep); if (keep < 1) keep = 1 }
        { date = substr($0, 12, len); last = !(date in seen); seen[date] = 1; if (last) dates++ }
        !(last && dates <= keep) && NR > recent' || true
}

# copy_to_share FILE KEEP_DAILY KEEP_WEEKLY KEEP_MONTHLY IS_WEEKLY IS_MONTHLY
# Copies FILE and FILE.sha256 to the share, reads it back to check the
# checksum, then prunes only this script's own bundles beyond retention.
# Sets NET_STATE (ok / auth-failed / unreachable / failed).
copy_to_share() {
  local file="$1" keep_d="$2" keep_w="$3" keep_m="$4" weekly="$5" monthly="$6"
  local name; name="$(basename "$file")"
  local dir; dir="$(mktemp -d)"; chmod 755 "$dir"
  NET_STATE="failed"
  if ! smb_auth_file "$dir"; then NET_STATE="failed"; NET_DETAIL="the share password couldn't be read (save it again)"; rm -rf "$dir"; return 1; fi
  cp "$file" "$file.sha256" "$dir/" && chmod 644 "$dir/$name" "$dir/$name.sha256"
  mkdir "$dir/back" && chmod 777 "$dir/back"
  smb_mkdirs "$dir"
  local out targets="daily"
  [ "$weekly" = "1" ] && targets+=" weekly"
  [ "$monthly" = "1" ] && targets+=" monthly"
  local t
  for t in $targets; do
    out="$(smb "$dir" "cd \"$NET_FOLDER/$t\"; put \"/work/$name\" \"$name\"; put \"/work/$name.sha256\" \"$name.sha256\"")" \
      || { NET_STATE="$(smb_state "$out")"; rm -rf "$dir"; return 1; }
    case "$out" in *NT_STATUS_*) NET_STATE="$(smb_state "$out")"; rm -rf "$dir"; return 1 ;; esac
  done
  # Read the daily copy back and check it.
  out="$(smb "$dir" "cd \"$NET_FOLDER/daily\"; get \"$name\" \"/work/back/$name\"")" || { NET_STATE="$(smb_state "$out")"; rm -rf "$dir"; return 1; }
  if ! (cd "$dir/back" && cp "../$name.sha256" . && sha256sum -c --quiet "$name.sha256" >/dev/null 2>&1); then
    NET_STATE="failed"; NET_DETAIL="the copy on the share didn't match"; rm -rf "$dir"; return 1
  fi
  # Retention on the share: only hr-payroll-*.tar.gpg (+ .sha256) we made.
  local keep
  for t in daily:"$keep_d" weekly:"$keep_w" monthly:"$keep_m"; do
    keep="${t#*:}"; t="${t%%:*}"
    out="$(smb "$dir" "cd \"$NET_FOLDER/$t\"; ls hr-payroll-*.tar.gpg")" || continue
    printf '%s\n' "$out" | grep -oE 'hr-payroll-[0-9]{8}T[0-9]{6}Z\.tar\.gpg' | expired_backups "$t" "$keep" | while read -r old; do
      smb "$dir" "cd \"$NET_FOLDER/$t\"; del \"$old\"; del \"$old.sha256\"" >/dev/null </dev/null || true
    done
  done
  rm -rf "$dir"
  NET_STATE="ok"
}

# test_share : write, read back and delete a small file. Sets NET_STATE.
test_share() {
  local dir; dir="$(mktemp -d)"; chmod 755 "$dir"
  NET_STATE="failed"
  if ! smb_auth_file "$dir"; then NET_DETAIL="the share password couldn't be read (save it again)"; rm -rf "$dir"; return 1; fi
  echo "TURHC backup test $(date -u +%FT%TZ)" > "$dir/hr-backup-test.txt"; chmod 644 "$dir/hr-backup-test.txt"
  smb_mkdirs "$dir"
  local out
  out="$(smb "$dir" "cd \"$NET_FOLDER\"; put \"/work/hr-backup-test.txt\" \"hr-backup-test.txt\"; del \"hr-backup-test.txt\"")"
  local rc=$?
  rm -rf "$dir"
  if [ $rc -ne 0 ] || [[ "$out" == *NT_STATUS_* ]]; then NET_STATE="$(smb_state "$out")"; return 1; fi
  NET_STATE="ok"
}

# record_run ID STATUS [field=value …] : upsert a core.backup_runs row.
# Fields: kind, trigger, file, bytes, usb, network, detail, started, finished.
record_run() {
  local id="$1" status="$2"; shift 2
  local kind="" trigger="" file="" bytes="" usb="" net="" detail="" started="" finished=""
  local kv
  for kv in "$@"; do
    case "$kv" in
      kind=*) kind="${kv#*=}" ;; trigger=*) trigger="${kv#*=}" ;; file=*) file="${kv#*=}" ;;
      bytes=*) bytes="${kv#*=}" ;; usb=*) usb="${kv#*=}" ;; network=*) net="${kv#*=}" ;;
      detail=*) detail="${kv#*=}" ;; started=*) started="1" ;; finished=*) finished="1" ;;
    esac
  done
  db_sql -v id="$id" -v status="$status" -v kind="$kind" -v trigger="$trigger" -v file="$file" -v bytes="$bytes" \
    -v usb="$usb" -v net="$net" -v detail="$detail" -v started="$started" -v finished="$finished" >/dev/null 2>&1 <<'SQL' || true
INSERT INTO core.backup_runs (id, kind, trigger, status, "requestedAt", "startedAt", "createdAt", "updatedAt")
VALUES (:'id', COALESCE(NULLIF(:'kind', ''), 'BACKUP'), COALESCE(NULLIF(:'trigger', ''), 'SCHEDULED'), :'status', now(), now(), now(), now())
ON CONFLICT (id) DO NOTHING;
UPDATE core.backup_runs SET
  status = :'status',
  "startedAt" = CASE WHEN :'started' = '1' THEN COALESCE("startedAt", now()) ELSE "startedAt" END,
  "finishedAt" = CASE WHEN :'finished' = '1' THEN now() ELSE "finishedAt" END,
  "fileName" = COALESCE(NULLIF(:'file', ''), "fileName"),
  bytes = COALESCE(NULLIF(:'bytes', '')::bigint, bytes),
  "usbState" = COALESCE(NULLIF(:'usb', ''), "usbState"),
  "networkState" = COALESCE(NULLIF(:'net', ''), "networkState"),
  detail = COALESCE(NULLIF(:'detail', ''), detail),
  "updatedAt" = now()
WHERE id = :'id';
SQL
}

# record_stage ID STAGE PERCENT : where a restore has got to, for the progress
# window. Ignored by a database without the columns (an older version).
record_stage() {
  db_sql -v id="$1" -v stage="$2" -v pct="$3" >/dev/null 2>&1 <<'SQL' || true
UPDATE core.backup_runs SET stage = :'stage', progress = CAST(:'pct' AS integer), "updatedAt" = now() WHERE id = :'id';
SQL
}

# mark_helper KIND : keep this server's marker row fresh, so the app knows
# requests are picked up. Dated 2000 so it never shows among recent backups.
mark_helper() {
  db_sql -v id="$(echo "$1" | tr 'A-Z' 'a-z')" -v kind="$1" >/dev/null 2>&1 <<'SQL' || true
INSERT INTO core.backup_runs (id, kind, trigger, status, "requestedAt", "createdAt", "updatedAt")
VALUES (:'id', :'kind', 'SCHEDULED', 'OK', '2000-01-01', now(), now())
ON CONFLICT (id) DO UPDATE SET "updatedAt" = now();
SQL
}
