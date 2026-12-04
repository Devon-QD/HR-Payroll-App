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
# Board numbering and deleting a person (v0.51.0): the next staff and Board
# numbers, and a staff member with a posted payslip (not the admin's own
# record) whose delete must be refused.
seq_next() {
  docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -At -c "
    select coalesce(prefix, '') || case when length((\"currentNumber\" + 1)::text) >= \"minimumLength\"
      then (\"currentNumber\" + 1)::text else lpad((\"currentNumber\" + 1)::text, \"minimumLength\", '0') end
      || coalesce(suffix, '') from core.numbering_sequences where \"sequenceCode\" = '$1' limit 1"
}
next_staff_number="$(seq_next EMPLOYEE)"
next_board_number="$(seq_next BOARD_MEMBER)"
paid_employee_id="$(docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -At -c "
  select e.id from hr.employees e
  join payroll.payslips ps on ps.\"employeeId\" = e.id
  join payroll.pay_runs r on r.id = ps.\"payRunId\" and r.status in ('POSTED', 'RECONCILED', 'CLOSED')
  left join core.users u on u.\"employeeId\" = e.id
  where e.\"workforceCategory\" <> 'BOARD' and not e.\"isArchived\" and coalesce(u.email, '') <> '$admin'
  order by e.\"employeeNumber\" limit 1")"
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
    -e E2E_NEXT_STAFF_NUMBER="${next_staff_number:-}" -e E2E_PAID_EMPLOYEE_ID="${paid_employee_id:-}" \
    -e E2E_ASSET_APPROVER_EMAIL="$asset_approver" -e E2E_PEOPLE_APPROVER_EMAIL="$people_approver" -e E2E_EMPLOYEE_ID="$employee_id" \
    -e E2E_LEAVE_YEAR_EMAIL="${ly_email:-}" -e E2E_VACATION_TYPE_ID="${ly_vac_type:-}" -e E2E_LEAVE_YEAR_PHASE="${ly_phase:-}" \
    -e E2E_CY_EMAIL="${cy_email:-}" -e E2E_CONTRACT_YEAR_PHASE="${cy_phase:-}" \
    -e E2E_CY_YEAR_END="${cy_year_end:-}" -e E2E_CY_CONTRACT_END="${cy_contract_end:-}" \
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
playwright ${E2E_SPECS:-e2e/staging-critical.spec.ts e2e/staging-write.spec.ts e2e/staging-workflow.spec.ts e2e/staging-communication.spec.ts e2e/staging-helpdesk.spec.ts e2e/staging-messages.spec.ts e2e/staging-board.spec.ts e2e/staging-record-tabs.spec.ts e2e/staging-changelog.spec.ts e2e/staging-change-requests.spec.ts e2e/staging-drafts.spec.ts e2e/staging-comments.spec.ts e2e/staging-overview.spec.ts e2e/staging-assets-page.spec.ts e2e/staging-team-emergency.spec.ts e2e/staging-organization.spec.ts e2e/staging-me-tabs.spec.ts e2e/staging-login.spec.ts e2e/staging-expenses.spec.ts e2e/staging-sign-off.spec.ts e2e/staging-cases.spec.ts e2e/staging-approvals.spec.ts e2e/staging-deletion.spec.ts e2e/staging-insights.spec.ts e2e/staging-backups.spec.ts e2e/staging-no-email-person.spec.ts e2e/staging-person-delete.spec.ts e2e/staging-keep-values.spec.ts e2e/staging-baseline.spec.ts}

# Board numbering and deleting a person (v0.51.0): the spec saved the ids of
# the staff and Board member it added and then deleted. Check in the database
# that the Board member got the next BRD number, both are soft-deleted (kept,
# with a reason) and their sign-in, if any, is disabled.
ids_file="$OUT/person-delete-ids.txt"
if [ -s "$ids_file" ]; then
  staff_id="$(sed -n 1p "$ids_file" | tr -cd 'a-z0-9')"
  board_id="$(sed -n 2p "$ids_file" | tr -cd 'a-z0-9')"
  got_board="$(staging_sql "select \"employeeNumber\" from hr.employees where id = '$board_id'")"
  echo "person-delete: Board member got $got_board (expected $next_board_number)"
  [ "$got_board" = "$next_board_number" ] || { echo "FAILED: Board number"; exit 1; }
  got_staff="$(staging_sql "select \"employeeNumber\" from hr.employees where id = '$staff_id'")"
  echo "person-delete: staff member got $got_staff (expected $next_staff_number)"
  [ "$got_staff" = "$next_staff_number" ] || { echo "FAILED: staff number"; exit 1; }
  deleted="$(staging_sql "select count(*) from hr.employees where id in ('$staff_id', '$board_id')
    and \"deletedAt\" is not null and \"deleteReason\" is not null and \"isArchived\"")"
  [ "$deleted" = "2" ] || { echo "FAILED: both should be soft-deleted, got $deleted"; exit 1; }
  active_logins="$(staging_sql "select count(*) from core.users where \"employeeId\" in ('$staff_id', '$board_id') and \"isActive\"")"
  [ "$active_logins" = "0" ] || { echo "FAILED: a deleted person can still sign in"; exit 1; }
  audits="$(staging_sql "select count(*) from audit.audit_events where \"entityType\" = 'Employee' and action = 'DELETE' and \"entityId\" in ('$staff_id', '$board_id')")"
  [ "$audits" = "2" ] || { echo "FAILED: expected 2 delete audit entries, got $audits"; exit 1; }
  echo "person-delete: both soft-deleted with a reason and audited; numbers not reused"
