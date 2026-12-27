# Organisation, Authority and Workflow engine — assessment and architecture

Base: v0.114.1 (`419eb809`). Branch: `claude/governance-engine`. Not released.

## 1. What exists today

| Area | Today | Verdict |
|---|---|---|
| Organisation | `Organization`, `BusinessUnit`, `Location` (tree), `Department` (tree, `kind`, `managerPositionId`, `minimumOnDuty`) | **Retain.** Divisions and teams are `Department.kind`; no new tables |
| Positions | `Position` with `reportsToPositionId`, optional `code`; **unique on (department, title)** | **Extend.** The unique rule blocks AO-001 / AO-002. Replaced by a unique code per department, with an organisation-wide check in the service |
| Assignments | `EmployeeAssignment`, one `isCurrent` row per person (partial unique index), effective dates, acting flag, own `reportsToPositionId` | **Extend.** Readers assume one current seat, so extra seats are `isSecondary` rows, never `isCurrent` |
| Identity | `User` (optional `employeeId`), `Role`, `UserRole` (dated), `Permission` | **Retain.** Users without employees and employees without users already work |
| Reporting | Seat line, per-assignment line, `WorkflowApproverOverride`, `WorkflowBackupApprover` | **Retain as inputs.** They become the built-in administrative relationship |
| Policies | `ApprovalPolicyVersion` (draft / scheduled / active / superseded) per process; JSON settings per module | **Reuse** as the version store for workflow templates |
| Engine | `WorkflowDefinition` (immutable, content-addressed), `WorkflowInstance`, `WorkflowTask`, `WorkflowEvent`, `WorkflowDelegation`; linear; two actions; leave decisions live on `LeaveApprovalStep` / `LeaveRequestAcknowledgement` and are mirrored | **Extend** to a graph engine (engine version 2). Version 1 finishes the requests it started |
| Away cover | `awayCoverTarget`, job `workflow-away-cover` (alternate, else next person up) | **Refactor** into the fallback engine for version 2; kept for version 1 |
| Notifications | `Notification`, `EmailDelivery` queue with retries | **Retain**; a transactional outbox is added in front |
| Audit | `AuditEvent`, `WorkflowEvent` | **Retain**; `WorkflowDecision` adds the append-only signature record |
| Leave | Balances, ledger, staffing snapshot, calendar, cover, return-to-duty | **Retain.** Only the decision step is replaced |
| Jobs | In-process scheduler every 15 minutes, advisory lock | **Retain** |
| Deployment | One app container, one Postgres, 14 GB shared host | No new container, service or chart library |

Other users of the resolver (expenses, appraisals, registry requisitions, simulation) keep calling the same functions.

Live configuration seen on the anonymised copy: one organisation, 24 employees, 16 positions (5 without a code, no duplicates), 11 departments, leave already **AUTHORITATIVE** on engine version 1, 2 standing alternates, 7 backups.

## 2. The seven components

All live in `src/modules/governance/`. `lib/` is pure (no Prisma), so the simulator, the matrix, the chart and production use one implementation.

| Component | File | Responsibility |
|---|---|---|
| Relationship Resolver | `lib/rules.ts` | Which rule applies to this person for this context, and why |
| Policy Resolver | `lib/rules.ts` | Which workflow template applies (same precedence) |
| Workflow Engine | `lib/graph.ts` | Validate and advance a stage graph |
| Authority Resolver | `lib/authority.ts` | Availability, authority and system access for one officer and action |
| Authority Coverage Engine | `lib/coverage.ts`, `services/leave-checks.ts`, `services/authority-setup.ts` | Gaps, cover requests, temporary authority |
| Workflow Execution Engine | `services/engine.ts` | Start, decide, move, hold, complete; one transaction each |
| Notification and Audit Engine | `services/outbox.ts` | Outbox written with the outcome, delivered after commit, retried |

### Rule precedence

Strongest first:

1. **Mandatory rules.** Between two mandatory rules the *broadest* scope wins, so a local exception cannot undo an organisation policy.
2. **The closest request type**: one leave type (`leave.type.<id>`), then `leave.vacation`, then `leave`, then `administrative`. Changing someone's everyday manager therefore never disturbs a specific sick-leave rule.
3. **The closest scope**: person, position, job classification, department (nearest first, then its parents), location, organisation.

- Two live rules at the same scope and type are a **conflict**. Nothing is picked: the simulator and matrix show it and a submission is refused with the reason.
- With no rule, the administrative line is used: assignment line, then position line.
- "Reset to inherited" ends the individual rule; it never deletes it.

### Stage graph

