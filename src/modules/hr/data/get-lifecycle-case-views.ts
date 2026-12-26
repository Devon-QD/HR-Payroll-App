import { prisma } from "@/lib/prisma";
import type { LifecycleKind } from "@/src/core/lifecycle/requirement-catalogue";
import type { RequirementFact } from "@/src/core/lifecycle/requirements";
import { didSteps, type DidStep } from "@/src/lib/who-did-what";
import { userNames } from "@/src/lib/user-names";
import { isLifecycleTaskOverdue, lifecycleTaskProgress } from "@/src/modules/hr/lib/lifecycle-progress";
import { resolveOffboardingTaskAction, resolveOnboardingTaskAction, type LifecycleTaskAction } from "@/src/modules/hr/lib/lifecycle-task-actions";
import { isMilestone, requirementState, waitingFor, type DueAnchor, type NeededBy, type OwnerKind, type TemplateTaskInput } from "@/src/modules/hr/lib/lifecycle-task-rules";
import { getEmployeeLifecycleCases } from "@/src/modules/hr/services/employee-lifecycle-cases";
import { handAddedTaskIds, TEMPLATE_TASK_FIXED_REASON } from "@/src/modules/hr/services/lifecycle-tasks";

export type OwnerOptions = { departments: { id: string; name: string }[]; roles: { id: string; name: string }[] };

export async function getOwnerOptions(organizationId: string): Promise<OwnerOptions> {
  const args = { where: { organizationId, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } } as const;
  const [departments, roles] = await Promise.all([prisma.department.findMany(args), prisma.role.findMany(args)]);
  return { departments, roles };
}

export type LifecycleTaskView = {
  id: string;
  code: string | null;
  label: string;
  instructions: string | null;
  status: string;
  open: boolean;
  mandatory: boolean;
  /** Needed before they start work, or before they are cleared to leave. */
  milestone: boolean;
  dueAt: string | null;
  overdue: boolean;
  ownerName: string | null;
  assigneeName: string | null;
  notes: string | null;
  waitsFor: string[];
  /** What the owning module says now, for tasks tied to a requirement. */
  live: { state: "SETTLED" | "UNSETTLED" | "UNKNOWN"; reasons: string[] } | null;
  deferred: { until: string; reason: string } | null;
  waivedReason: string | null;
  settledBySystem: boolean;
  awaitingCheck: boolean;
  needsCheck: boolean;
  canCheck: boolean;
  canWaive: boolean;
  canReopen: boolean;
  /** Added by hand to this case (not from the template): can be changed and deleted. */
  handAdded: boolean;
  /** The task as it was set up, for the Edit form (hand-added tasks still to do). */
  editFields: TemplateTaskInput | null;
  /** A hand-added task that is not done or waiting for a check. */
  canDelete: boolean;
  /** Why it can only be waived (template tasks). */
  fixedReason: string | null;
  steps: DidStep[];
  action: LifecycleTaskAction | null;
};

export type LifecycleCaseView = {
  id: string;
  kind: LifecycleKind;
  status: string;
  caseNumber: string | null;
  /** Case type, or exit reason. */
  type: string | null;
  templateLabel: string | null;
  /** First day of work, or the last one. */
  date: string | null;
  progressPercent: number;
  tasks: LifecycleTaskView[];
};

const iso = (value: Date | null) => value?.toISOString() ?? null;

