#!/usr/bin/env bash
# refresh-staging.sh — rebuild staging from the latest production backup,
# anonymised. Reads production only through the encrypted backup bundle;
# never connects to the production database.
#
#   deploy/staging/refresh-staging.sh [bundle.tar.gpg]
#
# Result: https://10.1.1.40:3443 with fictional people, fake bank numbers,
# placeholder documents, email/jobs off and no internet access for the app.
# Sign-in details: ~/.config/hr-staging/credentials.txt (mode 600).
set -Eeuo pipefail
umask 077

HERE="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
CFG="$HOME/.config/hr-staging"
TLS="$HOME/.config/hr-tls"
ENV_FILE="$CFG/staging.env"
CREDS="$CFG/credentials.txt"
BACKUP_ROOT="${BACKUP_ROOT:-$HOME/backups/hr-payroll}"
PASSPHRASE_FILE="${PASSPHRASE_FILE:-$HOME/.config/hr-backup/passphrase}"
IMAGE="${HR_STAGING_IMAGE:-turhc-connect-app:staging}"
DB=turhc_staging
DBUSER=turhc_staging
COMPOSE=(docker compose -f "$HERE/docker-compose.staging.yml")
WORK=""

log() { echo "[$(date -u +%FT%TZ)] $*"; }
cleanup() { [ -n "$WORK" ] && rm -rf "$WORK"; }
trap cleanup EXIT
fail() {
  log "FAILED: $*"
  # Never leave a half-anonymised copy behind.
  docker exec hr-staging-postgres psql -U "$DBUSER" -d postgres -q -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)" >/dev/null 2>&1 || true
  docker exec hr-staging-postgres psql -U "$DBUSER" -d postgres -q -c "CREATE DATABASE $DB" >/dev/null 2>&1 || true
  exit 1
}

mkdir -p "$CFG" "$TLS/ca" "$TLS/staging"
chmod 700 "$CFG" "$TLS" "$TLS/ca"

# --- secrets (generated once) ------------------------------------------------
if [ ! -s "$ENV_FILE" ]; then
  PGPW="$(openssl rand -hex 24)"
  {
    echo "POSTGRES_PASSWORD=$PGPW"
    echo "DATABASE_URL=postgresql://$DBUSER:$PGPW@db:5432/$DB"
    echo "AUTH_SECRET=$(openssl rand -base64 48 | tr -d '\n')"
    echo "BANK_ACCOUNT_ENCRYPTION_KEY=staging-$(openssl rand -hex 32)"
    echo "SMTP_ENCRYPTION_KEY=staging-$(openssl rand -hex 32)"
  } > "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  log "generated staging secrets in $ENV_FILE"
fi
# Secrets added by later releases: appended once to an existing file, never
# replaced (a new key would make data encrypted under the old one unreadable).
for name in MFA_ENCRYPTION_KEY MESSAGES_ENCRYPTION_KEY; do
  if ! grep -q "^$name=" "$ENV_FILE"; then
    echo "$name=staging-$(openssl rand -hex 32)" >> "$ENV_FILE"
    log "added $name to $ENV_FILE"
  fi
done
if [ ! -s "$CREDS" ]; then
  printf 'url=https://10.1.1.40:3443\npassword=%s\n' "$(openssl rand -base64 18 | tr -d '/+=\n')" > "$CREDS"
  chmod 600 "$CREDS"
fi
STAGING_PASSWORD="$(sed -n 's/^password=//p' "$CREDS")"

# --- TLS: local CA (shared with production later) + staging certificate ------
if [ ! -s "$TLS/ca/ca.key" ]; then
  openssl req -x509 -newkey rsa:3072 -nodes -days 3650 -subj "/CN=HR Payroll Local CA" \
    -keyout "$TLS/ca/ca.key" -out "$TLS/ca/ca.crt" >/dev/null 2>&1
  chmod 600 "$TLS/ca/ca.key"
  log "created local CA $TLS/ca/ca.crt (install it on office PCs to remove browser warnings)"
fi
if [ ! -s "$TLS/staging/server.crt" ]; then
  openssl req -newkey rsa:2048 -nodes -subj "/CN=10.1.1.40" \
    -keyout "$TLS/staging/server.key" -out "$TLS/staging/server.csr" >/dev/null 2>&1
  printf 'subjectAltName=IP:10.1.1.40,DNS:localhost\nextendedKeyUsage=serverAuth\n' > "$TLS/staging/ext.cnf"
  openssl x509 -req -in "$TLS/staging/server.csr" -CA "$TLS/ca/ca.crt" -CAkey "$TLS/ca/ca.key" -CAcreateserial \
    -days 825 -extfile "$TLS/staging/ext.cnf" -out "$TLS/staging/server.crt" >/dev/null 2>&1
  chmod 644 "$TLS/staging/server.key" "$TLS/staging/server.crt"   # read by the proxy container (node user)
  log "issued staging certificate"
