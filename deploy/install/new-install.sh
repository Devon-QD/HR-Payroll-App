#!/usr/bin/env bash
# Prepares everything a NEW organisation's install needs, on the server that
# will run it:
#   - a stack environment file with fresh, unique secrets (never reused
#     between organisations), and
#   - an HTTPS certificate from a certificate authority made just for this
#     install.
#
# Usage:
#   deploy/install/new-install.sh <instance-name> <server-address> [https-port] [http-port]
#
#   instance-name   short id, lowercase letters/digits/dashes, e.g. acme
#   server-address  IP address or DNS name people will type, e.g. 10.0.0.5
#   https-port      default 443 (use another, e.g. 8443, for a second install on the same server;
#                   avoid 9443 and 9000, which Portainer uses)
#   http-port       default 80  (e.g. 8080)
#
# Output goes to ~/hr-installs/<instance-name>/ (override with INSTALL_ROOT):
#   stack.env        load into Portainer (Environment variables → Load variables from .env file)
#   tls/server.crt   HTTPS certificate   } the stack mounts this folder
#   tls/server.key   its private key     }
#   tls/ca.crt       install on the organisation's PCs and phones as a trusted root
#   ca/ca.key        the authority's private key: keep it safe, never share it
#
# Refuses to overwrite an existing install folder.
set -euo pipefail

usage() { sed -n '2,25p' "$0" | sed 's/^# \{0,1\}//'; exit 1; }

[ $# -ge 2 ] || usage
INSTANCE="$1"
ADDRESS="$2"
HTTPS_PORT="${3:-443}"
HTTP_PORT="${4:-80}"

if ! [[ "$INSTANCE" =~ ^[a-z0-9][a-z0-9-]{1,30}$ ]]; then
  echo "Instance name must be 2-31 lowercase letters, digits or dashes (e.g. acme)." >&2
  exit 1
fi
if [ "$INSTANCE" = "turhc" ] || [ "$INSTANCE" = "turhc-connect" ]; then
  echo "That name is reserved for the existing TURHC install." >&2
  exit 1
fi
for port in "$HTTPS_PORT" "$HTTP_PORT"; do
  [[ "$port" =~ ^[0-9]+$ ]] && [ "$port" -ge 1 ] && [ "$port" -le 65535 ] || { echo "Bad port: $port" >&2; exit 1; }
done
command -v openssl >/dev/null || { echo "openssl is required." >&2; exit 1; }

ROOT="${INSTALL_ROOT:-$HOME/hr-installs}/$INSTANCE"
if [ -e "$ROOT" ]; then
  echo "$ROOT already exists; refusing to overwrite an install's secrets." >&2
  exit 1
fi

umask 077
mkdir -p "$ROOT/tls" "$ROOT/ca"

hex() { openssl rand -hex "$1"; }
b64() { openssl rand -base64 48 | tr -d '\n'; }

# --- HTTPS certificate --------------------------------------------------------
if [[ "$ADDRESS" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  SAN="IP:${ADDRESS},DNS:localhost"
else
  SAN="DNS:${ADDRESS},DNS:localhost"
fi
openssl req -x509 -newkey rsa:3072 -sha256 -days 3650 -nodes \
  -keyout "$ROOT/ca/ca.key" -out "$ROOT/tls/ca.crt" \
  -subj "/CN=${INSTANCE} HR app local CA" \
  -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -keyout "$ROOT/tls/server.key" -out "$ROOT/ca/server.csr" \
  -subj "/CN=${ADDRESS}" 2>/dev/null
printf 'subjectAltName=%s\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n' "$SAN" > "$ROOT/ca/ext.cnf"
# 825 days: the longest validity browsers accept for a server certificate.
openssl x509 -req -in "$ROOT/ca/server.csr" -CA "$ROOT/tls/ca.crt" -CAkey "$ROOT/ca/ca.key" \
  -CAcreateserial -CAserial "$ROOT/ca/ca.srl" -out "$ROOT/tls/server.crt" -days 825 -sha256 -extfile "$ROOT/ca/ext.cnf" 2>/dev/null
# The app image runs as uid 1001; let it read the key and certificate.
chmod 644 "$ROOT/tls/server.crt" "$ROOT/tls/ca.crt"
chmod 644 "$ROOT/tls/server.key"
chmod 755 "$ROOT" "$ROOT/tls"

# --- Stack environment --------------------------------------------------------
if [ "$HTTPS_PORT" = "443" ]; then URL="https://${ADDRESS}"; else URL="https://${ADDRESS}:${HTTPS_PORT}"; fi
cat > "$ROOT/stack.env" <<EOF
# HR & Payroll app: ${INSTANCE} (generated $(date -u +%Y-%m-%dT%H:%MZ)).
# Unique to this install. Keep it private; never reuse it for another organisation.
INSTANCE_NAME=${INSTANCE}
PUBLIC_HOST=${ADDRESS}
APP_BASE_URL=${URL}
HTTPS_PORT=${HTTPS_PORT}
HTTP_PORT=${HTTP_PORT}
TLS_CERT_DIR=${ROOT}/tls
POSTGRES_DB=hr_app
POSTGRES_USER=hr_app
POSTGRES_PASSWORD=$(hex 32)
AUTH_SECRET=$(b64)
INITIAL_ADMIN_PASSWORD=$(hex 12)
BANK_ACCOUNT_ENCRYPTION_KEY=$(b64)
MFA_ENCRYPTION_KEY=$(b64)
MESSAGES_ENCRYPTION_KEY=$(b64)
SMTP_ENCRYPTION_KEY=$(b64)
ENABLE_BACKGROUND_JOBS=true
PAYROLL_RUN_APPROVAL_REQUIRED=true
SMTP_ENABLED=false
EOF
chmod 600 "$ROOT/stack.env"

cat <<EOF
Prepared install "${INSTANCE}" in ${ROOT}

Next (details in deploy/install/README.md):
  1. Portainer → Stacks → Add stack → name it hr-${INSTANCE} → Repository:
     this repository, compose path docker-compose.install.yml.
  2. Environment variables → Load variables from .env file → ${ROOT}/stack.env
  3. Deploy. The first start takes a few minutes (build + virus definitions).
  4. Install ${ROOT}/tls/ca.crt on the organisation's PCs as a trusted root.
  5. Open ${URL} and sign in as "administrator" with the
     INITIAL_ADMIN_PASSWORD value in ${ROOT}/stack.env.
     You'll be asked to set a new password and name the organisation.

Back up ${ROOT} (it holds the encryption keys): without it, bank details
and messages in that install's backups cannot be read.
EOF
