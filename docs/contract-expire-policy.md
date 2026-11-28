# Contract expire vs employment terminate

**Product rule (safe default):** Auto-expiring a contract after `endDate` is **status hygiene only**. It must **not** terminate employment, disable login, archive the employee, or start offboarding.

## What auto-expire does

Job / reconcile path: `expire-ended-employment-contracts` → `expireEndedEmploymentContracts*`.

For past-`endDate` contracts in `ACTIVE` or `SUPERSEDED`:

1. Set `EmploymentContract.status = EXPIRED`
2. Set `isCurrent = false` so live surfaces stop treating the term as current
3. Write an `AuditEvent` (`EXPIRE`, reason `end_date_passed`)

## What auto-expire must never do

- Set `Employee.terminationDate` / employment status to terminated
- Deactivate or lock the linked `User`
- Open or complete an offboarding lifecycle case
- Delete balances, files, or payroll history

Employment end requires an **approved human workflow** (contract close / offboarding case / explicit terminate actions with `contracts.manage` / `people.manage` as applicable).

## UI language

- Prefer “Contract expired” / “Term ended” — not “Employee terminated”
- Probation end copy already states employment continues unless closed
- Dashboard “expiring contracts” links to contract monitoring, not termination

## Related

- Predicate: `src/modules/hr/lib/should-auto-expire-employment-contract.ts`
- Runner: `src/modules/hr/services/expire-ended-employment-contracts.ts`
