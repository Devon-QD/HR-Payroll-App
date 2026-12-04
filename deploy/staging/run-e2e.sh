#!/usr/bin/env bash
# Run the critical-path browser tests against staging (read-only, plus the
# staging-only leave write paths), and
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
# The employee's reporting-line approver: walk reports-to from their seat
# (assignment override first), skipping Board seats, to the first active
# holder with an active user. The workflow spec checks this person is the
# one the request is with.
approver="$(docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -At -c "
  with recursive me as (
    select e.id, coalesce(a.\"reportsToPositionId\", p.\"reportsToPositionId\") as start
    from core.users u join hr.employees e on e.id = u.\"employeeId\"
    left join hr.employee_assignments a on a.\"employeeId\" = e.id and a.\"isCurrent\"
    left join hr.positions p on p.id = coalesce(a.\"positionId\", e.\"positionId\")
    where u.email = '$employee' limit 1),
  chain(pos, depth) as (
    select start, 0 from me
    union all
    select p.\"reportsToPositionId\", depth + 1 from chain c join hr.positions p on p.id = c.pos
    where depth < 20 and p.\"reportsToPositionId\" is not null)
  select u.email from chain c
  join hr.positions p on p.id = c.pos and p.\"chartGroup\" is distinct from 'GOVERNANCE'
  join hr.employees e on (e.\"positionId\" = p.id or exists (select 1 from hr.employee_assignments a
       where a.\"employeeId\" = e.id and a.\"isCurrent\" and a.\"positionId\" = p.id))
   and e.\"employmentStatus\" = 'ACTIVE' and e.\"workforceCategory\" <> 'BOARD' and not e.\"isArchived\"
  join core.users u on u.\"employeeId\" = e.id and u.\"isActive\"
  where e.id <> (select id from me)
  order by c.depth, (select bool_or(a.\"isActing\") from hr.employee_assignments a where a.\"employeeId\" = e.id and a.\"isCurrent\" and a.\"positionId\" = p.id) desc nulls last
  limit 1")"
# An HR user who holds leave.manage (confirms the HR step), not the approver.
hr="$(docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -At -c "
  select distinct u.email from core.users u
  join core.user_roles ur on ur.\"userId\" = u.id and ur.status = 'ACTIVE'
  join core.role_permissions rp on rp.\"roleId\" = ur.\"roleId\"
  join core.permissions pm on pm.id = rp.\"permissionId\" and pm.code = 'leave.manage'
  where u.\"isActive\" and u.email not in ('$employee', '$approver') order by 1 limit 1")"
# Help desk: an HR desk handler who also handles confidential requests (HR
# Officer), not the employee. The admin login works the HR desk too but has
# no confidential permission — the spec checks it never sees those tickets.
desk_hr="$(docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -At -c "
  select u.email from core.users u
  join core.user_roles ur on ur.\"userId\" = u.id and ur.status = 'ACTIVE'
  join core.role_permissions rp on rp.\"roleId\" = ur.\"roleId\"
  join core.permissions pm on pm.id = rp.\"permissionId\" and pm.code in ('desk.hr.handle', 'desk.confidential')
  left join hr.employees e on e.id = u.\"employeeId\"
  where u.\"isActive\" and u.email not in ('$employee', '$admin') and coalesce(e.\"workforceCategory\"::text, '') <> 'BOARD'
  group by u.id, u.email having count(distinct pm.code) = 2
  -- The browser tests cannot pass a second sign-in step: prefer someone
  -- without an authenticator app (same pick as before when nobody has one).
  order by exists (select 1 from core.user_mfa_factors f where f.\"userId\" = u.id and f.status = 'ACTIVE'), u.email
  limit 1")"
# Cases need an HR officer holding cases.manage (not the employee or admin).
cases_hr="$(docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -At -c "
  select u.email from core.users u
  join core.user_roles ur on ur.\"userId\" = u.id and ur.status = 'ACTIVE'
  join core.role_permissions rp on rp.\"roleId\" = ur.\"roleId\"
  join core.permissions pm on pm.id = rp.\"permissionId\" and pm.code = 'cases.manage'
  left join hr.employees e on e.id = u.\"employeeId\"
  where u.\"isActive\" and u.email not in ('$employee', '$admin') and coalesce(e.\"workforceCategory\"::text, '') <> 'BOARD'
  group by u.id, u.email
  order by exists (select 1 from core.user_mfa_factors f where f.\"userId\" = u.id and f.status = 'ACTIVE'), u.email
  limit 1")"
# Drafts need a second person: an approver other than the admin (who enters
# the draft), not a Board member, preferring someone without an authenticator
# app (the browser tests can't pass a second sign-in step).
approver_for() {
  docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -At -c "
  select u.email from core.users u
  join core.user_roles ur on ur.\"userId\" = u.id and ur.status = 'ACTIVE'
  join core.role_permissions rp on rp.\"roleId\" = ur.\"roleId\"
  join core.permissions pm on pm.id = rp.\"permissionId\" and pm.code = '$1'
  left join hr.employees e on e.id = u.\"employeeId\"
  where u.\"isActive\" and u.email not in ('$employee', '$admin') and coalesce(e.\"workforceCategory\"::text, '') <> 'BOARD'
  group by u.id, u.email
  order by exists (select 1 from core.user_mfa_factors f where f.\"userId\" = u.id and f.status = 'ACTIVE'), u.email
  limit 1"
}
asset_approver="$(approver_for assets.manage)"
employee_id="$(docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -At -c "select \"employeeId\" from core.users where email = '$employee'")"
people_approver="$(approver_for people.manage)"
# Appraisals: the General Manager's login (the default final approver is the
# "General Manager" position), someone outside the appraisal (an employee-only
# login other than the test employee and supervisor), and the employee's
# position (current assignment first) for the job description upload.
gm_email="$(docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -At -c "
  select u.email from hr.positions p
  join hr.employees e on (e.\"positionId\" = p.id or exists (select 1 from hr.employee_assignments a
       where a.\"employeeId\" = e.id and a.\"isCurrent\" and a.\"positionId\" = p.id))
   and not e.\"isArchived\" and e.\"workforceCategory\" <> 'BOARD'
  join core.users u on u.\"employeeId\" = e.id and u.\"isActive\"
  where p.\"isActive\" and lower(trim(p.title)) = 'general manager'
  order by exists (select 1 from core.user_mfa_factors f where f.\"userId\" = u.id and f.status = 'ACTIVE'), u.email
  limit 1")"
appraisal_outsider="$(docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -At -c "
  select u.email from core.users u join core.user_roles ur on ur.\"userId\" = u.id and ur.status = 'ACTIVE'
  join core.roles r on r.id = ur.\"roleId\"
  join hr.employees e on e.id = u.\"employeeId\" and e.\"workforceCategory\" <> 'BOARD' and not e.\"isArchived\"
  where u.\"isActive\" and u.email not in ('$employee', '$approver', '$admin', '$gm_email')
  group by u.id, u.email having bool_and(r.code = 'EMPLOYEE')
  order by exists (select 1 from core.user_mfa_factors f where f.\"userId\" = u.id and f.status = 'ACTIVE'), u.email desc
  limit 1")"
employee_position_id="$(docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -At -c "
  select coalesce((select a.\"positionId\" from hr.employee_assignments a where a.\"employeeId\" = e.id and a.\"isCurrent\"
    and a.\"positionId\" is not null limit 1), e.\"positionId\") from hr.employees e where e.id = '$employee_id'")"
# Display names (as Messages shows them) for the messages spec.
display_name() {
  docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -At -c "
    select coalesce(nullif(trim(e.\"preferredName\"), ''), u.\"firstName\") || ' ' || u.\"lastName\"
    from core.users u left join hr.employees e on e.id = u.\"employeeId\" where u.email = '$1'"
}
# Board members (payroll-only, no login): one active Board login to check the
# sign-in is refused, their ids and display names, and the staff headcount.
board_email="$(docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -At -c "
  select u.email from core.users u join hr.employees e on e.id = u.\"employeeId\"
  where e.\"workforceCategory\" = 'BOARD' and u.\"isActive\" and u.status in ('ACTIVE', 'INVITED')
    and u.\"passwordHash\" is not null order by 1 limit 1")"
board_ids="$(docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -At -c "
  select string_agg(id, ',' order by \"lastName\", \"firstName\") from hr.employees
  where \"workforceCategory\" = 'BOARD' and not \"isArchived\"")"
board_names="$(docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -At -c "
  select string_agg(coalesce(nullif(trim(\"preferredName\"), ''), \"firstName\") || ' ' || \"lastName\", '|'
    order by \"lastName\", \"firstName\") from hr.employees
  where \"workforceCategory\" = 'BOARD' and not \"isArchived\"")"
staff_active="$(docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -At -c "
  select count(*) from hr.employees where not \"isArchived\"
    and \"employmentStatus\" in ('ACTIVE', 'ON_LEAVE') and \"workforceCategory\" <> 'BOARD'")"
employee_name="$(display_name "$employee")"
approver_name="$(display_name "$approver")"
OUT="$HOME/hr-baselines/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$OUT"
chmod 700 "$HOME/hr-baselines"

playwright() {
  docker run --rm --ipc=host --user "$(id -u):$(id -g)" -e HOME=/tmp \
    -v "$REPO":/repo:ro -v "$OUT":/out -w /repo \
    -e PLAYWRIGHT_BASE_URL="$url" -e E2E_ADMIN_EMAIL="$admin" -e E2E_EMPLOYEE_EMAIL="$employee" \
    -e E2E_APPROVER_EMAIL="$approver" -e E2E_HR_EMAIL="$hr" -e E2E_DESK_HR_EMAIL="$desk_hr" -e E2E_CASES_HR_EMAIL="$cases_hr" \
    -e E2E_EMPLOYEE_NAME="$employee_name" -e E2E_APPROVER_NAME="$approver_name" \
    -e E2E_BOARD_EMAIL="$board_email" -e E2E_BOARD_IDS="$board_ids" -e E2E_BOARD_NAMES="$board_names" \
    -e E2E_STAFF_ACTIVE="$staff_active" \
    -e E2E_ASSET_APPROVER_EMAIL="$asset_approver" -e E2E_PEOPLE_APPROVER_EMAIL="$people_approver" -e E2E_EMPLOYEE_ID="$employee_id" \
    -e E2E_GM_EMAIL="$gm_email" -e E2E_APPRAISAL_OUTSIDER_EMAIL="$appraisal_outsider" -e E2E_EMPLOYEE_POSITION_ID="$employee_position_id" \
    -e E2E_LEAVE_YEAR_EMAIL="${ly_email:-}" -e E2E_VACATION_TYPE_ID="${ly_vac_type:-}" -e E2E_LEAVE_YEAR_PHASE="${ly_phase:-}" \
    -e E2E_PASSWORD="$password" -e E2E_BASELINE_DIR=/out -e E2E_BASELINE="${BASELINE_FLAG}" -e E2E_LOAD="${E2E_LOAD:-}" \
    mcr.microsoft.com/playwright:v1.65.1-noble \
    node node_modules/playwright/cli.js test "$@" --output /out/test-results --reporter=list
}
staging_sql() {
  docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -v ON_ERROR_STOP=1 -At -c "$1"
}
BASELINE_FLAG="${1:-}"

# E2E_SPECS="e2e/a.spec.ts e2e/b.spec.ts" runs only those (default: all).
# shellcheck disable=SC2086
playwright ${E2E_SPECS:-e2e/staging-critical.spec.ts e2e/staging-write.spec.ts e2e/staging-workflow.spec.ts e2e/staging-communication.spec.ts e2e/staging-helpdesk.spec.ts e2e/staging-messages.spec.ts e2e/staging-board.spec.ts e2e/staging-record-tabs.spec.ts e2e/staging-changelog.spec.ts e2e/staging-change-requests.spec.ts e2e/staging-drafts.spec.ts e2e/staging-comments.spec.ts e2e/staging-overview.spec.ts e2e/staging-assets-page.spec.ts e2e/staging-team-emergency.spec.ts e2e/staging-organization.spec.ts e2e/staging-me-tabs.spec.ts e2e/staging-login.spec.ts e2e/staging-expenses.spec.ts e2e/staging-sign-off.spec.ts e2e/staging-cases.spec.ts e2e/staging-approvals.spec.ts e2e/staging-deletion.spec.ts e2e/staging-insights.spec.ts e2e/staging-backups.spec.ts e2e/staging-keep-values.spec.ts e2e/staging-appraisals.spec.ts e2e/staging-baseline.spec.ts}

# Direct messages, phase 2 (deleting). The phase-1 spec saved its test
# conversation's id. Make that conversation an hour old (staging test data
# only: this conversation was created by the spec a minute ago), so phase 2
# deletes a message well past the old 15-minute window; then check by id
# that deleting it on both sides erased every row.
conv_file="$OUT/messages-conversation-id.txt"
if [ -s "$conv_file" ]; then
  conv="$(tr -cd 'a-f0-9-' < "$conv_file")"
  [ ${#conv} -eq 36 ] || { echo "bad conversation id in $conv_file"; exit 1; }
  staging_sql "
    update core.direct_messages set \"createdAt\" = \"createdAt\" - interval '1 hour' where \"conversationId\" = '$conv';
    update core.message_participants set \"joinedAt\" = \"joinedAt\" - interval '1 hour',
      \"lastReadAt\" = \"lastReadAt\" - interval '1 hour' where \"conversationId\" = '$conv';
    update core.message_conversations set \"createdAt\" = \"createdAt\" - interval '1 hour',
      \"lastMessageAt\" = \"lastMessageAt\" - interval '1 hour' where id = '$conv';" >/dev/null
  echo "messages: test conversation $conv made 1 hour old"
  playwright e2e/staging-messages-delete.spec.ts
  left="$(staging_sql "
    select (select count(*) from core.message_conversations where id = '$conv')
         + (select count(*) from core.message_conversation_keys where \"conversationId\" = '$conv')
         + (select count(*) from core.message_participants where \"conversationId\" = '$conv')
         + (select count(*) from core.direct_messages where \"conversationId\" = '$conv')")"
  echo "messages: rows left for $conv after both deleted it: $left"
  [ "$left" = "0" ] || { echo "FAILED: conversation rows still in the database"; exit 1; }
fi

# Notifications and archive (no pop-up while the chat is open; archive and
# delete for each kind). After the direct-message phases, so the two test
# users start a fresh conversation of their own. Part of the default run.
if [ -z "${E2E_SPECS:-}" ] || [ "${E2E_NOTIFICATIONS:-}" = "1" ]; then
  playwright e2e/staging-notifications.spec.ts
fi
# Leave year and permanent staff (calendar year, carry-over capped at 5).
# Part of the default run, or E2E_LEAVE_YEAR=1. Staging test data only:
# one employee-only user gets an open-ended permanent contract from
# 1 Apr 2026 (their old contract is marked superseded); the leave-year jobs
# then run as of 1 Jan 2027 against the staging database.
if [ -z "${E2E_SPECS:-}" ] || [ "${E2E_LEAVE_YEAR:-}" = "1" ]; then
  ly_email="$(staging_sql "
    select u.email from core.users u
    join core.user_roles ur on ur.\"userId\" = u.id and ur.status = 'ACTIVE'
    join core.roles r on r.id = ur.\"roleId\"
    join hr.employees e on e.id = u.\"employeeId\" and e.\"workforceCategory\" <> 'BOARD' and not e.\"isArchived\"
    join hr.employment_contracts c on c.\"employeeId\" = e.id and c.\"isCurrent\" and c.status = 'ACTIVE'
    where u.\"isActive\" and u.email not in ('$employee', '$approver', '$hr', '$admin')
    group by u.id, u.email having bool_and(r.code = 'EMPLOYEE')
    order by exists (select 1 from core.user_mfa_factors f where f.\"userId\" = u.id and f.status = 'ACTIVE'), u.email
    limit 1")"
  ly_vac_type="$(staging_sql "select id from hr.leave_types where category = 'VACATION' and \"isActive\" order by \"sortOrder\" limit 1")"
  [ -n "$ly_email" ] && [ -n "$ly_vac_type" ] || { echo "leave-year: no suitable employee or vacation type"; exit 1; }
  # Fingerprint of every existing balance window (must never change).
  ly_marker="$(staging_sql "select to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS.MS')")"
  ly_before="$(staging_sql "select md5(coalesce(string_agg(id || \"cycleStart\"::text || \"cycleEnd\"::text || entitlement::text || coalesce(\"leaveYearBasis\"::text, '-'), ',' order by id), '')) from hr.employee_leave_balances")"

  ly_phase=setup playwright e2e/staging-leave-year.spec.ts

  ly_contract="$(staging_sql "
    create temp table ly_c as
      select c.* from hr.employment_contracts c join core.users u on u.\"employeeId\" = c.\"employeeId\"
      where u.email = '$ly_email' and c.\"isCurrent\";
    update hr.employment_contracts set \"isCurrent\" = false, status = 'SUPERSEDED' where id = (select id from ly_c);
    update ly_c set id = 'e2e-ly-' || substr(md5(random()::text), 1, 16), \"contractType\" = 'PERMANENT',
      \"startDate\" = '2026-04-01', \"endDate\" = null, \"probationEndDate\" = null,
      \"contractNumber\" = coalesce(\"contractNumber\", 'C') || '-PERM', \"vacationLeaveDaysOverride\" = null,
      \"sickLeaveDaysOverride\" = null, \"createdAt\" = now(), \"updatedAt\" = now();
    insert into hr.employment_contracts select * from ly_c;
    select id from ly_c;" | tail -1)"
  echo "leave-year: $ly_email now on open-ended permanent contract $ly_contract"

  ly_phase=check playwright e2e/staging-leave-year.spec.ts

  ly_jobs() {
    docker run --rm --network hr-staging_internal --env-file "$HOME/.config/hr-staging/staging.env" \
      --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$REPO":/repo:ro -w /repo node:22-bookworm \
      node_modules/.bin/tsx scripts/run-leave-year-jobs.ts --as-of 2027-01-01
  }
  ly_jobs > "$OUT/leave-year-jobs-1.json"
  ly_jobs > "$OUT/leave-year-jobs-2.json"   # idempotent: must add nothing
  ly_rows="$(staging_sql "
    select b.\"cycleStart\"::date || '..' || b.\"cycleEnd\"::date || ' ' || b.\"leaveYearBasis\" || ' ent=' || b.entitlement
      || ' cf=' || b.\"carriedForward\" || ' exp=' || b.expired
    from hr.employee_leave_balances b where b.\"contractId\" = '$ly_contract' and b.\"leaveTypeId\" = '$ly_vac_type'
    order by b.\"cycleStart\"")"
  echo "leave-year: vacation cycles:"; echo "$ly_rows"
  expected="2026-04-01..2026-12-31 CALENDAR_YEAR ent=11.25 cf=0.00 exp=6.25
2027-01-01..2027-12-31 CALENDAR_YEAR ent=15.00 cf=5.00 exp=0.00"
  [ "$ly_rows" = "$expected" ] || { echo "FAILED: leave-year cycles differ from expected"; echo "$expected"; exit 1; }
  ly_expiry="$(staging_sql "
    select count(*) || ' ' || coalesce(sum(quantity), 0) from hr.leave_balance_transactions t
    join hr.employee_leave_balances b on b.id = t.\"leaveBalanceId\"
    where b.\"contractId\" = '$ly_contract' and b.\"leaveTypeId\" = '$ly_vac_type' and t.\"transactionType\" = 'EXPIRY'")"
  [ "$ly_expiry" = "1 6.25" ] || { echo "FAILED: expected one EXPIRY of 6.25 in history, got '$ly_expiry'"; exit 1; }
  ly_after="$(staging_sql "select md5(coalesce(string_agg(id || \"cycleStart\"::text || \"cycleEnd\"::text || entitlement::text || coalesce(\"leaveYearBasis\"::text, '-'), ',' order by id), '')) from hr.employee_leave_balances where \"createdAt\" < '$ly_marker'")"
  [ "$ly_before" = "$ly_after" ] || { echo "FAILED: an existing leave balance window or entitlement changed"; exit 1; }
  echo "leave-year: calendar-year balance, 5 days carried (cap), 6.25 expired in history; existing balances unchanged"
fi
echo "results and screenshots: $OUT"