Stages and transitions with stable keys. `start` and `end` are system nodes, and `end` carries the locked employee notification. An edge is *open*, *taken* or *dead*. A stage starts when every incoming edge is settled and at least one is taken, which gives sequence, parallel, branching and joins with one rule. Graphs must be acyclic and every stage must reach the end. Sending back is not an edge: it reopens a stage and those after it as a new round (`reopen`), and `state.since` says which tasks belong to an earlier round.

Stage actions: approve, recommend, review, acknowledge, verify, certify, consult, process, self-assess, evaluate, moderate, respond, plan, record (human) and notify (system). Only *approve* can yield **approved**. A route whose last human action is an acknowledgement ends as **acknowledged**.

### Officer checks

An officer must pass all three, at routing **and again at the moment of the decision**:

- **Availability** — not on approved leave, suspended or separated. An officer on leave cannot act, even if signed in
- **System access** — active account in the same organisation
- **Authority** — a signing authority covering action, request type, scope and limits; or the configured route itself when the organisation has not switched on "explicit authority required"

The subject of a request, and Board members, never qualify as officers. The subject may act only on a stage whose selector is `SUBJECT`, and only to self-assess, respond or acknowledge.

### Fallback

Default order: primary → temporary authority → standing alternate → equivalent manager → next superior → … → hold and alert. The order is configurable per organisation and per stage. Equivalent managers always need explicit authority. Superiors are followed along the stage's own relationship. Delegation is one hop unless sub-delegation was explicitly allowed. If nobody qualifies the task is **HELD**; it is never skipped.

### Temporary Authority Coverage

`WorkflowDelegation` is extended, not duplicated. It gains a reference (`TAC-2026-0042`), actions, request types, scope, limits, source authority, authorising officer, and the linked leave. It never touches positions, assignments, pay or permissions. The substitute's power is the **intersection** of the coverage and the source officer's authority.

## 3. Data model (all additive, except one relaxed index)

- `hr.job_classifications`; `positions.jobClassificationId`, `positions.locationId`
- `hr.employee_assignments.isSecondary`
- `core.relationship_types`, `core.governance_rules` (relationship and workflow rules share one table and one precedence)
- `core.signing_authorities`, `core.authority_groups`, `core.authority_group_members`
- `core.workflow_delegations` + scope columns
- `core.authority_coverage_requirements`
- `core.workflow_templates`; versions are `approval_policy_versions` with key `template:<id>`; publishing writes an immutable `workflow_definitions` row with a `graph`. A version can wait as `SUBMITTED` for a second person (`services/workflow-review.ts`)
- `core.workflow_instances`: `engineVersion`, `contextSnapshot`, `outcome`, `revision`
- `core.workflow_tasks`: `stageKey`, `stageAction`, `capacity`, `explanation`
- `core.workflow_decisions` — signature record; updates blocked by trigger
- `core.governance_outbox` — unique event key
- `hr.leave_change_requests` — cancel, new dates or return, asked for after approval; at most one open per request

A module joins the engine by providing a `WorkflowSubject` (`services/subjects.ts`): load the facts, apply the outcome, say what to tell the employee. Three exist: `LeaveRequest`, `LeaveChange` and `AbsenceNotice`.

## 4. Migration and rollback

See [MIGRATION.md](MIGRATION.md). In short: install, prepare, compare, switch; each request stays on the engine it started on.

## 5. Replaced, kept and new

| | |
|---|---|
| **Replaced for new leave once switched on** | Leave category pipelines as the source of the route; version 1 routing, reminders and escalation; version 1 away cover |
| **Kept and reused** | Departments, positions, assignments, users, roles; leave calculations, balances, ledger, calendar and staffing; alternates, backups and personal approvers; notifications and the email queue; audit; policy versions; the scheduler |
| **Kept for requests already open** | Engine version 1 and its approval steps and acknowledgements |
| **New** | `src/modules/governance`, the Governance pages, signing authorities and groups, scoped temporary cover, versioned workflow graphs, immutable signatures, changes after approval, absence notices |

## 6. Known limits

- The chart for a past date shows that date's relationships, authority and absences, but today's positions and reporting lines. The app keeps no history of positions.
- Overtime, appraisals, assets, procurement and finance can have relationships and authorities now, but their requests still run on their own processes. Each needs a `WorkflowSubject`.
- A change made on the older structure pages rechecks open requests at the next 15-minute job. A change made in Governance does so at once. Either way the right to sign is checked again when someone signs.
- Changing leave dates does not correct a closed pay run.
- An absence notice does not mark the person as away, on Who's Out or when officers are chosen. Their leave does.
