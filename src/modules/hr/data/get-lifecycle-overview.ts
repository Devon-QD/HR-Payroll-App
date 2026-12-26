/**
 * Everybody who is joining, changing or leaving, and what is open for anyone
 * else, in one list. Each module answers for everybody at once: the number of
 * queries does not grow with the number of people.
 */
import { cache } from "react";

import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { isOutstanding } from "@/src/modules/assets/lib/exit-assets";
import { leaveRouteProblems } from "@/src/modules/hr/data/check-leave-route";
import { listOpenJobChanges } from "@/src/modules/hr/data/get-job-changes";
import { getOrgEmployeeFileCompleteness } from "@/src/modules/hr/data/get-org-employee-file-completeness";
import { sortItems, sortPeople, type OverviewItem, type OverviewPerson, type Stage } from "@/src/modules/hr/lib/lifecycle-overview";
import { lifecycleTaskProgress } from "@/src/modules/hr/lib/lifecycle-progress";
import { resolveOffboardingTaskAction, resolveOnboardingTaskAction } from "@/src/modules/hr/lib/lifecycle-task-actions";
import { isMilestone, waitingFor } from "@/src/modules/hr/lib/lifecycle-task-rules";
import { probationDecisionsFromDate, probationUndecidedWhere } from "@/src/modules/hr/lib/probation-decision-where";
import { addDays } from "@/src/modules/hr/lib/probation-plan";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { getProbationWarningDays } from "@/src/modules/hr/data/probation-warning";
import { getPayrollReadiness } from "@/src/modules/payroll/data/get-payroll-readiness";
import { loadPolicyStandings } from "@/src/modules/signoff/services/policy-standing";

const AT_WORK = ["ACTIVE", "ON_LEAVE"];
const iso = (value: Date | null | undefined) => value?.toISOString().slice(0, 10) ?? null;
const nameOf = (p: { firstName: string; lastName: string; preferredName?: string | null }) => `${p.preferredName?.trim() || p.firstName} ${p.lastName}`.trim();
const CASE = { tasks: { orderBy: { sortOrder: "asc" }, include: { assignee: { select: { firstName: true, lastName: true } } } }, owner: { select: { firstName: true, lastName: true } } } as const;

/** Where a task tied to a requirement gets settled. */
function placeFor(key: string | undefined, employeeId: string): string | null {
  const person = `/people/employees/${employeeId}`;
  if (!key) return null;
  if (key.startsWith("payroll:")) return `/payroll/employees/${employeeId}`;
  if (key.startsWith("documents:")) return `${person}/documents`;
  if (key === "employment:contract") return `${person}/contracts`;
  if (key === "placement:position" || key.startsWith("leave:")) return person;
  if (key.startsWith("access:")) return "/administration/access";
  return null;
}

/**
 * Session-scoped payroll data is read, so this is for pages, not jobs.
 * `payroll`: "open" for a viewer who can set payroll up, "named" for one who
 * may only know that it is not complete, "off" when payroll is not in use.
 */