fi

docker image inspect "$IMAGE" >/dev/null 2>&1 || { log "image $IMAGE not found; build it first"; exit 1; }

# --- 1. decrypt the latest backup into a private temp dir --------------------
BUNDLE="${1:-$(ls -1 "$BACKUP_ROOT"/daily/hr-payroll-*.tar.gpg | sort | tail -1)}"
log "source bundle: $(basename "$BUNDLE")"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/hr-staging-XXXXXX")"
gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$PASSPHRASE_FILE" -d "$BUNDLE" | tar -xf - -C "$WORK"
(cd "$WORK" && sha256sum -c --quiet manifest.sha256)

# --- 2. fresh staging database -----------------------------------------------
"${COMPOSE[@]}" up -d db >/dev/null
for _ in $(seq 1 60); do docker exec hr-staging-postgres pg_isready -U "$DBUSER" -d postgres >/dev/null 2>&1 && break; sleep 1; done
"${COMPOSE[@]}" stop app edge >/dev/null 2>&1 || true
docker exec hr-staging-postgres psql -U "$DBUSER" -d postgres -q -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)" -c "CREATE DATABASE $DB" || fail "recreate database"
docker exec -i hr-staging-postgres pg_restore -U "$DBUSER" -d "$DB" --no-owner --no-privileges --exit-on-error \
  < "$WORK/db.dump" || fail "restore"
log "restored into staging database"

# --- 3. anonymise (with leak check) ------------------------------------------
PWHASH="$(STAGING_PASSWORD="$STAGING_PASSWORD" python3 -I -c '
import hashlib, os, secrets
pw = os.environ["STAGING_PASSWORD"].encode()
salt = secrets.token_hex(16)
print("scrypt$" + salt + "$" + hashlib.scrypt(pw, salt=salt.encode(), n=16384, r=8, p=1, dklen=64).hex())')"
docker exec -i hr-staging-postgres psql -U "$DBUSER" -d "$DB" -q -v ON_ERROR_STOP=1 -v pwhash="$PWHASH" \
  < "$HERE/anonymize.sql" 2>&1 | grep -E "NOTICE|WARNING|ERROR" || true
docker exec hr-staging-postgres psql -U "$DBUSER" -d "$DB" -At -c "select count(*) from pg_namespace where nspname='staging_anon'" | grep -qx 0 \
  || fail "anonymisation did not complete"
docker exec hr-staging-postgres psql -U "$DBUSER" -d "$DB" -At -c "select count(*) from core.organizations where name like '[STAGING]%'" | grep -qvx 0 \
  || fail "anonymisation did not commit"
rm -f "$WORK/db.dump" "$WORK/app-env.json"
log "anonymised; leak check passed"

# --- 4. uploads → placeholders with anonymised paths -------------------------
mkdir -p "$WORK/uploads-src" "$WORK/uploads"
tar -xzf "$WORK/uploads.tgz" -C "$WORK/uploads-src"
rm -f "$WORK/uploads.tgz"
python3 -I "$HERE/placeholder-uploads.py" "$WORK/uploads-src" "$WORK/uploads"
rm -rf "$WORK/uploads-src"
docker rm -f hr-staging-app >/dev/null 2>&1 || true
docker volume rm -f hr-staging_hr-staging-uploads >/dev/null 2>&1 || true
docker volume create --label com.docker.compose.project=hr-staging \
  --label com.docker.compose.volume=hr-staging-uploads hr-staging_hr-staging-uploads >/dev/null
docker run --rm -v hr-staging_hr-staging-uploads:/data -v "$WORK/uploads":/in:ro alpine:latest \
  sh -c 'find /data -mindepth 1 -delete && cp -a /in/. /data/ && chown -R 1001:1001 /data'
log "uploads replaced with placeholders ($(find "$WORK/uploads" -type f | wc -l) files)"

# --- 5. start app + proxy, re-key bank numbers --------------------------------
# Stand-in backup folder for Settings → Backups → Saved backups: one dummy
# bundle (random bytes behind a GPG header; it can't be opened or restored,
# and staging runs no restore helper). Never a real backup.
SB="${HR_STAGING_BACKUP_DIR:-$HOME/.local/state/hr-staging/backups}"
mkdir -p "$SB/daily" "$SB/weekly" "$SB/monthly"
chmod 755 "$SB" "$SB/daily" "$SB/weekly" "$SB/monthly"
DUMMY="hr-payroll-20261201T060000Z.tar.gpg"
if [ ! -s "$SB/daily/$DUMMY" ]; then
  { printf '\x8c\x0d\x04\x09'; head -c 65536 /dev/urandom; } > "$SB/daily/$DUMMY"
  (cd "$SB/daily" && sha256sum "$DUMMY" > "$DUMMY.sha256")
  chmod 644 "$SB/daily/$DUMMY" "$SB/daily/$DUMMY.sha256"
