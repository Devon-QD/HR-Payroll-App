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
# Settings → Backups refuses requests when no server helper answers. Staging has
# none on purpose, so mark one as seen: the specs check that requests wait.
docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -q -c "
  insert into core.backup_runs (id, kind, trigger, status, \"requestedAt\", \"createdAt\", \"updatedAt\")
  values ('backup_helper', 'BACKUP_HELPER', 'SCHEDULED', 'OK', '2000-01-01', now(), now() + interval '1 day')
  on conflict (id) do update set \"updatedAt\" = excluded.\"updatedAt\""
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
# Registry requisitions (R3b): an HR-pool approver who is not the admin (the
# admin raises the requisition and cannot approve their own).
registry_approver="$(docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -At -c "
  select distinct u.email from core.users u
  join core.user_roles ur on ur.\"userId\" = u.id and ur.status = 'ACTIVE'
  join core.role_permissions rp on rp.\"roleId\" = ur.\"roleId\"
  join core.permissions pm on pm.id = rp.\"permissionId\" and pm.code = 'leave.manage'
  where u.\"isActive\" and u.email not in ('$admin', '$employee', '$approver') order by 1 limit 1")"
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
# TD4 certificates: someone who approves payroll, other than the admin who generates the drafts.
payroll_approver="$(approver_for payroll.pay_runs.approve)"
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
# Two-step verification switch: someone with an authenticator app (other
# than the admin) to show sign-in skips the code while it is off.
mfa_user="$(docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -At -c "
  select u.email from core.users u
  left join hr.employees e on e.id = u.\"employeeId\"
  where u.\"isActive\" and u.email <> '$admin' and coalesce(e.\"workforceCategory\"::text, '') <> 'BOARD'
    and exists (select 1 from core.user_mfa_factors f where f.\"userId\" = u.id and f.status = 'ACTIVE')
  order by u.email limit 1")"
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
# The staging copy blanks audit details. Put back the export kind on bank export
# entries (their description names it), so the "May be automatic" label shows.
docker exec hr-staging-postgres psql -q -U turhc_staging -d turhc_staging -v ON_ERROR_STOP=1 -c "
  update audit.audit_events set \"newValues\" = '{\"exportKind\":\"BANK\"}'
  where action = 'EXPORT' and \"entityType\" = 'PayRun' and \"newValues\" is null
    and (description like 'Exported bank payment CSV%' or description like 'Exported payroll disbursement Excel%')"
# Manager cards: every staff login that can sign in with a password alone, and how
# many people who have started are below them, at every level (own line first).
team_expected="$(docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -At -c "
  with recursive seat as (
    select e.id, e.\"hireDate\", coalesce(a.\"positionId\", e.\"positionId\") as pos, a.\"reportsToPositionId\" as own
    from hr.employees e
    left join lateral (select * from hr.employee_assignments x where x.\"employeeId\" = e.id and x.\"isCurrent\"
      and x.\"positionId\" is not null order by x.\"isActing\" desc, x.\"startDate\" desc limit 1) a on true
    where not e.\"isArchived\" and e.\"employmentStatus\" in ('ACTIVE', 'ON_LEAVE') and e.\"workforceCategory\" <> 'BOARD')
  , up as (
    select s.id, coalesce(s.own, p.\"reportsToPositionId\") as pos from seat s join hr.positions p on p.id = s.pos
    union
    select up.id, coalesce(h.own, p.\"reportsToPositionId\")
    from up join hr.positions p on p.id = up.pos left join seat h on h.pos = up.pos)
  select string_agg(u.email || '=' || (select count(*) from seat s
      where s.id <> me.id and exists (select 1 from up where up.id = s.id and up.pos = me.pos)
        and s.\"hireDate\"::date <= (now() at time zone 'America/Port_of_Spain')::date), ',' order by u.email)
  from seat me join core.users u on u.\"employeeId\" = me.id and u.\"isActive\"
  where not exists (select 1 from core.user_mfa_factors f where f.\"userId\" = u.id and f.status = 'ACTIVE')")"
# How new leave is routed in the copied data: GOVERNANCE (Workflow Studio) or
# the earlier engine. Leave specs follow whichever production uses.
leave_mode="$(docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -At -c "
  select coalesce(value->>'leaveMode', '') from core.domain_settings where \"settingCode\" = 'workflow.engine' limit 1")"
OUT="$HOME/hr-baselines/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$OUT"
chmod 700 "$HOME/hr-baselines"

playwright() {
  docker run --rm --ipc=host --user "$(id -u):$(id -g)" -e HOME=/tmp \
    -v "$REPO":/repo:ro -v "$OUT":/out -w /repo \
    -e PLAYWRIGHT_BASE_URL="$url" -e E2E_ADMIN_EMAIL="$admin" -e E2E_EMPLOYEE_EMAIL="$employee" \
    -e E2E_APPROVER_EMAIL="$approver" -e E2E_HR_EMAIL="$hr" -e E2E_REGISTRY_APPROVER_EMAIL="$registry_approver" -e E2E_DESK_HR_EMAIL="$desk_hr" -e E2E_CASES_HR_EMAIL="$cases_hr" \
    -e E2E_LEAVE_MODE="${leave_mode:-}" -e E2E_EMPLOYEE_NAME="$employee_name" -e E2E_APPROVER_NAME="$approver_name" \
    -e E2E_BOARD_EMAIL="$board_email" -e E2E_BOARD_IDS="$board_ids" -e E2E_BOARD_NAMES="$board_names" \
    -e E2E_STAFF_ACTIVE="$staff_active" -e E2E_TEAM_EXPECTED="$team_expected" \
    -e E2E_NEXT_STAFF_NUMBER="${next_staff_number:-}" -e E2E_PAID_EMPLOYEE_ID="${paid_employee_id:-}" \
    -e E2E_ASSET_APPROVER_EMAIL="$asset_approver" -e E2E_PEOPLE_APPROVER_EMAIL="$people_approver" -e E2E_PAYROLL_APPROVER_EMAIL="$payroll_approver" -e E2E_EMPLOYEE_ID="$employee_id" \
    -e E2E_GM_EMAIL="$gm_email" -e E2E_APPRAISAL_OUTSIDER_EMAIL="$appraisal_outsider" -e E2E_EMPLOYEE_POSITION_ID="$employee_position_id" \
    -e E2E_LEAVE_YEAR_EMAIL="${ly_email:-}" -e E2E_VACATION_TYPE_ID="${ly_vac_type:-}" -e E2E_LEAVE_YEAR_PHASE="${ly_phase:-}" \
    -e E2E_CY_EMAIL="${cy_email:-}" -e E2E_CONTRACT_YEAR_PHASE="${cy_phase:-}" \
    -e E2E_CY_YEAR_END="${cy_year_end:-}" -e E2E_CY_CONTRACT_END="${cy_contract_end:-}" \
    -e E2E_CY_YEAR2_DAY="${cy_year2_day:-}" -e E2E_CY_AFTER_END_DAY="${cy_after_end_day:-}" \
    -e E2E_UNDO_FREE_PATH="${undo_free_path:-}" -e E2E_UNDO_HELD_PATH="${undo_held_path:-}" \
    -e E2E_FINAL_PAY_PHASE="${fp_phase:-}" -e E2E_FINAL_PAY_EMPLOYEE="${fp_employee:-}" -e E2E_FINAL_PAY_CASE="e2e-final-pay-case" \
    -e E2E_FINAL_PAY_MONTH="${fp_month:-}" -e E2E_FINAL_PAY_RUN="${fp_run:-}" -e E2E_FINAL_PAY_EMAIL="${fp_email:-}" \
    -e E2E_EXPIRY_READY="${ex_ready:-}" \
    -e E2E_EARLY_EXIT_EMAIL="${early_exit_email:-}" -e E2E_MFA_USER_EMAIL="${mfa_user:-}" -e E2E_PASSWORD="$password" -e E2E_BASELINE_DIR=/out -e E2E_BASELINE="${BASELINE_FLAG}" -e E2E_LOAD="${E2E_LOAD:-}" \
    mcr.microsoft.com/playwright:v1.65.1-noble \
    node node_modules/playwright/cli.js test "$@" --output /out/test-results --reporter=list
}
staging_sql() {
  docker exec hr-staging-postgres psql -U turhc_staging -d turhc_staging -v ON_ERROR_STOP=1 -At -c "$1"
}
BASELINE_FLAG="${1:-}"

# A duty form still to be signed in the production copy opens over every page
# for that person (v0.125.0), and would stop a spec that signs in as them.
staging_sql "
  update hr.duty_sign_offs set status = 'CANCELLED', \"cancelledAt\" = now(), \"cancelReason\" = 'Staging tests'
  where status = 'AWAITING_EMPLOYEE'" >/dev/null

# Who's Out (v0.92.0): the spec needs someone on approved leave today. Give
# one staff member approved vacation up to three days ahead. It starts two days
# ago, or earlier when that is a weekend or a holiday, so that a working day of
# it has been taken (without one, coming back early is left to HR).
# It is never a sign-in another spec uses, nor the first or last
# employee-only login by email (leave-year and contract-year use those). Not tied to a
# balance, so nothing is deducted. Staging only; a refresh removes it.
away_since="$(staging_sql "
  select n from generate_series(2, 14) n
  cross join lateral (select (now() at time zone 'America/Port_of_Spain')::date - n as day) d
  where extract(isodow from d.day) < 6
    and not exists (select 1 from hr.organization_holidays h where h.\"holidayDate\"::date = d.day)
  order by n limit 1")"
[ -n "$away_since" ] || { echo "no working day found for the test leave"; exit 1; }
case "${E2E_SPECS:-staging-whos-out}" in *staging-whos-out*|*staging-duty*|*staging-leave-colours*)
  staging_sql "
    insert into hr.leave_requests (id, \"organizationId\", \"employeeId\", \"contractId\", \"leaveTypeId\",
      \"startDate\", \"endDate\", \"requestedQuantity\", status, \"submittedAt\", \"approvedAt\", \"updatedAt\")
    select 'e2e-whos-out-live', e.\"organizationId\", e.id, c.id, t.id,
      (now() at time zone 'America/Port_of_Spain')::date - $away_since, (now() at time zone 'America/Port_of_Spain')::date + 3,
      4, 'APPROVED', now(), now(), now()
    from hr.employees e
    join lateral (select id from hr.employment_contracts where \"employeeId\" = e.id order by \"startDate\" desc limit 1) c on true
    join hr.leave_types t on t.\"organizationId\" = e.\"organizationId\" and t.category = 'VACATION' and t.\"isActive\"
    where not e.\"isArchived\" and e.\"employmentStatus\" = 'ACTIVE' and e.\"departmentId\" is not null
      and (e.\"workforceCategory\" is null or e.\"workforceCategory\" <> 'BOARD')
      and not exists (
        select 1 from core.users u where u.\"employeeId\" = e.id and
          u.email in ('$admin', '$employee', '$approver', '$hr', '$registry_approver', '$desk_hr', '$cases_hr',
                      '$asset_approver', '$people_approver', '$payroll_approver', '$gm_email',
                      '$appraisal_outsider', '$mfa_user', '$board_email'))
      and not exists (
        select 1 from hr.leave_requests o where o.\"employeeId\" = e.id
          and o.status in ('SUBMITTED', 'PENDING_APPROVAL', 'MANAGER_APPROVED', 'APPROVED', 'RECEIVED')
          and o.\"endDate\" >= (now() at time zone 'America/Port_of_Spain')::date - $away_since
          and o.\"startDate\" <= (now() at time zone 'America/Port_of_Spain')::date + 3)
    order by (select min(u.email) from core.users u where u.\"employeeId\" = e.id) nulls last
    -- Second by email: leave-year takes the first, contract-year the last.
    limit 1 offset 1
    on conflict (id) do nothing" >/dev/null
  ;;
esac

# Home's Needs you card takes turns through similar items: the spec needs three
# probations ending in 3 days. Top them up on people whose contract has none.
case "${E2E_SPECS:-staging-home-focus}" in *staging-home-focus*|*staging-probation-decision*|*staging-home-probation*)
  staging_sql "
    with ready as (
      select count(*)::int as n from hr.employment_contracts c
      join hr.employees e on e.id = c.\"employeeId\" and not e.\"isArchived\" and e.\"workforceCategory\" <> 'BOARD'
      where c.\"isCurrent\" and c.status = 'ACTIVE' and c.\"probationEndDate\" = (now() at time zone 'America/Port_of_Spain')::date + 3)
    update hr.employment_contracts set \"probationEndDate\" = (now() at time zone 'America/Port_of_Spain')::date + 3 where id in (
      select c.id from hr.employment_contracts c
      join hr.employees e on e.id = c.\"employeeId\" and not e.\"isArchived\" and e.\"workforceCategory\" <> 'BOARD'
      where c.\"isCurrent\" and c.status = 'ACTIVE' and c.\"startDate\" <= (now() at time zone 'America/Port_of_Spain')::date
        and (c.\"probationEndDate\" is null or c.\"probationEndDate\" < (now() at time zone 'America/Port_of_Spain')::date)
      order by c.\"startDate\" desc, c.id limit greatest(0, 3 - (select n from ready)))" >/dev/null
  echo "home-focus: three probations end in 3 days" ;;
esac
# The copied data keeps each person's Home choices (Customise Home). Specs
# expect the admin's Home as it comes: every tile and card shown, Up next
# included, and no rotating-alerts choice of their own. Reset that for the
# admin, on staging only, every run.
staging_sql "
  update core.user_home_layouts set \"hiddenCards\" = '{}', \"alertRotation\" = null
  where \"userId\" in (select id from core.users where email = '$admin')" >/dev/null
echo "home: every card shown for the admin"
# Home's decision card: one personal details change and one joining task for
# the admin to act on. Ours only (fixed ids), removed and made again each run,
# for a staff member with a login of their own and no joining case. The change
# asks for the address already on file, so approving it changes nothing.
case "${E2E_SPECS:-staging-home-cards-more}" in *staging-home-cards-more*)
  staging_sql "
    delete from hr.employee_onboarding_tasks where id = 'e2e-home-task';
    delete from hr.employee_onboarding_cases where id = 'e2e-home-task-case';
    delete from hr.employee_change_requests where id = 'e2e-home-change';
    with me as (select id, \"employeeId\" from core.users where email = '$admin'),
    org as (select e.\"organizationId\" as id from hr.employees e join me on e.id = me.\"employeeId\"),
    person as (
      select e.id, e.\"organizationId\", e.address, u.id as \"userId\"
      from hr.employees e join core.users u on u.\"employeeId\" = e.id and u.\"isActive\"
      where e.\"organizationId\" = (select id from org) and e.\"employmentStatus\" = 'ACTIVE'
        and not e.\"isArchived\" and e.\"workforceCategory\" <> 'BOARD'
        and e.id <> (select \"employeeId\" from me) and u.email not in ('$admin', '$employee')
        and not exists (select 1 from hr.employee_onboarding_cases c where c.\"employeeId\" = e.id)
        and not exists (select 1 from hr.employee_change_requests r where r.\"employeeId\" = e.id and r.status = 'PENDING')
      order by e.\"employeeNumber\" desc limit 1
    ),
    change as (
      insert into hr.employee_change_requests (id, \"organizationId\", \"employeeId\", kind, status, changes, \"requestedByUserId\", \"updatedAt\")
      select 'e2e-home-change', \"organizationId\", id, 'PERSONAL', 'PENDING',
        jsonb_build_object('address', jsonb_build_object('from', address, 'to', coalesce(address, ''))), \"userId\", now()
      from person returning id
    ),
    joining as (
      insert into hr.employee_onboarding_cases (id, \"organizationId\", \"employeeId\", \"updatedAt\")
      select 'e2e-home-task-case', \"organizationId\", id, now() from person returning id
    )
    insert into hr.employee_onboarding_tasks (id, \"caseId\", label, \"assigneeUserId\", \"dueAt\", \"updatedAt\")
    select 'e2e-home-task', joining.id, 'Staging test: hand over the welcome pack', me.id, now() + interval '1 day', now()
    from joining, me" >/dev/null
  echo "home-cards-more: one details change and one joining task for the admin" ;;
esac
# Home's decisions one after another: one stock request to decide, asked for by
# the test employee (fixed id, ours only, made again each run). The spec
# declines it, so no stock moves.
case "${E2E_SPECS:-staging-home-clear-day}" in *staging-home-clear-day*|*staging-approval-lists*)
  staging_sql "
    delete from inventory.requests where id = 'e2e-home-stock';
    with item as (
      select id, \"organizationId\" from inventory.items where status = 'ACTIVE' order by name limit 1),
    asked as (
      insert into inventory.requests (id, \"organizationId\", number, \"employeeId\", \"requestedByUserId\", reason, \"updatedAt\")
      select 'e2e-home-stock', item.\"organizationId\", 'E2E-HOME-1', u.\"employeeId\", u.id, 'Staging test: Home', now()
      from item, core.users u where u.email = '$employee' returning id)
    insert into inventory.request_lines (id, \"requestId\", \"lineNo\", \"itemId\", quantity, \"updatedAt\")
    select 'e2e-home-stock-line', asked.id, 1, item.id, 2, now() from asked, item" >/dev/null
  echo "home-clear-day: one stock request for the admin to decide" ;;
esac
# Home additions (v0.153.0): one staff contract ends in 20 days so Needs you
# offers it (staging has only Board contracts ending soon, and Home leaves
# Board out); saved leave plans start empty. The spec opens the contract card
# without pressing anything.
case "${E2E_SPECS:-staging-home-four}" in *staging-home-four*)
  # The probation end comes forward with the end date: the contract form
  # refuses a probation end after the contract end, so a later save would fail.
  staging_sql "
    delete from hr.leave_plan_drafts where \"createdByUserId\" in (select id from core.users where email in ('$admin', '$employee'));
    update hr.employment_contracts set \"endDate\" = (now() at time zone 'America/Port_of_Spain')::date + 20,
      \"probationEndDate\" = least(\"probationEndDate\", (now() at time zone 'America/Port_of_Spain')::date + 20)
    where id = (
      select c.id from hr.employment_contracts c
      join hr.employees e on e.id = c.\"employeeId\" and not e.\"isArchived\" and e.\"workforceCategory\" <> 'BOARD'
        and e.\"employmentStatus\" = 'ACTIVE'
      where c.\"isCurrent\" and c.status = 'ACTIVE' and c.\"endDate\" is not null and c.\"terminationDate\" is null
        and c.\"endDate\" > now() + interval '20 days'
        and not exists (select 1 from hr.employee_offboarding_cases o where o.\"employeeId\" = e.id and o.status in ('OPEN', 'CLEARED'))
        and not exists (select 1 from hr.employment_contracts r where r.\"sourceContractId\" = c.id
                          and r.status in ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'AWAITING_SIGNATURE'))
        and not exists (
          select 1 from core.users u where u.\"employeeId\" = e.id and
            u.email in ('$admin', '$employee', '$approver', '$hr', '$registry_approver', '$desk_hr', '$cases_hr',
                        '$asset_approver', '$people_approver', '$payroll_approver', '$gm_email',
                        '$appraisal_outsider', '$mfa_user', '$board_email'))
      order by c.\"gratuityEligible\", e.\"employeeNumber\" limit 1)" >/dev/null
  echo "home-four: one staff contract ends in 20 days; saved leave plans cleared" ;;
esac
# Gratuity for early leavers: plan one last day in 10 days on a contract with
# gratuity that has longer to run, for someone no other spec signs in as. The
# pay run specs then also cover leaving that person out of later months.
case "${E2E_SPECS:-staging-gratuity-early-exit}" in *staging-gratuity-early-exit*)
  early_exit_contract="$(staging_sql "
    select c.id from hr.employment_contracts c
    join hr.employees e on e.id = c.\"employeeId\" and not e.\"isArchived\" and e.\"workforceCategory\" <> 'BOARD'
    where c.\"isCurrent\" and c.status = 'ACTIVE' and c.\"gratuityEligible\" and c.\"terminationDate\" is null
      and c.\"startDate\" < now() and c.\"endDate\" > now() + interval '460 days'
      and not exists (select 1 from payroll.employee_gratuity_settlements g where g.\"contractId\" = c.id)
      and not exists (
        select 1 from core.users u where u.\"employeeId\" = e.id and
          u.email in ('$admin', '$employee', '$approver', '$hr', '$registry_approver', '$desk_hr', '$cases_hr',
                      '$asset_approver', '$people_approver', '$payroll_approver', '$gm_email',
                      '$appraisal_outsider', '$mfa_user', '$board_email'))
    order by exists (select 1 from core.users u where u.\"employeeId\" = e.id and u.\"isActive\") desc, c.id limit 1")"
  [ -n "$early_exit_contract" ] || { echo "gratuity-early-exit: no suitable contract"; exit 1; }
  staging_sql "update hr.employment_contracts set \"terminationDate\" = (now() at time zone 'America/Port_of_Spain')::date + 10
    where id = '$early_exit_contract'" >/dev/null
  early_exit_email="$(staging_sql "
    select u.email from core.users u join hr.employment_contracts c on c.\"employeeId\" = u.\"employeeId\"
    where c.id = '$early_exit_contract' and u.\"isActive\" and not exists (
      select 1 from core.user_roles ur join core.roles r on r.id = ur.\"roleId\"
      where ur.\"userId\" = u.id and ur.status = 'ACTIVE' and r.code <> 'EMPLOYEE') limit 1")"
  echo "gratuity-early-exit: one contract ends early in 10 days (employee view: $([ -n "$early_exit_email" ] && echo yes || echo no))" ;;
esac
# Undoing a gratuity approval: two contracts with gratuity and nothing saved yet.
# One is free to work out, with an empty draft off-cycle run to add it to. The
# other is on an approved off-cycle run, which must hold it. The runs are ours
# (fixed ids, made again each run) in the oldest month, so they are never the latest.
case "${E2E_SPECS:-staging-gratuity-undo}" in *staging-gratuity-undo*)
  staging_sql "
    delete from payroll.employee_gratuity_settlements where \"payRunId\" in ('e2e-undo-draft', 'e2e-undo-approved')
      or id = 'e2e-undo-held' or \"contractId\" in (select notes from payroll.pay_runs where id = 'e2e-undo-draft');
    delete from payroll.pay_runs where id in ('e2e-undo-draft', 'e2e-undo-approved')" >/dev/null
  undo_contracts="$(staging_sql "
    select c.id from hr.employment_contracts c
    join hr.employees e on e.id = c.\"employeeId\" and not e.\"isArchived\" and e.\"workforceCategory\" <> 'BOARD'
    where c.\"isCurrent\" and c.status = 'ACTIVE' and c.\"gratuityEligible\" and c.\"terminationDate\" is null
      and c.\"baseSalary\" is not null and c.\"endDate\" > now() + interval '460 days'
      and not exists (select 1 from payroll.employee_gratuity_settlements g where g.\"contractId\" = c.id)
    order by c.id desc limit 2")"
  undo_free="$(sed -n 1p <<<"$undo_contracts")"; undo_held="$(sed -n 2p <<<"$undo_contracts")"
  [ -n "$undo_held" ] || { echo "gratuity-undo: two suitable contracts are needed"; exit 1; }
  staging_sql "
    insert into payroll.pay_runs (id, \"organizationId\", \"payrollPeriodId\", \"runNumber\", status, \"runKind\", notes, \"createdAt\", \"updatedAt\")
    select run.id, p.\"organizationId\", p.id, run.number, run.status::payroll.\"PayRunStatus\", 'OFF_CYCLE', run.contract, '2000-01-01', now()
    from (select * from payroll.payroll_periods order by \"periodStart\" limit 1) p,
      (values ('e2e-undo-draft', 'E2E-UNDO-DRAFT', 'DRAFT', '$undo_free'),
              ('e2e-undo-approved', 'E2E-UNDO-APPROVED', 'APPROVED', '$undo_held')) as run(id, number, status, contract);
    insert into payroll.employee_gratuity_settlements (id, \"organizationId\", \"employeeId\", \"contractId\", status, \"ratePercent\",
      \"monthlyEligibleEarnings\", \"eligibleGrossEarnings\", \"grossAmount\", \"taxAmount\", \"netAmount\",
      \"approvedAt\", \"approvedByUserId\", \"scheduledAt\", \"payRunId\", \"updatedAt\")
    select 'e2e-undo-held', e.\"organizationId\", e.id, c.id, 'SCHEDULED', 20, 1000, 12000, 2400, 0, 2400,
      now(), (select id from core.users where email = '$admin'), now(), 'e2e-undo-approved', now()
    from hr.employment_contracts c join hr.employees e on e.id = c.\"employeeId\" where c.id = '$undo_held'" >/dev/null
  undo_path() { staging_sql "select '/people/employees/' || \"employeeId\" || '/contracts/' || id from hr.employment_contracts where id = '$1'"; }
  undo_free_path="$(undo_path "$undo_free")"; undo_held_path="$(undo_path "$undo_held")"
  echo "gratuity-undo: one contract to work out, one held on an approved run" ;;
esac
# Classify records: production has every asset classified, which leaves the spec
# nothing to confirm. Take the category off three computers. Staging only; a
# refresh brings them back.
case "${E2E_SPECS:-}" in *staging-classify*)
  staging_sql "
    update assets.assets set \"categoryDefinitionId\" = null where id in (
      select id from assets.assets where \"assetType\" in ('LAPTOP', 'DESKTOP') and \"categoryDefinitionId\" is not null
      order by \"assetNumber\" limit 3)" >/dev/null
  echo "classify: three computers without a category" ;;
esac

# E2E_SPECS="e2e/a.spec.ts e2e/b.spec.ts" runs only those (default: all).
# shellcheck disable=SC2086
playwright ${E2E_SPECS:-e2e/staging-critical.spec.ts e2e/staging-clear-words.spec.ts e2e/staging-employee-today.spec.ts e2e/staging-lighter-work.spec.ts e2e/staging-thanks.spec.ts e2e/staging-easier-settings.spec.ts e2e/staging-simple-roles.spec.ts e2e/staging-accessibility.spec.ts e2e/staging-calm-pay-run.spec.ts e2e/staging-write.spec.ts e2e/staging-workflow.spec.ts e2e/staging-duty.spec.ts e2e/staging-long-forms.spec.ts e2e/staging-payroll-register.spec.ts e2e/staging-payroll-screens.spec.ts e2e/staging-report-downloads.spec.ts e2e/staging-lifecycle.spec.ts e2e/staging-communication.spec.ts e2e/staging-helpdesk.spec.ts e2e/staging-messages.spec.ts e2e/staging-board.spec.ts e2e/staging-people-directory.spec.ts e2e/staging-record-tabs.spec.ts e2e/staging-changelog.spec.ts e2e/staging-updates.spec.ts e2e/staging-change-requests.spec.ts e2e/staging-bank-second-person.spec.ts e2e/staging-drafts.spec.ts e2e/staging-comments.spec.ts e2e/staging-overview.spec.ts e2e/staging-assets-page.spec.ts e2e/staging-employment-config.spec.ts e2e/staging-team-emergency.spec.ts e2e/staging-organization.spec.ts e2e/staging-me-tabs.spec.ts e2e/staging-login.spec.ts e2e/staging-expenses.spec.ts e2e/staging-sign-off.spec.ts e2e/staging-cases.spec.ts e2e/staging-approvals.spec.ts e2e/staging-settings-menu.spec.ts e2e/staging-deletion.spec.ts e2e/staging-statutory-filings.spec.ts e2e/staging-td4-partial-year.spec.ts e2e/staging-td4-certificates.spec.ts e2e/staging-accounting-export.spec.ts e2e/staging-motion.spec.ts e2e/staging-insights.spec.ts e2e/staging-leave-register.spec.ts e2e/staging-leave-no-double.spec.ts e2e/staging-sick-leave-ahead.spec.ts e2e/staging-backups.spec.ts e2e/staging-no-email-person.spec.ts e2e/staging-logo.spec.ts e2e/staging-person-delete.spec.ts e2e/staging-keep-values.spec.ts e2e/staging-appraisals.spec.ts e2e/staging-remove-records.spec.ts e2e/staging-contract-layout.spec.ts e2e/staging-registry.spec.ts e2e/staging-payroll-suspension.spec.ts e2e/staging-payroll-calculator.spec.ts e2e/staging-whos-out.spec.ts e2e/staging-home-focus.spec.ts e2e/staging-team-cards.spec.ts e2e/staging-probation-decision.spec.ts e2e/staging-gratuity-early-exit.spec.ts e2e/staging-gratuity-undo.spec.ts e2e/staging-pay-run-left-out.spec.ts e2e/staging-finance-safety.spec.ts e2e/staging-customize-home.spec.ts e2e/staging-home-cards-more.spec.ts e2e/staging-home-four.spec.ts e2e/staging-approval-lists.spec.ts e2e/staging-leave-phones.spec.ts e2e/staging-home-clear-day.spec.ts e2e/staging-home-graphs.spec.ts e2e/staging-leave-colours.spec.ts e2e/staging-download-links.spec.ts e2e/staging-bank-file-cancelled.spec.ts e2e/staging-payslips-without-email.spec.ts e2e/staging-org-themes.spec.ts e2e/staging-whos-out-visibility.spec.ts e2e/staging-who-did-what.spec.ts e2e/staging-payslip-line-details.spec.ts e2e/staging-inventory.spec.ts e2e/staging-move-register-stock.spec.ts e2e/staging-keep-every-move.spec.ts e2e/staging-quick-count.spec.ts e2e/staging-where-things-are.spec.ts e2e/staging-counter.spec.ts e2e/staging-who-uses-most.spec.ts e2e/staging-machine-supplies.spec.ts e2e/staging-no-longer-used.spec.ts e2e/staging-suggested-orders.spec.ts e2e/staging-on-order.spec.ts e2e/staging-full-record.spec.ts e2e/staging-several-at-once.spec.ts e2e/staging-cover-and-kits.spec.ts e2e/staging-who-manages-what.spec.ts e2e/staging-registers-page.spec.ts e2e/staging-one-add.spec.ts e2e/staging-one-count.spec.ts e2e/staging-one-register.spec.ts e2e/staging-employee-file-cv.spec.ts e2e/staging-lists-overviews.spec.ts e2e/staging-baseline.spec.ts}

# Final pay for a leaver: one person whose contract ends early in the first month
# with no pay run, with an open exit and a staff loan of 3,200.00. Decided and
# approved in the browser, put on a real run, posted, then the run is deleted
# again. Everybody else is left out of that run, so only this person changes.
case "${E2E_SPECS:-staging-final-pay}" in *staging-final-pay*)
  # What an unfinished earlier run left behind (our own fixed ids only).
  staging_sql "
    update hr.employment_contracts set \"terminationDate\" = null where \"isCurrent\" and \"employeeId\" in (select \"employeeId\" from hr.employee_offboarding_cases where id = 'e2e-final-pay-case');
    delete from payroll.employee_gratuity_settlements where \"employeeId\" in (select \"employeeId\" from hr.employee_offboarding_cases where id = 'e2e-final-pay-case');
    delete from payroll.final_pays where \"offboardingCaseId\" = 'e2e-final-pay-case';
    delete from hr.employee_offboarding_tasks where id = 'e2e-final-pay-task';
    delete from hr.employee_offboarding_cases where id = 'e2e-final-pay-case';
    delete from payroll.employee_payroll_recurring_items where id = 'e2e-final-pay-item';
    delete from payroll.payroll_component_definitions where id = 'e2e-final-pay-loan'" >/dev/null
  fp_month="$(staging_sql "
    select to_char(m, 'YYYY-MM') from generate_series(date_trunc('month', now()) + interval '1 month', now() + interval '14 months', interval '1 month') m
    where not exists (select 1 from payroll.payroll_periods p join payroll.pay_runs r on r.\"payrollPeriodId\" = p.id where p.\"periodKey\" = to_char(m, 'YYYY-MM'))
    order by m limit 1")"
  fp_contract="$(staging_sql "
    select c.id from hr.employment_contracts c
    join hr.employees e on e.id = c.\"employeeId\" and not e.\"isArchived\" and e.\"employmentStatus\" = 'ACTIVE' and e.\"workforceCategory\" <> 'BOARD'
    where c.\"isCurrent\" and c.status = 'ACTIVE' and c.\"gratuityEligible\" and c.\"terminationDate\" is null and c.\"baseSalary\" is not null
      and c.\"startDate\" < now() and c.\"endDate\" > ('$fp_month-15'::date + interval '60 days')
      and not exists (select 1 from payroll.employee_gratuity_settlements g where g.\"contractId\" = c.id)
      and not exists (select 1 from hr.employee_offboarding_cases o where o.\"employeeId\" = e.id)
      and exists (select 1 from payroll.payslips s where s.\"employeeId\" = e.id and s.status = 'POSTED')
      and not exists (
        select 1 from core.users u where u.\"employeeId\" = e.id and
          u.email in ('$admin', '$employee', '$approver', '$hr', '$registry_approver', '$desk_hr', '$cases_hr',
                      '$asset_approver', '$people_approver', '$payroll_approver', '$gm_email',
                      '$appraisal_outsider', '$mfa_user', '$board_email', '${early_exit_email:-}'))
    order by exists (select 1 from core.users u where u.\"employeeId\" = e.id and u.\"isActive\") desc, c.id limit 1")"
  [ -n "$fp_contract" ] && [ -n "$payroll_approver" ] || { echo "final-pay: no suitable person or approver"; exit 1; }
  fp_employee="$(staging_sql "select \"employeeId\" from hr.employment_contracts where id = '$fp_contract'")"
  fp_email="$(staging_sql "
    select u.email from core.users u where u.\"employeeId\" = '$fp_employee' and u.\"isActive\"
      and not exists (select 1 from core.user_mfa_factors f where f.\"userId\" = u.id and f.status = 'ACTIVE') limit 1")"
  staging_sql "
    update hr.employment_contracts set \"terminationDate\" = '$fp_month-15' where id = '$fp_contract';
    insert into hr.employee_offboarding_cases (id, \"organizationId\", \"employeeId\", \"caseNumber\", status, \"reasonCode\", \"lastWorkingDate\", \"updatedAt\")
    select 'e2e-final-pay-case', \"organizationId\", id, 'E2E-FINAL-PAY', 'OPEN', 'RESIGNATION', '$fp_month-15', now() from hr.employees where id = '$fp_employee';
    insert into hr.employee_offboarding_tasks (id, \"caseId\", code, label, \"updatedAt\")
    values ('e2e-final-pay-task', 'e2e-final-pay-case', 'FINAL_PAY_CHECK', 'Final pay', now());
    insert into payroll.payroll_component_definitions (id, \"organizationId\", code, name, kind, category, \"updatedAt\")
    select 'e2e-final-pay-loan', \"organizationId\", 'E2E_STAFF_LOAN', 'Staff loan', 'DEDUCTION', 'LOAN', now() from hr.employees where id = '$fp_employee';
    insert into payroll.employee_payroll_recurring_items (id, \"organizationId\", \"employeeId\", \"definitionId\", amount, \"remainingBalance\", \"startDate\", \"updatedAt\")
    select 'e2e-final-pay-item', \"organizationId\", id, 'e2e-final-pay-loan', 400, 3200, '$fp_month-01', now() from hr.employees where id = '$fp_employee'" >/dev/null
  fp_is() { [ "$(staging_sql "$1")" = "$2" ] || { echo "FAILED: final-pay: $3 (got $(staging_sql "$1"))"; exit 1; }; }
  fp_phase=decide playwright e2e/staging-final-pay.spec.ts
  fp_run="$(staging_sql "select \"payRunId\" from payroll.final_pays where \"offboardingCaseId\" = 'e2e-final-pay-case'")"
  [ -n "$fp_run" ] || { echo "FAILED: final-pay: not put on the pay run"; exit 1; }
  fp_is "select status from payroll.employee_gratuity_settlements where \"contractId\" = '$fp_contract'" SCHEDULED "gratuity should be on the run"
  fp_is "select count(*) from payroll.payroll_line_items where \"payRunId\" = '$fp_run' and \"employeeId\" = '$fp_employee' and code = 'GRATUITY'" 1 "one gratuity line"
  # Only this person is paid by the test run.
  staging_sql "update payroll.payslips set status = 'EXCLUDED' where \"payRunId\" = '$fp_run' and \"employeeId\" <> '$fp_employee'" >/dev/null
  fp_phase=pay playwright e2e/staging-final-pay.spec.ts
  fp_is "select status from payroll.final_pays where \"offboardingCaseId\" = 'e2e-final-pay-case'" PAID "should be paid"
  fp_is "select status from hr.employee_offboarding_tasks where id = 'e2e-final-pay-task'" COMPLETED "the leaving task should close itself"
  fp_is "select \"remainingBalance\" from payroll.employee_payroll_recurring_items where id = 'e2e-final-pay-item'" 0.00 "the loan should be fully paid"
  fp_is "select status from payroll.employee_gratuity_settlements where \"contractId\" = '$fp_contract'" PAID "gratuity should be paid"
  fp_is "select (f.figures->>'netPay')::numeric = s.\"netPay\" from payroll.final_pays f join payroll.payslips s on s.id = f.\"payslipId\" where f.\"offboardingCaseId\" = 'e2e-final-pay-case'" t "the amount paid is the amount approved"
  staging_sql "update payroll.payslips set \"releasedAt\" = now() where \"payRunId\" = '$fp_run' and \"employeeId\" = '$fp_employee'" >/dev/null
  fp_phase=undo playwright e2e/staging-final-pay.spec.ts
  fp_is "select status from payroll.final_pays where \"offboardingCaseId\" = 'e2e-final-pay-case'" DRAFT "should be back with payroll"
  fp_is "select status from hr.employee_offboarding_tasks where id = 'e2e-final-pay-task'" PENDING "the leaving task should open again"
  fp_is "select status from hr.employee_offboarding_cases where id = 'e2e-final-pay-case'" OPEN "the leaving process should open again"
  fp_is "select \"remainingBalance\" from payroll.employee_payroll_recurring_items where id = 'e2e-final-pay-item'" 3200.00 "the loan balance should be put back"
  fp_is "select count(*) from payroll.employee_gratuity_settlements where \"contractId\" = '$fp_contract' and status in ('CALCULATED', 'ESTIMATED') and \"approvedAt\" is null" 1 "gratuity should be waiting again"
  fp_phase=""
  echo "final-pay: decided, approved, paid to the cent, stated and put back" ;;
esac

# Documents running out: four for the test employee (one HR only, already past).
# The daily reminders run before the browser part and twice after it: each
# reminder goes once, and a renewed or not-needed document asks for nothing.
case "${E2E_SPECS:-staging-expiry-reminders}" in *staging-expiry-reminders*)
  ex_clean() {
    staging_sql "
      delete from core.domain_settings where \"settingCode\" = 'hr.documentExpiryReminders';
      delete from notifications.notifications where \"relatedId\" like 'e2e-expiry-%' or \"relatedType\" = 'ExpiringDocuments';
      delete from hr.employee_credentials where \"employeeId\" = '$employee_id' and (id like 'e2e-expiry-%' or id in (select \"renewedById\" from hr.employee_credentials where id like 'e2e-expiry-%'));
      delete from hr.employee_training_records where \"employeeId\" = '$employee_id' and (id like 'e2e-expiry-%' or id in (select \"renewedById\" from hr.employee_training_records where id like 'e2e-expiry-%'))" >/dev/null
  }
  ex_jobs() {
    docker run --rm --network hr-staging_internal --env-file "$HOME/.config/hr-staging/staging.env" \
      --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$REPO":/repo:ro -w /repo node:22-bookworm \
      node_modules/.bin/tsx scripts/run-document-reminders.ts
  }
  ex_sent() { staging_sql "select count(*) from notifications.notifications where \"relatedType\" in ('ExpiringDocument', 'ExpiringDocuments', 'ExpiringDocumentManager')"; }
  ex_is() { [ "$(staging_sql "$1")" = "$2" ] || { echo "FAILED: expiry: $3 (got $(staging_sql "$1"))"; exit 1; }; }
  ex_clean
  staging_sql "
    insert into hr.employee_credentials (id, \"organizationId\", \"employeeId\", name, \"referenceNumber\", \"expiryDate\", \"employeeVisible\", \"updatedAt\")
    select v.id, e.\"organizationId\", e.id, v.name, 'E2E-OLD', (now() at time zone 'America/Port_of_Spain')::date + v.days, v.visible, now()
    from hr.employees e, (values ('e2e-expiry-permit', 'Driver''s permit', 5, true), ('e2e-expiry-work', 'Work permit', -7, false), ('e2e-expiry-food', 'Food badge', 59, true)) v(id, name, days, visible)
    where e.id = '$employee_id';
    insert into hr.employee_training_records (id, \"organizationId\", \"employeeId\", \"courseName\", \"completedAt\", \"expiryDate\", \"employeeVisible\", \"updatedAt\")
    select 'e2e-expiry-aid', \"organizationId\", id, 'First aid', '2025-01-10', (now() at time zone 'America/Port_of_Spain')::date + 20, true, now() from hr.employees where id = '$employee_id'" >/dev/null
  ex_jobs | tee "$OUT/expiry-jobs-1.json"
  ex_is "select string_agg(\"relatedId\", ',' order by \"relatedId\") from notifications.notifications where \"relatedId\" like 'e2e-expiry-%'" "e2e-expiry-aid,e2e-expiry-food,e2e-expiry-permit" "the person should have three reminders, none for the HR-only one"
  ex_is "select count(*) from notifications.notifications where \"relatedType\" = 'ExpiringDocuments'" 1 "HR should have one message"
  ex_first="$(ex_sent)"
  ex_jobs > "$OUT/expiry-jobs-2.json"
  [ "$(ex_sent)" = "$ex_first" ] || { echo "FAILED: expiry: a second run sent again"; exit 1; }
  ex_ready=1 playwright e2e/staging-expiry-reminders.spec.ts
  ex_is "select n.\"referenceNumber\" from hr.employee_credentials o join hr.employee_credentials n on n.id = o.\"renewedById\" where o.id = 'e2e-expiry-permit' and n.\"employeeVisible\" and n.\"storageKey\" is not null" "E2E-NEW-1" "the new permit should be filed with its copy"
  ex_is "select \"referenceNumber\" from hr.employee_credentials where id = 'e2e-expiry-permit'" "E2E-OLD" "the old permit should be unchanged"
  ex_is "select \"renewedById\" is null from hr.employee_training_records where id = 'e2e-expiry-aid'" t "the undone renewal should leave the old one current"
  ex_is "select \"remindersOffAt\" is not null from hr.employee_credentials where id = 'e2e-expiry-work'" t "the work permit should be marked not needed"
  # With nothing sent before, only the two that still count are reminded about.
  staging_sql "delete from notifications.notifications where \"relatedId\" like 'e2e-expiry-%'" >/dev/null
  ex_jobs > "$OUT/expiry-jobs-3.json"
  ex_is "select string_agg(\"relatedId\", ',' order by \"relatedId\") from notifications.notifications where \"relatedId\" like 'e2e-expiry-%'" "e2e-expiry-aid,e2e-expiry-food" "renewed and not-needed ones should be quiet"
  ex_clean
  echo "expiry: reminded once each, renewed by HR and by the person, undone and stopped" ;;
esac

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
  # Other specs may add staff first, so the rule is checked, not a fixed number:
  # one more than the highest staff number given out before this person.
  prev_staff="$(staging_sql "select coalesce(max(\"employeeNumber\"::bigint), 0) from hr.employees
    where \"employeeNumber\" ~ '^[0-9]+$' and id <> '$staff_id'
      and \"createdAt\" < (select \"createdAt\" from hr.employees where id = '$staff_id')")"
  echo "person-delete: staff member got $got_staff (previous highest staff number $prev_staff; run started at $next_staff_number)"
  [ "$got_staff" = "$((prev_staff + 1))" ] || { echo "FAILED: staff number"; exit 1; }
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

# Two-step verification for the whole site. Switching it off needs a fresh code
# (v0.243.0), which the spec's administrator can't give, so the staging switch
# is put off here before and after, whatever the spec's outcome.
if [ -z "${E2E_SPECS:-}" ] || [ "${E2E_MFA_SWITCH:-}" = "1" ]; then
  mfa_off() {
    staging_sql "update core.domain_settings set value = '{\"enabled\": false}'::jsonb where \"settingCode\" = '$mfa_code'" >/dev/null
  }
  mfa_code="$(sed -n 's/.*MFA_SWITCH_SETTING_CODE = "\([^"]*\)".*/\1/p' "$REPO/src/modules/auth/lib/mfa-switch.ts")"
  [ -n "$mfa_code" ] || { echo "mfa-switch: setting code not found"; exit 1; }
  mfa_off
  mfa_result=0
  playwright e2e/staging-mfa-switch.spec.ts || mfa_result=$?
  mfa_off
  [ "$mfa_result" = 0 ] || exit "$mfa_result"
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
# everything unused is lost at the contract end), and leave booked in a later
# contract year before it starts (v0.48.1). Part of the default run, or
# E2E_CONTRACT_YEAR=1. Production's running contracts are already converted,
# so — staging test data only — one employee-only user gets a fresh 3-year
# fixed-term contract that started 200 days ago (their old contract is marked
# superseded), with a leave-year table of 15/20/30 vacation, 14 sick and 5
# personal days a year. The year-end jobs run at the end of contract year 1
# and after the contract end.
if [ -z "${E2E_SPECS:-}" ] || [ "${E2E_CONTRACT_YEAR:-}" = "1" ]; then
  cy_email="$(staging_sql "
    select u.email from core.users u
    join core.user_roles ur on ur.\"userId\" = u.id and ur.status = 'ACTIVE'
    join core.roles r on r.id = ur.\"roleId\"
    join hr.employees e on e.id = u.\"employeeId\" and e.\"workforceCategory\" <> 'BOARD' and not e.\"isArchived\"
    join hr.employment_contracts c on c.\"employeeId\" = e.id and c.\"isCurrent\" and c.status = 'ACTIVE'
    where u.\"isActive\" and u.email not in ('$employee', '$approver', '$hr', '$admin', '${ly_email:-}')
      and not exists (select 1 from hr.leave_requests lr where lr.\"employeeId\" = e.id
        and lr.status in ('SUBMITTED', 'PENDING_APPROVAL', 'AWAITING_ACKNOWLEDGEMENT', 'MANAGER_APPROVED'))
    group by u.id, u.email having bool_and(r.code = 'EMPLOYEE')
    order by exists (select 1 from core.user_mfa_factors f where f.\"userId\" = u.id and f.status = 'ACTIVE'), u.email desc
    limit 1")"
  ly_vac_type="${ly_vac_type:-$(staging_sql "select id from hr.leave_types where category = 'VACATION' and \"isActive\" order by \"sortOrder\" limit 1")}"
  [ -n "${cy_email:-}" ] && [ -n "$ly_vac_type" ] || { echo "contract-year: no suitable employee or vacation type"; exit 1; }
  cy_start="$(date -u -d "today - 200 days" +%F)"
  cy_end="$(date -u -d "$cy_start + 3 years - 1 day" +%F)"
  cy_year1_end="$(date -u -d "$cy_start + 1 year - 1 day" +%F)"
  cy_after_year1="$(date -u -d "$cy_start + 1 year" +%F)"
  cy_year3_start="$(date -u -d "$cy_start + 2 years" +%F)"
  cy_after_end="$(date -u -d "$cy_end + 1 day" +%F)"
  # A Monday two weeks into contract year 2, and one after the contract end.
  cy_monday() { local d; d="$(date -u -d "$1" +%F)"; while [ "$(date -u -d "$d" +%u)" != 1 ]; do d="$(date -u -d "$d + 1 day" +%F)"; done; echo "$d"; }
  # Vacation opens 11 months into each contract year, so the booking is after that.
  cy_year2_day="$(cy_monday "$cy_after_year1 + 11 months + 7 days")"
  cy_after_end_day="$(cy_monday "$cy_after_end + 7 days")"
  cy_year_end="$(LC_ALL=C date -u -d "$cy_year1_end" '+%-d %b %Y')"
  cy_contract_end="$(LC_ALL=C date -u -d "$cy_end" '+%-d %b %Y')"

  cy_phase=setup playwright e2e/staging-contract-year.spec.ts

  cy_script() {
    docker run --rm --network hr-staging_internal --env-file "$HOME/.config/hr-staging/staging.env" \
      --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$REPO":/repo:ro -v "$OUT":/out -w /repo node:22-bookworm \
      node_modules/.bin/tsx "$@"
  }
  cy_jobs() { cy_script scripts/run-leave-year-jobs.ts --as-of "$1"; }
  cy_fp="select md5(coalesce(string_agg(id || \"cycleStart\"::text || \"cycleEnd\"::text || entitlement::text || \"carriedForward\"::text || taken::text || reserved::text || expired::text || \"availableBalance\"::text || coalesce(\"leaveYearBasis\"::text, '-') || coalesce(\"supersededAt\"::text, '-'), ',' order by id), '')) from hr.employee_leave_balances"

  # The conversion dry run on the converted production copy: read-only.
  cy_all_before="$(staging_sql "$cy_fp")"
  cy_script scripts/contract-year-leave-conversion.ts --out /out/contract-year-dry-run.md | tail -1
  [ "$(staging_sql "$cy_fp")" = "$cy_all_before" ] || { echo "FAILED: the dry run changed balances"; exit 1; }

  cy_contract="$(staging_sql "
    create temp table cy_c as
      select c.* from hr.employment_contracts c join core.users u on u.\"employeeId\" = c.\"employeeId\"
      where u.email = '$cy_email' and c.\"isCurrent\";
    update hr.employment_contracts set \"isCurrent\" = false, status = 'SUPERSEDED' where id = (select id from cy_c);
    update cy_c set id = 'e2e-cy-' || substr(md5(random()::text), 1, 16), \"contractType\" = 'FIXED_TERM',
      \"startDate\" = '$cy_start', \"endDate\" = '$cy_end', \"probationEndDate\" = null,
      \"contractNumber\" = coalesce(\"contractNumber\", 'C') || '-CY3', \"vacationLeaveDaysOverride\" = null,
      \"sickLeaveDaysOverride\" = null, \"createdAt\" = now(), \"updatedAt\" = now();
    insert into hr.employment_contracts select * from cy_c;
    insert into hr.employment_contract_leave_years
      (id, \"contractId\", \"yearIndex\", \"periodStart\", \"periodEnd\", \"vacationDays\", \"personalDays\", \"additionalVacationDays\", \"sickDays\", \"createdAt\", \"updatedAt\")
    select 'e2e-cy-ly-' || y.i || '-' || substr(md5(random()::text), 1, 8), (select id from cy_c), y.i,
      ('$cy_start'::date + make_interval(years => y.i - 1)),
      least('$cy_start'::date + make_interval(years => y.i) - interval '1 day', '$cy_end'::date),
      (array[15, 20, 30])[y.i], 5, null, 14, now(), now()
    from generate_series(1, 3) as y(i);
    select id from cy_c;" | tail -1)"
  echo "contract-year: $cy_email on fresh contract $cy_contract $cy_start..$cy_end (year 1 ends $cy_year1_end; booking $cy_year2_day in year 2)"

  # Open contract year 1 (the nightly job, today).
  cy_jobs "$(date -u +%F)" > "$OUT/contract-year-jobs-today.json"
  cy_rows() {
    staging_sql "
      select lt.code || ' ' || b.\"cycleStart\"::date || '..' || b.\"cycleEnd\"::date || ' ent=' || b.entitlement
        || ' cf=' || b.\"carriedForward\" || ' res=' || b.reserved || ' exp=' || b.expired || ' avail=' || b.\"availableBalance\"
      from hr.employee_leave_balances b join hr.leave_types lt on lt.id = b.\"leaveTypeId\"
      where b.\"contractId\" = '$cy_contract' and b.\"supersededAt\" is null
      order by lt.code, b.\"cycleStart\""
  }
  cy_count() { staging_sql "select count(*) from hr.employee_leave_balances where \"contractId\" = '$cy_contract' and \"supersededAt\" is null and $1"; }
  echo "contract-year: contract year 1 opened:"; cy_rows
  [ "$(cy_count "\"leaveYearBasis\" = 'CONTRACT_YEAR' and \"cycleStart\" = '$cy_start'")" -ge 3 ] \
    || { echo "FAILED: contract year 1 balances were not opened by contract year"; exit 1; }
  [ "$(cy_count "\"cycleStart\" > '$cy_start'")" = "0" ] || { echo "FAILED: a later year was opened before anything was booked"; exit 1; }
  cy_vac_y1="$(staging_sql "select \"availableBalance\" from hr.employee_leave_balances where \"contractId\" = '$cy_contract' and \"leaveTypeId\" = '$ly_vac_type' and \"supersededAt\" is null and \"cycleStart\" = '$cy_start'")"
  cy_y1_fp="$(staging_sql "$cy_fp where \"contractId\" = '$cy_contract'")"
  cy_others_fp="$(staging_sql "$cy_fp where \"contractId\" <> '$cy_contract'")"

  cy_phase=check playwright e2e/staging-contract-year.spec.ts

  echo "contract-year: after booking in contract year 2:"; cy_rows
  # Year 2 was opened on demand (every leave type, its own allowance), audited,
  # and nothing else changed: no year 3, year 1 and other contracts untouched.
  [ "$(cy_count "\"cycleStart\" = '$cy_after_year1' and \"leaveYearBasis\" = 'CONTRACT_YEAR'")" -ge 3 ] \
    || { echo "FAILED: contract year 2 was not opened for every leave type"; exit 1; }
  [ "$(cy_count "\"cycleStart\" = '$cy_after_year1' and \"leaveTypeId\" = '$ly_vac_type' and entitlement = 20 and \"carriedForward\" = 0 and reserved > 0")" = "1" ] \
    || { echo "FAILED: vacation contract year 2 should be 20 days with the booking reserved and nothing carried yet"; exit 1; }
  [ "$(cy_count "\"cycleStart\" >= '$cy_year3_start'")" = "0" ] || { echo "FAILED: contract year 3 was opened"; exit 1; }
  [ "$(staging_sql "select count(*) from audit.audit_events where action = 'LEAVE_YEAR_OPENED_EARLY' and \"entityId\" = '$cy_contract'")" = "$(cy_count "\"cycleStart\" = '$cy_after_year1'")" ] \
    || { echo "FAILED: expected one audit event per contract-year-2 balance opened early"; exit 1; }
  [ "$(staging_sql "$cy_fp where \"contractId\" = '$cy_contract' and \"cycleStart\" = '$cy_start'")" = "$cy_y1_fp" ] \
    || { echo "FAILED: contract year 1 balances changed"; exit 1; }
  [ "$(staging_sql "$cy_fp where \"contractId\" <> '$cy_contract'")" = "$cy_others_fp" ] \
    || { echo "FAILED: another contract's balances changed"; exit 1; }
  [ "$(cy_count "\"cycleEnd\" > '$cy_end'")" = "0" ] || { echo "FAILED: a balance runs past the contract end"; exit 1; }
  cy_reserved="$(staging_sql "select reserved from hr.employee_leave_balances where \"contractId\" = '$cy_contract' and \"leaveTypeId\" = '$ly_vac_type' and \"supersededAt\" is null and \"cycleStart\" = '$cy_after_year1'")"

  # End of contract year 1: vacation left rolls into the year already opened,
  # once — running the jobs again adds nothing.
  cy_jobs "$cy_after_year1" > "$OUT/contract-year-jobs-year1.json"
  cy_y2="$(cy_rows)"; echo "contract-year: after contract year 1 ends:"; echo "$cy_y2"
  cy_jobs "$cy_after_year1" > "$OUT/contract-year-jobs-year1-2.json"
  cy_jobs "$(date -u -d "$cy_after_year1 + 1 day" +%F)" > "$OUT/contract-year-jobs-year1-3.json"
  [ "$(cy_rows)" = "$cy_y2" ] || { echo "FAILED: running the year-end jobs again changed balances (double count)"; cy_rows; exit 1; }
  [ "$(cy_count "\"cycleStart\" = '$cy_after_year1' and \"leaveTypeId\" = '$ly_vac_type' and \"carriedForward\" = $cy_vac_y1 and reserved = $cy_reserved and \"availableBalance\" = 20 + $cy_vac_y1 - $cy_reserved")" = "1" ] \
    || { echo "FAILED: vacation year 2 should be 20 + $cy_vac_y1 carried - $cy_reserved booked"; exit 1; }
  [ "$(staging_sql "
    select count(*) from hr.employee_leave_balances b join hr.leave_types lt on lt.id = b.\"leaveTypeId\"
    where b.\"contractId\" = '$cy_contract' and b.\"supersededAt\" is null and lt.category in ('SICK', 'PERSONAL')
      and b.\"cycleStart\" = '$cy_after_year1' and b.\"carriedForward\" <> 0")" = "0" ] \
    || { echo "FAILED: sick or personal leave carried into contract year 2"; exit 1; }

  cy_phase=withdraw playwright e2e/staging-contract-year.spec.ts
  [ "$(cy_count "\"cycleStart\" = '$cy_after_year1' and \"leaveTypeId\" = '$ly_vac_type' and reserved = 0 and \"availableBalance\" = 20 + $cy_vac_y1")" = "1" ] \
    || { echo "FAILED: withdrawing did not release the reserved days in year 2"; cy_rows; exit 1; }

  # After the contract end: everything unused is lost, nothing carried out.
  cy_jobs "$cy_after_end" > "$OUT/contract-year-jobs-end.json"
  cy_jobs "$cy_after_end" > "$OUT/contract-year-jobs-end-2.json"   # idempotent
  cy_end_rows="$(cy_rows)"; echo "contract-year: after the contract ends:"; echo "$cy_end_rows"
  [ "$(cy_count "\"leaveTypeId\" = '$ly_vac_type'")" = "3" ] || { echo "FAILED: expected three vacation contract years"; exit 1; }
  [ "$(cy_count "\"availableBalance\" <> 0")" = "0" ] || { echo "FAILED: leave left over after the contract ended"; exit 1; }
  [ "$(staging_sql "select count(*) from hr.leave_balance_transactions where \"contractId\" = '$cy_contract' and \"transactionType\" = 'EXPIRY' and description like '%lost at the end of the contract%' and quantity > 0")" -ge 1 ] \
    || { echo "FAILED: no 'lost at the end of the contract' entry in the history"; exit 1; }
  [ "$(staging_sql "select count(*) from hr.leave_balance_transactions t join hr.employee_leave_balances b on b.id = t.\"leaveBalanceId\" where t.\"transactionType\" = 'CARRY_FORWARD' and t.quantity > 0 and b.\"contractId\" <> '$cy_contract' and t.\"referenceId\" in (select id from hr.employee_leave_balances where \"contractId\" = '$cy_contract')")" = "0" ] \
    || { echo "FAILED: leave carried out of the contract"; exit 1; }
  echo "contract-year: year 2 opened on demand and audited; carry added once at year end; past-end refused; all lost at contract end"
fi
echo "results and screenshots: $OUT"