async function load(organizationId: string, payrollView: "open" | "named" | "off"): Promise<OverviewPerson[]> {
  const viewerSeesPayroll = payrollView === "open";
  const today = todayIsoDate();
  const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
  const employee = { organizationId, isArchived: false, deletedAt: null, ...staffOnlyEmployeeWhere() };
  // Probation coming up this soon is worth seeing (Settings → Employment setup).
  const probationSoon = day(addDays(today, await getProbationWarningDays(organizationId)));
  const [people, joining, leaving, completeness, payroll, policies, reviews, undecided, changes, equipment] = await Promise.all([
    // board-allowed: `employee` keeps staff only
    prisma.employee.findMany({
      where: employee,
      select: { id: true, employeeNumber: true, firstName: true, lastName: true, preferredName: true, hireDate: true, employmentStatus: true, employmentType: true, departmentId: true, positionId: true, department: { select: { name: true } }, position: { select: { locationId: true } } },
    }),
    prisma.employeeOnboardingCase.findMany({ where: { organizationId, status: { in: ["OPEN", "READY"] }, employee }, orderBy: { openedAt: "asc" }, include: CASE }),
    prisma.employeeOffboardingCase.findMany({ where: { organizationId, status: { in: ["OPEN", "CLEARED"] }, employee }, orderBy: { openedAt: "asc" }, include: CASE }),
    getOrgEmployeeFileCompleteness({ organizationId, incompleteOnly: true, mode: "summary" }),
    payrollView === "off" ? null : getPayrollReadiness({ includeFileCompleteness: false, taxYearAsOf: false }),
    loadPolicyStandings(organizationId, { where: { mode: { not: "INFO" } } }),
    prisma.probationReview.findMany({
      where: { completedAt: null, dueOn: { lte: probationSoon }, plan: { organizationId, contract: { isCurrent: true, status: "ACTIVE", ...probationUndecidedWhere } } },
      orderBy: { dueOn: "asc" }, select: { id: true, label: true, dueOn: true, plan: { select: { employeeId: true, contractId: true, reviewerUserId: true } } },
    }),
    prisma.employmentContract.findMany({
      where: { isCurrent: true, status: "ACTIVE", employee, probationEndDate: { gte: probationDecisionsFromDate, lte: probationSoon }, ...probationUndecidedWhere },
      select: { id: true, employeeId: true, probationEndDate: true },
    }),
    listOpenJobChanges(organizationId),
    prisma.exitAssetItem.groupBy({ by: ["caseId", "state"], where: { case: { organizationId, status: { in: ["OPEN", "CLEARED"] } } }, _count: true }),
  ]);

  const owned = [...joining, ...leaving].flatMap((c) => c.tasks);
  const ids = (kind: string) => [...new Set(owned.filter((t) => t.ownerKind === kind).flatMap((t) => t.ownerId ?? []))];
  const [departments, roles, places, reviewers] = await Promise.all([
    prisma.department.findMany({ where: { id: { in: ids("DEPARTMENT") }, organizationId }, select: { id: true, name: true } }),
    prisma.role.findMany({ where: { id: { in: ids("ROLE") }, organizationId }, select: { id: true, name: true } }),
    prisma.employeeWorkLocation.findMany({ where: { organizationId }, select: { employeeId: true, locationId: true } }),
    prisma.user.findMany({ where: { id: { in: reviews.map((r) => r.plan.reviewerUserId) } }, select: { id: true, firstName: true, lastName: true } }),
  ]);
  const owner = new Map([...departments, ...roles].map((r) => [r.id, r.name]));
  const place = new Map(places.map((p) => [p.employeeId, p.locationId]));
  const items = new Map<string, OverviewItem[]>(people.map((p) => [p.id, []]));
  const add = (employeeId: string, item: Omit<OverviewItem, "key"> & { key?: string }) => {
    const list = items.get(employeeId);
    list?.push({ ...item, key: item.key ?? `${item.kind}-${list.length}` });
  };
  const dated = (due: string | null) => ({ due, overdue: due != null && due < today });
  const casePage = (employeeId: string) => `/people/employees/${employeeId}/lifecycle`;
  // A requirement somebody already has a task for is shown as that task.
  const covered = new Set<string>();

  const tasksOf = (kind: "onboarding" | "offboarding", c: (typeof joining)[number] | (typeof leaving)[number]) => {
    for (const t of c.tasks) {
      if (!["PENDING", "IN_PROGRESS", "BLOCKED"].includes(t.status)) continue;
      for (const key of t.requirementKeys) covered.add(`${c.employeeId} ${key}`);
      if (waitingFor(t, c.tasks).length || (t.deferredUntil && iso(t.deferredUntil)! > today)) continue;
      const action = t.code ? (kind === "onboarding" ? resolveOnboardingTaskAction : resolveOffboardingTaskAction)(t.code, c.employeeId, { caseId: c.id }) : null;
      const href = action?.href ?? placeFor(t.requirementKeys[0], c.employeeId);
      const named = t.assignee ? nameOf(t.assignee) : t.ownerKind === "EMPLOYEE" ? "The employee" : t.ownerId ? (owner.get(t.ownerId) ?? null) : null;
      add(c.employeeId, {
        key: t.id, kind: t.status === "BLOCKED" ? "BLOCKED" : t.ownerKind === "EMPLOYEE" && !t.submittedAt ? "TASK_EMPLOYEE" : "TASK_OFFICE",
        label: t.label, detail: t.submittedAt ? "Waiting for a check" : t.status === "BLOCKED" ? "Somebody said something is in the way" : null,
        // Said done, or stuck: that is answered on the case.
        href: t.submittedAt || t.status === "BLOCKED" || !href || (href.startsWith("/payroll/") && !viewerSeesPayroll) ? casePage(c.employeeId) : href,
        ...dated(iso(t.dueAt)), urgent: t.mandatory && isMilestone(kind, t), who: named,
      });
    }
  };
  const joins = new Map(joining.map((c) => [c.employeeId, c]));
  const leaves = new Map(leaving.map((c) => [c.employeeId, c]));
  for (const c of joining) tasksOf("onboarding", c);
  for (const c of leaving) {
    tasksOf("offboarding", c);
    const open = equipment.filter((e) => e.caseId === c.id && isOutstanding(e.state));
    const count = open.reduce((n, e) => n + e._count, 0);
    const missing = open.filter((e) => e.state === "MISSING").reduce((n, e) => n + e._count, 0);
    if (count) add(c.employeeId, { kind: "EQUIPMENT", label: `${count} ${count === 1 ? "item" : "items"} to return or settle`, detail: missing ? `${missing} marked lost or stolen, which needs an exception` : null, href: casePage(c.employeeId), ...dated(iso(c.lastWorkingDate)), urgent: true, who: null });
    if (c.accessProblem) add(c.employeeId, { kind: "FAILED", label: "Their login could not be closed", detail: c.accessProblem, href: casePage(c.employeeId), due: iso(c.accessEndsOn), overdue: true, urgent: true, who: null });
  }

  const working = people.filter((p) => AT_WORK.includes(p.employmentStatus) && !leaves.has(p.id));
  const atWork = new Set(working.map((p) => p.id));
  const unless = (employeeId: string, ...keys: string[]) => atWork.has(employeeId) && !keys.some((key) => covered.has(`${employeeId} ${key}`));
  for (const r of payroll?.rows ?? []) {
    if (r.isReady || !unless(r.employeeId, "payroll:setup", "payroll:salary")) continue;
    add(r.employeeId, { kind: "PAYROLL", label: "Payroll setup is not complete", detail: r.blockingIssues.join(" ") || null, href: viewerSeesPayroll ? `/payroll/employees/${r.employeeId}` : casePage(r.employeeId), due: null, overdue: false, urgent: false, who: "Payroll" });
  }
  for (const r of completeness) {
    if (unless(r.employeeId, "documents:required")) add(r.employeeId, { kind: "DOCUMENTS", label: "Documents missing", detail: r.completeness.missingLabels.join(", "), href: `/people/employees/${r.employeeId}/documents`, due: null, overdue: false, urgent: false, who: "The employee" });
  }
  for (const { policy, people: asked } of policies) {
    for (const p of asked.values()) {
      if (!p.asked || !p.standing || p.standing.optional || p.standing.state === "signed" || !unless(p.employeeId, "policies:signatures")) continue;
      const checking = p.standing.state === "checking";
      add(p.employeeId, { key: `policy-${policy.id}`, kind: "POLICY", label: policy.title, detail: checking ? "Done, waiting for a check" : p.questionOpen ? "They asked a question" : null, href: `/announcements/policies/${policy.id}`, due: p.standing.due, overdue: p.standing.state === "overdue", urgent: false, who: checking ? null : "The employee" });
    }
  }
  const routes = await leaveRouteProblems(organizationId, working.map((p) => ({ id: p.id, joining: joins.has(p.id) })));
  for (const [employeeId, problem] of routes) {
    if (unless(employeeId, "leave:vacation_route", "leave:sick_route")) add(employeeId, { kind: "LEAVE_ROUTE", label: "Leave can't be approved", detail: problem, href: `/people/employees/${employeeId}`, due: null, overdue: false, urgent: false, who: null });
  }
  for (const r of reviews) {
    const reviewer = reviewers.find((u) => u.id === r.plan.reviewerUserId);
    if (atWork.has(r.plan.employeeId)) add(r.plan.employeeId, { key: r.id, kind: "PROBATION", label: r.label, detail: null, href: `/people/employees/${r.plan.employeeId}/contracts/${r.plan.contractId}/probation-plan`, ...dated(iso(r.dueOn)), urgent: false, who: reviewer ? nameOf(reviewer) : null });
  }
  for (const c of undecided) {
    if (atWork.has(c.employeeId)) add(c.employeeId, { key: `probation-${c.id}`, kind: "PROBATION", label: "Probation decision", detail: null, href: `/people/employees/${c.employeeId}/contracts/${c.id}`, ...dated(iso(c.probationEndDate)), urgent: false, who: null });
  }
  for (const c of changes) {
    const failed = c.status === "Needs attention";
    add(c.employeeId, { key: c.id, kind: failed ? "FAILED" : "JOB_CHANGE", label: `${c.kind}: ${c.place}`, detail: c.status, href: c.href, due: c.from, overdue: failed, urgent: failed, who: null });
  }

  return sortPeople(people.map((p): OverviewPerson => {
    const exit = leaves.get(p.id);
    const start = exit ? undefined : joins.get(p.id);
    const begins = iso(start?.confirmedStartDate ?? start?.proposedStartDate) ?? (!exit && iso(p.hireDate)! > today ? iso(p.hireDate) : null);
    const stage: Stage = exit ? "LEAVING" : start?.status === "READY" ? "READY" : begins && begins > today ? "STARTING" : start ? "ONBOARDING" : "WORKING";
    const open = exit ?? start;
    return {
      id: p.id, number: p.employeeNumber, name: nameOf(p), stage, date: exit ? iso(exit.lastWorkingDate) : stage === "WORKING" ? null : begins, progress: open ? lifecycleTaskProgress(open.tasks) : null,
      employmentType: p.employmentType, departmentId: p.departmentId, department: p.department?.name ?? null, positionId: p.positionId, locationId: place.get(p.id) ?? p.position?.locationId ?? null,
      officerId: open?.ownerUserId ?? null, officer: open?.owner ? nameOf(open.owner) : null, templateId: open?.templateId ?? null, items: sortItems(items.get(p.id)!),
    };
  }));
}

export const getLifecycleOverview = cache(load);