fi
# Stand-in backup passphrase for Settings → Backups → Show passphrase. Made up
# here, never production's (that one stays in ~/.config/hr-backup).
SS="${HR_STAGING_BACKUP_SECRET_DIR:-$HOME/.local/state/hr-staging/backup-secret}"
mkdir -p "$SS" && chmod 755 "$SS"
[ -s "$SS/passphrase" ] || printf 'staging-stand-in-passphrase-not-real' > "$SS/passphrase"
chmod 644 "$SS/passphrase"
"${COMPOSE[@]}" up -d app edge >/dev/null
for _ in $(seq 1 90); do
  curl -ksf https://10.1.1.40:3443/api/health 2>/dev/null | grep -q '"status":"ok"' && break; sleep 2
done
curl -ksf https://10.1.1.40:3443/api/health | grep -q '"db":"up"' || fail "staging app not healthy"
docker exec hr-staging-app node /staging/rekey-bank.mjs || fail "bank re-key"

# --- 6. isolation check: the app must not reach the internet -----------------
if docker exec hr-staging-app node -e "fetch('https://example.com',{signal:AbortSignal.timeout(5000)}).then(()=>process.exit(0)).catch(()=>process.exit(1))"; then
  fail "staging app can reach the internet"
fi
log "isolation check passed: no outbound access"

ADMIN_EMAIL="$(docker exec hr-staging-postgres psql -U "$DBUSER" -d "$DB" -At -c "
  select u.email from core.users u join core.user_roles ur on ur.\"userId\"=u.id join core.roles r on r.id=ur.\"roleId\"
  where r.code='SYSTEM_ADMINISTRATOR' and ur.status='ACTIVE' and u.\"isActive\"
  order by exists (select 1 from core.user_mfa_factors f where f.\"userId\" = u.id and f.status = 'ACTIVE'), u.email limit 1")"
# The browser tests can't pass a second sign-in step. If the only full-access
# account has an authenticator app, switch it off in this anonymised staging
# copy only (production is never touched).
ADMIN_MFA_OFF="$(docker exec hr-staging-postgres psql -U "$DBUSER" -d "$DB" -At -c "
  update core.user_mfa_factors f set status = 'REVOKED' from core.users u
  where u.id = f.\"userId\" and u.email = '$ADMIN_EMAIL' and f.status = 'ACTIVE' returning f.id" | grep -c . || true)"
[ "$ADMIN_MFA_OFF" = "0" ] || log "staging only: switched off the test admin's authenticator app"
# Without an authenticator the test admin is on the 7-day "set one up" grace
# period, whose start comes from production. Once that start is a week old,
# switching two-step verification on (e2e staging-mfa-switch leaves it on)
# withholds the admin's privileged access and later specs see "Page not
# found". Restart the clock here, staging copy only.
ADMIN_GRACE_RESET="$(docker exec hr-staging-postgres psql -U "$DBUSER" -d "$DB" -At -c "
  update core.users set \"mfaGraceStartedAt\" = null
  where email = '$ADMIN_EMAIL' and \"mfaGraceStartedAt\" is not null returning id" | grep -c . || true)"
[ "$ADMIN_GRACE_RESET" = "0" ] || log "staging only: restarted the test admin's two-step set-up grace period"
# The production dump holds its own backup run (and any other in flight) as
# unfinished; staging has no backup helper, so close them or the Backups page
# shows "Backup running…" and refuses a restore request. Staging copy only.
docker exec hr-staging-postgres psql -U "$DBUSER" -d "$DB" -q -c "
  update core.backup_runs set status = 'FAILED', \"finishedAt\" = now(), \"updatedAt\" = now(),
    detail = 'Not finished in this copy (staging).' where status in ('REQUESTED', 'RUNNING')" >/dev/null
{
  echo "url=https://10.1.1.40:3443"
  echo "password=$STAGING_PASSWORD"
  echo "admin_login=$ADMIN_EMAIL"
  echo "refreshed=$(date -u +%FT%TZ)"
  echo "source_bundle=$(basename "$BUNDLE")"
  echo "# every staging account uses this password"
} > "$CREDS"
chmod 600 "$CREDS"
log "staging ready at https://10.1.1.40:3443 (sign-in details in $CREDS)"
