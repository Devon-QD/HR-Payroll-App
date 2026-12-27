#!/usr/bin/env bash
# Get set up (Settings → Organisation): browser tests on the staging copy, then
# on a new install started from an EMPTY database of its own. That database,
# its app container and its uploads are removed afterwards; the staging data
# and production are not touched.
set -euo pipefail
REPO="$(cd "$(dirname "$(readlink -f "$0")")/../.." && pwd)"
CREDS="$HOME/.config/hr-staging/credentials.txt"
ENV_FILE="$HOME/.config/hr-staging/staging.env"
url="$(sed -n 's/^url=//p' "$CREDS")"
case "$url" in https://10.1.1.40:3443*) ;; *) echo "refusing: not the staging URL ($url)"; exit 1 ;; esac
OUT="${1:-$HOME/hr-baselines/$(date -u +%Y%m%dT%H%M%SZ)}"; mkdir -p "$OUT"
APP=hr-staging-new-install; DB=e2e_new_install
password="$(sed -n 's/^password=//p' "$CREDS")"
psql_in() { docker exec hr-staging-postgres psql -U turhc_staging -d "$1" -v ON_ERROR_STOP=1 -At -c "$2"; }
clean() {
  docker rm -f -v "$APP" >/dev/null 2>&1 || true
  psql_in turhc_staging "drop database if exists $DB with (force)" >/dev/null || true
}
playwright() { # phase, url, admin, network arguments…
  local phase="$1" base="$2" admin="$3"; shift 3
  docker run --rm --ipc=host --user "$(id -u):$(id -g)" -e HOME=/tmp "$@" -v "$REPO":/repo:ro -v "$OUT":/out -w /repo \
    -e PLAYWRIGHT_BASE_URL="$base" -e E2E_SETUP_PHASE="$phase" -e E2E_ADMIN_EMAIL="$admin" -e E2E_PASSWORD="$password" -e E2E_BASELINE_DIR=/out \
    mcr.microsoft.com/playwright:v1.65.1-noble \
    node node_modules/playwright/cli.js test e2e/staging-setup-checklist.spec.ts --output "/out/setup-$phase" --reporter=list
}

playwright existing "$url" "$(sed -n 's/^admin_login=//p' "$CREDS")"

clean; trap clean EXIT
psql_in turhc_staging "create database $DB" >/dev/null
# The staging address with only the database name changed; never printed.
DATABASE_URL="$(sed -n 's/^DATABASE_URL=//p' "$ENV_FILE" | sed -E "s#/turhc_staging(\?|\"|\$)#/$DB\1#")"; export DATABASE_URL
case "$DATABASE_URL" in *"/$DB"*) ;; *) echo "refusing: could not point at the empty database"; exit 1 ;; esac
docker run -d --name "$APP" --network hr-staging_internal --memory 1536m --env-file "$ENV_FILE" -e DATABASE_URL \
  -e NODE_ENV=production -e APP_ENVIRONMENT=staging -e PORT=3000 -e HOSTNAME=0.0.0.0 -e APP_BASE_URL=http://localhost:3000 \
  -e DATABASE_SSL_ALLOW_INSECURE=true -e DATABASE_POOL_MAX=4 -e AUTH_COOKIE_SECURE=false -e SMTP_ENABLED=false -e ENABLE_BACKGROUND_JOBS=false \
  "${HR_STAGING_IMAGE:-turhc-connect-app:staging}" >/dev/null
unset DATABASE_URL
for i in $(seq 1 90); do
  docker exec "$APP" node -e "fetch('http://localhost:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" 2>/dev/null && break
  [ "$i" = 90 ] && { echo "FAILED: the new install did not start"; docker logs --tail 20 "$APP"; exit 1; }
  sleep 2
done
playwright new http://localhost:3000 administrator --network "container:$APP"
psql_in "$DB" "
  with o as (select id from core.organizations limit 1),
  d as (insert into hr.departments (id, \"organizationId\", name, \"updatedAt\") select 'e2e-dept', id, 'Office', now() from o returning id),
  p as (insert into hr.positions (id, \"departmentId\", title, \"reportsToPositionId\", \"updatedAt\")
    select 'e2e-pos', d.id, 'Manager', c.id, now() from d, (select p.id from hr.positions p join hr.departments b on b.id = p.\"departmentId\" where b.code = 'BOARD' and p.title = 'Chairman') c returning id),
  h as (insert into hr.organization_holidays (id, \"organizationId\", \"holidayDate\", name, \"isRecurring\", \"updatedAt\") select 'e2e-hol', id, '2026-12-25', 'Christmas Day', true, now() from o),
  e as (insert into hr.employees (id, \"organizationId\", \"employeeNumber\", \"firstName\", \"lastName\", \"employmentType\", \"hireDate\", \"departmentId\", \"positionId\", \"updatedAt\")
    select 'e2e-emp', o.id, 'E2E1', 'Dana', 'Moore', 'PERMANENT', '2026-01-05', d.id, p.id, now() from o, d, p returning id)
  insert into hr.employee_assignments (id, \"employeeId\", \"departmentId\", \"positionId\", \"startDate\", \"isCurrent\", \"updatedAt\")
  select 'e2e-asg', e.id, d.id, p.id, '2026-01-05', true, now() from e, d, p" >/dev/null
playwright filled http://localhost:3000 administrator --network "container:$APP"
playwright first-person http://localhost:3000 administrator --network "container:$APP"
[ "$(psql_in "$DB" "select count(*) from core.users where email = 'cara.lewis@example.test'")" = 1 ] || { echo "FAILED: the first person has no sign-in"; exit 1; }
[ "$(psql_in "$DB" "select count(*) from audit.audit_events where \"entityId\" = 'setup.checklist'")" = 4 ] || { echo "FAILED: every answer should be in the audit trail"; exit 1; }
if docker logs "$APP" 2>&1 | grep -iE "unhandled|⨯"; then echo "FAILED: the new install logged errors"; exit 1; fi
echo "setup: a new install counted, ticked, skipped, put back and hid its list"
echo "results and screenshots: $OUT"
