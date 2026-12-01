#!/usr/bin/env bash
# Run the critical-path browser tests against staging (read-only), and
# optionally capture a screenshot baseline of key screens.
#   deploy/staging/run-e2e.sh            # tests only
#   deploy/staging/run-e2e.sh --baseline # tests + screenshots to ~/hr-baselines/<UTC>/
# Uses the Playwright image already on the server; nothing is installed.
set -euo pipefail
REPO="$(cd "$(dirname "$(readlink -f "$0")")/../.." && pwd)"
CREDS="$HOME/.config/hr-staging/credentials.txt"
url="$(sed -n 's/^url=//p' "$CREDS")"
case "$url" in https://10.1.1.40:3443*) ;; *) echo "refusing: not the staging URL ($url)"; exit 1 ;; esac
password="$(sed -n 's/^password=//p' "$CREDS")"
admin="$(sed -n 's/^admin_login=//p' "$CREDS")"
employee="$(docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -At -c "
  select u.email from core.users u join core.user_roles ur on ur.\"userId\"=u.id and ur.status='ACTIVE'
  join core.roles r on r.id=ur.\"roleId\" where u.\"isActive\" and u.\"employeeId\" is not null
  group by u.email having bool_and(r.code='EMPLOYEE') order by 1 limit 1")"
OUT="$HOME/hr-baselines/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$OUT"
chmod 700 "$HOME/hr-baselines"

docker run --rm --ipc=host --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$REPO":/repo:ro -v "$OUT":/out -w /repo \
  -e PLAYWRIGHT_BASE_URL="$url" -e E2E_ADMIN_EMAIL="$admin" -e E2E_EMPLOYEE_EMAIL="$employee" \
  -e E2E_PASSWORD="$password" -e E2E_BASELINE_DIR=/out -e E2E_BASELINE="${1:-}" \
  mcr.microsoft.com/playwright:v1.65.1-noble \
  node node_modules/playwright/cli.js test e2e/staging-critical.spec.ts e2e/staging-write.spec.ts e2e/staging-baseline.spec.ts \
    --output /out/test-results --reporter=list
echo "results and screenshots: $OUT"