/** The open cases of one person, ready to show. */
export async function getLifecycleCaseViews(input: {
  organizationId: string;
  employeeId: string;
  viewer: { userId: string; employeeId: string | null };
  readiness: { leaving: boolean; facts: RequirementFact[] } | null;
  owners: OwnerOptions;
  contracts: { activatableContractId: string | null; currentContractId: string | null };
}): Promise<LifecycleCaseView[]> {
  const all = await getEmployeeLifecycleCases(input.employeeId);
  const rows = [
    ...all.onboarding.filter((c) => c.status === "OPEN" || c.status === "READY").map((c) => ({ ...c, kind: "onboarding" as const, type: c.caseType as string | null, date: c.confirmedStartDate ?? c.proposedStartDate })),
    ...all.offboarding.filter((c) => c.status === "OPEN" || c.status === "CLEARED").map((c) => ({ ...c, kind: "offboarding" as const, type: c.reasonCode as string | null, date: c.lastWorkingDate })),
  ].filter((c) => c.organizationId === input.organizationId);
  const tasks = rows.flatMap((c) => c.tasks);
  const [names, templates, handOnboarding, handOffboarding] = await Promise.all([
    userNames(tasks.flatMap((t) => [t.completedByUserId, t.submittedByUserId, t.deferredByUserId, t.waivedByUserId])),
    prisma.employeeLifecycleTemplate.findMany({ where: { organizationId: input.organizationId, id: { in: rows.flatMap((c) => c.templateId ?? []) } }, select: { id: true, name: true } }),
    handAddedTaskIds(prisma, "onboarding", rows.filter((c) => c.kind === "onboarding").flatMap((c) => c.tasks.filter((t) => !t.code).map((t) => t.id))),
    handAddedTaskIds(prisma, "offboarding", rows.filter((c) => c.kind === "offboarding").flatMap((c) => c.tasks.filter((t) => !t.code).map((t) => t.id))),
  ]);
  const ownCase = input.viewer.employeeId === input.employeeId;
  const ownerName = (kind: string | null, id: string | null) =>
    kind === "EMPLOYEE" ? "The employee"
    : kind === "DEPARTMENT" ? (input.owners.departments.find((d) => d.id === id)?.name ?? "A department no longer in use")
    : kind === "ROLE" ? (input.owners.roles.find((r) => r.id === id)?.name ?? "A role no longer in use")
    : null;

  return rows.map((row) => {
    const facts = input.readiness?.leaving === (row.kind === "offboarding") ? input.readiness.facts : [];
    const template = templates.find((t) => t.id === row.templateId);
    return {
      id: row.id, kind: row.kind, status: row.status, caseNumber: row.caseNumber, type: row.type,
      templateLabel: template ? `${template.name}, version ${row.templateVersion ?? 1}` : null,
      date: iso(row.date)?.slice(0, 10) ?? null,
      progressPercent: lifecycleTaskProgress(row.tasks),
      tasks: row.tasks.map((t): LifecycleTaskView => {
        const open = ["PENDING", "IN_PROGRESS", "BLOCKED"].includes(t.status);
        const live = t.requirementKeys.length ? requirementState(t.requirementKeys, facts) : null;
        const built = t.code ? (row.kind === "onboarding" ? resolveOnboardingTaskAction : resolveOffboardingTaskAction)(t.code, input.employeeId, { ...input.contracts, caseId: row.id }) : null;
        const place = t.requirementKeys.map((key) => facts.find((f) => f.key === key)).find((f) => f?.href && f.state !== "MET");
        const handAdded = !t.code && (row.kind === "onboarding" ? handOnboarding : handOffboarding).has(t.id);
        const changeable = handAdded && !ownCase && t.submittedAt == null;
        return {
          id: t.id, code: t.code, label: t.label, instructions: t.instructions, status: t.status, open,
          mandatory: t.mandatory, milestone: isMilestone(row.kind, t),
          dueAt: iso(t.dueAt), overdue: isLifecycleTaskOverdue(t),
          ownerName: ownerName(t.ownerKind, t.ownerId),
          assigneeName: t.assignee ? `${t.assignee.firstName} ${t.assignee.lastName}`.trim() : null,
          notes: t.notes,
          waitsFor: open ? waitingFor(t, row.tasks) : [],
          live: live && { state: live.state, reasons: live.reasons },
          deferred: open && t.deferredUntil ? { until: iso(t.deferredUntil)!.slice(0, 10), reason: t.deferredReason ?? "" } : null,
          waivedReason: t.waivedReason,
          settledBySystem: t.settledBySystem,
          awaitingCheck: open && t.submittedAt != null,
          needsCheck: t.needsCheck,
          canCheck: open && t.submittedAt != null && !ownCase && t.submittedByUserId !== input.viewer.userId,
          canWaive: open && t.waivable && t.code !== "REVOKE_ACCESS" && !ownCase
            // Each item has its own exception instead.
            && !(row.kind === "offboarding" && t.requirementKeys.includes("assets:return") && live?.state === "UNSETTLED"),
          canReopen: !open && (!t.code || t.waivedAt != null),
          handAdded,
          editFields: changeable && open
            ? {
                taskKey: t.taskKey ?? t.id, code: null, label: t.label, instructions: t.instructions, mandatory: t.mandatory,
                neededBy: (t.neededBy ?? "COMPLETION") as NeededBy, ownerKind: t.ownerKind as OwnerKind | null, ownerId: t.ownerId,
                requirementKeys: t.requirementKeys, dependsOn: [], needsCheck: t.needsCheck, waivable: t.waivable,
                dueAnchor: t.dueAnchor as DueAnchor | null, dueOffsetDays: t.dueAnchor ? t.dueOffsetDays : null,
              }
            : null,
          canDelete: changeable && t.status !== "COMPLETED",
          fixedReason: handAdded ? null : TEMPLATE_TASK_FIXED_REASON,
          steps: didSteps(names, [
            { action: "Put off", userId: open ? t.deferredByUserId : null, at: open ? t.deferredAt : null },
            { action: "Done", userId: t.submittedByUserId, at: t.settledBySystem ? null : t.submittedAt },
            t.waivedAt
              ? { action: "Waived", userId: t.waivedByUserId, at: t.waivedAt }
              : { action: t.needsCheck ? "Checked" : "Done", userId: t.completedByUserId, at: t.settledBySystem && !t.completedByUserId ? null : t.completedAt },
          ]),
          action: built ?? (open && place?.href ? { label: `Open ${place.label.toLowerCase()}`, href: place.href } : null),
        };
      }),
    };
  });
}
