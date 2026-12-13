# Governance: installing, switching on and going back

Installing changes nothing about how leave is approved. Switching on is a separate step.

## 1. Install

Four migrations run at start-up: `20270201090000_governance_engine`, `20270201090100_governance_permissions`, `20270201090200_leave_changes`, `20270201090300_absence_notices`.

They add tables and empty columns, four permissions, and a grant of those to System Administrator. They change no existing row. One rule is relaxed: two positions in a department may now share a title.

Take a backup first (the in-app updater does).

## 2. Prepare

**Governance, Approval policy, step 1: Make workflows.** It turns each leave route in use today into a published workflow, and sets who uses which. It only adds. Run again, it refuses rather than repeats. Existing alternates, backup approvers and personal approver settings are read where they are, not copied.

Where nobody stands above a person, today's process uses the department head or HR. Those people get a workflow that says so.

## 3. Compare

**Step 2: Compare** works out both routes for every active employee and leave type.

| Result | Meaning | Stops the switch? |
|---|---|---|
| Same | Same officers, same order | No |
| Away today, covered differently | Someone is away, and the two processes choose cover differently | No. Read it |
| Signs once instead of twice | One officer held two stages in a row | No |
| Different officers | The route changes | Until you confirm you want it |
| Nobody can sign | The request would be held | **Yes** |

From a shell, read only, with employee numbers instead of names:

```
npx tsx scripts/governance/activation.ts compare
```

## 4. Switch on

**Step 3.** Needs `governance.workflow.publish`, a reason and, where it is in force, a recent two-step check. The comparison is run again at that moment. The change is audited with its result.

Only **new** requests use the new process. Each open request finishes on the process it started on. `core.workflow_instances.engineVersion` names that process, and each engine refuses the other's requests.

## 5. Go back

| When | How |
|---|---|
| Before switching on | Nothing to undo |
| After switching on | Approval policy, **Go back to the earlier process**. New requests use it at once. Open ones here still finish here. Balances, signatures and history stay |
| Reinstalling an older version | First go back, then finish every request open here. Check with the command below |

```
npx tsx scripts/governance/activation.ts rollback
```

It exits with an error while going back to an older version is not safe. An older version reads leave, balances and the ledger as usual, but does not show the new signatures or waiting changes. Never drop the new tables: they hold the record of who signed.

## 6. Retiring the old engine

Only in a later release, when no request on engine version 1 is open. Its tables hold past approvals and stay.

## Staging trial, 13 December 2026

On an anonymised copy of the live data: 52 of 52 routes the same, then switched, then switched back. Two requests ran on each engine, including one open across each change, and each finished where it started with its days taken once. To repeat it on a freshly refreshed staging: `E2E_SPECS=e2e/staging-governance-switch.spec.ts deploy/staging/run-e2e.sh`.