fi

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
# Contract years for a 3-year fixed-term contract (owner's rules: vacation
# rolls into the next contract year with no cap, sick and personal do not,
# everything unused is lost at the contract end). Part of the default run, or
# E2E_CONTRACT_YEAR=1. Staging test data only: HR picks "Contract year", the
# conversion dry run is saved, then applied to one employee's contract with
# a staging approval reference; the year-end jobs run at the end of contract
# year 1 and at the end of the contract.
if [ -z "${E2E_SPECS:-}" ] || [ "${E2E_CONTRACT_YEAR:-}" = "1" ]; then
  cy_row="$(staging_sql "
    select u.email || '|' || c.id || '|' || c.\"contractNumber\" || '|' || c.\"startDate\"::date || '|' || c.\"endDate\"::date
    from core.users u
    join core.user_roles ur on ur.\"userId\" = u.id and ur.status = 'ACTIVE'
    join core.roles r on r.id = ur.\"roleId\"
    join hr.employees e on e.id = u.\"employeeId\" and e.\"workforceCategory\" <> 'BOARD' and not e.\"isArchived\"
    join hr.employment_contracts c on c.\"employeeId\" = e.id and c.\"isCurrent\" and c.status = 'ACTIVE'
      and c.\"endDate\" >= c.\"startDate\" + interval '2 years' and c.\"contractNumber\" is not null
      and c.\"startDate\" <= now() and c.\"startDate\" + interval '1 year' > now()
      and exists (select 1 from hr.employee_leave_balances b where b.\"contractId\" = c.id and b.\"leaveYearBasis\" is null and b.\"supersededAt\" is null)
    where u.\"isActive\" and u.email not in ('$employee', '$approver', '$hr', '$admin', '${ly_email:-}')
    group by u.id, u.email, c.id having bool_and(r.code = 'EMPLOYEE')
    order by exists (select 1 from core.user_mfa_factors f where f.\"userId\" = u.id and f.status = 'ACTIVE'), c.\"startDate\", u.email
    limit 1")"
  IFS='|' read -r cy_email cy_contract cy_number cy_start cy_end <<< "$cy_row"
  ly_vac_type="${ly_vac_type:-$(staging_sql "select id from hr.leave_types where category = 'VACATION' and \"isActive\" order by \"sortOrder\" limit 1")}"
  [ -n "${cy_email:-}" ] && [ -n "$ly_vac_type" ] || { echo "contract-year: no suitable 3-year contract or vacation type"; exit 1; }
  cy_year1_end="$(date -u -d "$cy_start + 1 year - 1 day" +%F)"
  cy_after_year1="$(date -u -d "$cy_start + 1 year" +%F)"
  cy_after_end="$(date -u -d "$cy_end + 1 day" +%F)"
  cy_year_end="$(LC_ALL=C date -u -d "$cy_year1_end" '+%-d %b %Y')"
  cy_contract_end="$(LC_ALL=C date -u -d "$cy_end" '+%-d %b %Y')"
  echo "contract-year: $cy_email, contract $cy_number $cy_start..$cy_end (year 1 ends $cy_year1_end)"
  cy_marker="$(staging_sql "select to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS.MS')")"
  cy_fp="select md5(coalesce(string_agg(id || \"cycleStart\"::text || \"cycleEnd\"::text || entitlement::text || taken::text || reserved::text || \"availableBalance\"::text || coalesce(\"leaveYearBasis\"::text, '-'), ',' order by id), '')) from hr.employee_leave_balances"
  cy_before="$(staging_sql "$cy_fp where \"contractId\" <> '$cy_contract'")"
  cy_old="$(staging_sql "select string_agg(id || ':' || entitlement || ':' || taken || ':' || \"availableBalance\", ',' order by id) from hr.employee_leave_balances where \"contractId\" = '$cy_contract'")"
  cy_tx_before="$(staging_sql "select count(*) from hr.leave_balance_transactions where \"contractId\" = '$cy_contract'")"

  cy_phase=setup playwright e2e/staging-contract-year.spec.ts

  cy_script() {
    docker run --rm --network hr-staging_internal --env-file "$HOME/.config/hr-staging/staging.env" \
      --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$REPO":/repo:ro -v "$OUT":/out -w /repo node:22-bookworm \
      node_modules/.bin/tsx "$@"
  }
  cy_script scripts/contract-year-leave-conversion.ts --out /out/contract-year-dry-run.md
  grep -q "$cy_number" "$OUT/contract-year-dry-run.md" || { echo "FAILED: $cy_number missing from the dry run"; exit 1; }
  [ "$(staging_sql "select count(*) from hr.employee_leave_balances where \"supersededAt\" is not null or \"leaveYearBasis\" = 'CONTRACT_YEAR'")" = "0" ] \
    || { echo "FAILED: the dry run changed balances"; exit 1; }
  cy_script scripts/contract-year-leave-conversion.ts --apply --contract "$cy_number" --approved-by "staging e2e $(date -u +%F)" > "$OUT/contract-year-apply-1.json"
  cy_script scripts/contract-year-leave-conversion.ts --apply --contract "$cy_number" --approved-by "staging e2e $(date -u +%F)" > "$OUT/contract-year-apply-2.json"
  grep -q '"converted": 1' "$OUT/contract-year-apply-1.json" || { echo "FAILED: conversion did not run"; cat "$OUT/contract-year-apply-1.json"; exit 1; }
  grep -q '"contracts": 0' "$OUT/contract-year-apply-2.json" || { echo "FAILED: second conversion was not a no-op"; cat "$OUT/contract-year-apply-2.json"; exit 1; }

  # History kept: the whole-contract rows are still there, unchanged, marked superseded.
  cy_old_after="$(staging_sql "select string_agg(id || ':' || entitlement || ':' || taken || ':' || \"availableBalance\", ',' order by id) from hr.employee_leave_balances where \"contractId\" = '$cy_contract' and \"supersededAt\" is not null")"
  [ "$cy_old" = "$cy_old_after" ] || { echo "FAILED: superseded rows differ from the original rows"; echo "$cy_old"; echo "$cy_old_after"; exit 1; }
  [ "$(staging_sql "select count(*) from hr.leave_balance_transactions where \"contractId\" = '$cy_contract' and \"createdAt\" < '$cy_marker'")" = "$cy_tx_before" ] \
    || { echo "FAILED: leave history before the conversion changed"; exit 1; }
  [ "$cy_before" = "$(staging_sql "$cy_fp where \"contractId\" <> '$cy_contract'")" ] \
    || { echo "FAILED: the conversion touched another contract's balances"; exit 1; }
  [ "$(staging_sql "select count(*) from audit.audit_events where action = 'LEAVE_CONTRACT_YEAR_CONVERSION' and \"entityId\" = '$cy_contract'")" = "1" ] \
    || { echo "FAILED: expected one conversion audit event"; exit 1; }

  cy_phase=check playwright e2e/staging-contract-year.spec.ts

  cy_rows() {
    staging_sql "
      select lt.code || ' ' || b.\"cycleStart\"::date || '..' || b.\"cycleEnd\"::date || ' ent=' || b.entitlement
        || ' cf=' || b.\"carriedForward\" || ' taken=' || b.taken || ' exp=' || b.expired || ' avail=' || b.\"availableBalance\"
      from hr.employee_leave_balances b join hr.leave_types lt on lt.id = b.\"leaveTypeId\"
      where b.\"contractId\" = '$cy_contract' and b.\"supersededAt\" is null and b.\"leaveYearBasis\" = 'CONTRACT_YEAR'
      order by lt.code, b.\"cycleStart\""
  }
  cy_y1="$(cy_rows)"; echo "contract-year: after conversion:"; echo "$cy_y1"
  cy_vac_left="$(staging_sql "select b.\"availableBalance\" from hr.employee_leave_balances b where b.\"contractId\" = '$cy_contract' and b.\"leaveTypeId\" = '$ly_vac_type' and b.\"supersededAt\" is null and b.\"cycleStart\" = '$cy_start'")"
  cy_jobs() {
    cy_script scripts/run-leave-year-jobs.ts --as-of "$1"
  }
  cy_jobs "$cy_after_year1" > "$OUT/contract-year-jobs-year1.json"
  cy_y2="$(cy_rows)"; echo "contract-year: after contract year 1 ends:"; echo "$cy_y2"
  # Vacation: everything left in year 1 rolled into year 2 (no cap).
  [ "$(staging_sql "select \"carriedForward\" from hr.employee_leave_balances where \"contractId\" = '$cy_contract' and \"leaveTypeId\" = '$ly_vac_type' and \"supersededAt\" is null and \"cycleStart\" = '$cy_after_year1'")" = "$cy_vac_left" ] \
    || { echo "FAILED: vacation year 1 balance ($cy_vac_left) did not roll into year 2 in full"; exit 1; }
  # Sick and personal: year 1 closed with nothing carried, the rest expired.
  [ "$(staging_sql "
    select count(*) from hr.employee_leave_balances b join hr.leave_types lt on lt.id = b.\"leaveTypeId\"
    where b.\"contractId\" = '$cy_contract' and b.\"supersededAt\" is null and lt.category in ('SICK', 'PERSONAL')
      and b.\"cycleStart\" = '$cy_after_year1' and b.\"carriedForward\" <> 0")" = "0" ] \
    || { echo "FAILED: sick or personal leave carried into contract year 2"; exit 1; }
  cy_jobs "$cy_after_end" > "$OUT/contract-year-jobs-end.json"
  cy_jobs "$cy_after_end" > "$OUT/contract-year-jobs-end-2.json"   # idempotent
  cy_end_rows="$(cy_rows)"; echo "contract-year: after the contract ends:"; echo "$cy_end_rows"
  [ "$(staging_sql "select count(*) from hr.employee_leave_balances where \"contractId\" = '$cy_contract' and \"leaveTypeId\" = '$ly_vac_type' and \"supersededAt\" is null")" = "3" ] \
    || { echo "FAILED: expected three vacation contract years"; exit 1; }
  [ "$(staging_sql "select count(*) from hr.employee_leave_balances where \"contractId\" = '$cy_contract' and \"supersededAt\" is null and \"availableBalance\" <> 0")" = "0" ] \
    || { echo "FAILED: leave left over after the contract ended"; exit 1; }
  [ "$(staging_sql "select count(*) from hr.leave_balance_transactions where \"contractId\" = '$cy_contract' and \"transactionType\" = 'EXPIRY' and description like '%lost at the end of the contract%' and quantity > 0")" -ge 1 ] \
    || { echo "FAILED: no 'lost at the end of the contract' entry in the history"; exit 1; }
  [ "$(staging_sql "select count(*) from hr.leave_balance_transactions t join hr.employee_leave_balances b on b.id = t.\"leaveBalanceId\" where t.\"transactionType\" = 'CARRY_FORWARD' and t.quantity > 0 and b.\"contractId\" <> '$cy_contract' and t.\"referenceId\" in (select id from hr.employee_leave_balances where \"contractId\" = '$cy_contract')")" = "0" ] \
    || { echo "FAILED: leave carried out of the contract"; exit 1; }
  echo "contract-year: converted $cy_number; vacation rolled in full, sick and personal did not; all lost at contract end; history kept"
fi
echo "results and screenshots: $OUT"
