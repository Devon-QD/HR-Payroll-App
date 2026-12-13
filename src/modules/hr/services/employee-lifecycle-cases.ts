import type {
  OffboardingCaseReason,
  OnboardingCaseType,
  Prisma,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { dbOrDefault } from "@/src/lib/db-or-default";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import {
  defaultLifecycleTaskDueAt,
  isLifecycleCaseAtRisk,
  lifecycleTaskProgress,
} from "@/src/modules/hr/lib/lifecycle-progress";
import type { LifecycleTemplateTaskSpec } from "@/src/modules/hr/lib/lifecycle-templates";
import {
  anchoredDueAt,
  CODE_REQUIREMENTS,
  taskKeyOf,
} from "@/src/modules/hr/lib/lifecycle-task-rules";
import {
  auditTask,
  lockCase,
  OPEN_TASK_STATUSES,
  recomputeCase,
} from "@/src/modules/hr/services/lifecycle-tasks";
import {
  resolveTasksForOffboardingCase,
  resolveTasksForOnboardingCase,
} from "@/src/modules/hr/services/employee-lifecycle-templates";
import { closeLogin } from "@/src/modules/hr/services/exit-login";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

export { lifecycleTaskProgress };

type Tx = Prisma.TransactionClient | typeof prisma;

/**
 * Case numbers are `count + 1`, so opening two cases at once would collide.
 * Run the open-case check, numbering and insert under one per-org lock.
 */
async function withLifecycleCaseLock<T>(
  client: Tx,
  organizationId: string,
  prefix: "ONB" | "OFB",
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  if ("$transaction" in client) {
    return client.$transaction(async (tx) => {
      await lockAdvisoryXact(tx, "lifecycle-case", organizationId, prefix);
      return fn(tx);
    });
  }
  await lockAdvisoryXact(client, "lifecycle-case", organizationId, prefix);
  return fn(client);
}

async function allocateLifecycleCaseNumber(
  client: Tx,
  organizationId: string,
  prefix: "ONB" | "OFB",
): Promise<string> {
  const year = new Date().getUTCFullYear();
  const count =
    prefix === "ONB"
      ? await client.employeeOnboardingCase.count({ where: { organizationId } })
      : await client.employeeOffboardingCase.count({
          where: { organizationId },
        });

  return `${prefix}-${year}-${String(count + 1).padStart(4, "0")}`;
}

/** A case's own copy of the template's tasks. */
function newCaseTasks(
  tasks: LifecycleTemplateTaskSpec[],
  input: { openedAt: Date; start: Date | null; ownerUserId: string | null },
) {
  return tasks.map((task) => {
    const anchor = {
      dueAnchor: task.dueAnchor ?? null,
      dueOffsetDays: task.dueOffsetDays ?? null,
    };
    const mandatory = task.mandatory ?? true;
    return {
      code: task.code,
      taskKey: taskKeyOf(task),
      label: task.label,
      sortOrder: task.sortOrder,
      instructions: task.instructions ?? null,
      mandatory,
      neededBy: task.neededBy ?? null,
      ownerKind: task.ownerKind ?? null,
      ownerId: task.ownerId ?? null,
      requirementKeys: task.requirementKeys?.length
        ? task.requirementKeys
        : ((task.code && CODE_REQUIREMENTS[task.code]) || []),
      dependsOn: task.dependsOn ?? [],
      needsCheck: task.needsCheck ?? false,
      waivable: task.waivable ?? true,
      ...anchor,
      assigneeUserId: task.ownerKind ? null : input.ownerUserId,
      dueAt: anchor.dueAnchor
        ? anchoredDueAt(anchor, input)
        : mandatory
          ? defaultLifecycleTaskDueAt(input.openedAt)
          : null,
    };
  });
}

function resolveOnboardingCaseType(
  priorContractCount: number,
  requested?: OnboardingCaseType | null,
): OnboardingCaseType {
  if (requested) {
    return requested;
  }
  return priorContractCount > 0 ? "CONTINUING" : "NEW_HIRE";
}

export async function openEmployeeOnboardingCase(input: {
  organizationId: string;
  employeeId: string;
  openedByUserId: string | null;
  notes?: string | null;
  caseType?: OnboardingCaseType | null;
  proposedStartDate?: Date | null;
  confirmedStartDate?: Date | null;
  ownerUserId?: string | null;
  /** A template HR chose; otherwise the one that matches. */
  templateId?: string | null;
  /** Only these tasks, in place of a template (partial onboarding). */
  tasks?: LifecycleTemplateTaskSpec[];
  client?: Tx;
}) {
  const client = dbOrDefault(input.client);

  const existing = await client.employeeOnboardingCase.findFirst({
    where: {
      employeeId: input.employeeId,
      status: { in: ["OPEN", "READY"] },
    },
    select: { id: true },
  });

  if (existing) {
    return existing;
  }

  const [employee, priorContractCount, currentContract] = await Promise.all([
    client.employee.findUnique({
      where: { id: input.employeeId },
      select: {
        workforceCategory: true,
        nisNumber: true,
        birNumber: true,
        hireDate: true,
      },
    }),
    client.employmentContract.count({
      where: { employeeId: input.employeeId },
    }),
    client.employmentContract.findFirst({
      where: {
        employeeId: input.employeeId,
        isCurrent: true,
        status: { not: "CANCELLED" },
      },
      orderBy: { startDate: "desc" },
      select: { startDate: true },
    }),
  ]);

  // SoT: contract start when present; otherwise employee.hireDate.
  const proposedStartDate =
    input.proposedStartDate ??
    currentContract?.startDate ??
    employee?.hireDate ??
    null;

  const continuingEmployee = priorContractCount > 0;
  const caseType = resolveOnboardingCaseType(
    priorContractCount,
    input.caseType,
  );
  const caseNotes = [
    input.notes?.trim() || null,
    continuingEmployee
      ? "Continuing employee: standing file documents may already be on file from a prior contract."
      : null,
  ]
    .filter(Boolean)
    .join("\n");

  const template = input.tasks
    ? { templateId: null, templateVersion: null, tasks: input.tasks }
    : await resolveTasksForOnboardingCase({
        templateId: input.templateId,
        organizationId: input.organizationId,
        caseType,
        client,
      });

  const ownerUserId = input.ownerUserId ?? input.openedByUserId;
  const openedAt = new Date();

  const opened = await withLifecycleCaseLock(
    client,
    input.organizationId,
    "ONB",
    async (tx) => {
      const raced = await tx.employeeOnboardingCase.findFirst({
        where: {
          employeeId: input.employeeId,
          status: { in: ["OPEN", "READY"] },
        },
        select: { id: true },
      });
      if (raced) {
        return { existing: raced, created: null };
      }
      const caseNumber = await allocateLifecycleCaseNumber(
        tx,
        input.organizationId,
        "ONB",
      );
      const created = await tx.employeeOnboardingCase.create({
        data: {
          organizationId: input.organizationId,
          employeeId: input.employeeId,
          caseNumber,
          caseType,
          openedByUserId: input.openedByUserId,
          ownerUserId,
          proposedStartDate,
          confirmedStartDate: input.confirmedStartDate ?? null,
          openedAt,
          notes: caseNotes || null,
          templateId: template.templateId,
          templateVersion: template.templateVersion,
          tasks: {
            create: newCaseTasks(template.tasks, {
              openedAt,
              start: input.confirmedStartDate ?? proposedStartDate,
              ownerUserId: ownerUserId ?? null,
            }),
          },
        },
        select: {
          id: true,
          tasks: { select: { id: true, code: true } },
        },
      });
      return { existing: null, created };
    },
  );

  if (opened.existing !== null) {
    return opened.existing;
  }
  const { created } = opened;

  await applyExistingFileStateToOnboardingCase({
    caseId: created.id,
    organizationId: input.organizationId,
    employeeId: input.employeeId,
    workforceCategory: employee?.workforceCategory ?? null,
    openedByUserId: input.openedByUserId,
    continuingEmployee,
    hasNis: Boolean(employee?.nisNumber?.trim()),
    hasBir: Boolean(employee?.birNumber?.trim()),
    client,
  });

  return { id: created.id };
}

/**
 * Seed checklist slots and auto-complete file tasks that are already satisfied
 * for continuing employees (ID, birth cert, etc. carry across contracts).
 * Assumption of duty stays pending — often needed for a new engagement.
 */
async function applyExistingFileStateToOnboardingCase(input: {
  caseId: string;
  organizationId: string;
  employeeId: string;
  workforceCategory: import("@/generated/prisma/client").WorkforceCategory | null;
  openedByUserId: string | null;
  continuingEmployee: boolean;
  hasNis: boolean;
  hasBir: boolean;
  client: Tx;
}) {
  const { seedChecklistFromPack } = await import(
    "@/src/modules/hr/services/employee-file-packs"
  );
  const { getEmployeeFileChecklist } = await import(
    "@/src/modules/hr/data/get-employee-file-checklist"
  );
  const { assessStandingEmployeeFileDocs } = await import(
    "@/src/modules/hr/lib/employee-file-checklist"
  );

  await seedChecklistFromPack({
    organizationId: input.organizationId,
    employeeId: input.employeeId,
    workforceCategory: input.workforceCategory,
  });

  const checklist = await getEmployeeFileChecklist(input.employeeId);
  const standing = assessStandingEmployeeFileDocs(checklist?.items ?? []);
  const completedAt = new Date();
  const actorId = input.openedByUserId;

  const seedTask = await input.client.employeeOnboardingTask.findFirst({
    where: { caseId: input.caseId, code: "SEED_FILE_CHECKLIST" },
    select: { id: true },
  });

  if (seedTask) {
    await input.client.employeeOnboardingTask.update({
      where: { id: seedTask.id },
      data: {
        status: "COMPLETED",
        completedAt,
        completedByUserId: actorId,
        notes: input.continuingEmployee
          ? "Checklist seeded; existing employee-file slots preserved."
          : "Checklist seeded from the default document pack.",
      },
    });
  }

  if (standing.standingDocsComplete) {
    const docsTask = await input.client.employeeOnboardingTask.findFirst({
      where: { caseId: input.caseId, code: "COMPLETE_REQUIRED_DOCS" },
      select: { id: true },
    });

    if (docsTask) {
      const statutoryNote =
        input.hasNis && input.hasBir
          ? " NIS and BIR are already on the employee record."
          : input.hasNis || input.hasBir
            ? ` ${input.hasNis ? "NIS" : "BIR"} is on file; confirm the other statutory number if required for payroll.`
            : " Confirm NIS/BIR on the employee record before payroll readiness.";

      await input.client.employeeOnboardingTask.update({
        where: { id: docsTask.id },
        data: {
          status: "COMPLETED",
          completedAt,
          completedByUserId: actorId,
          notes: `Standing file documents already on file from prior employment.${statutoryNote} Assumption of duty remains a separate task if a new letter is required.`,
        },
      });
    }
  } else if (standing.missingLabels.length > 0) {
    const docsTask = await input.client.employeeOnboardingTask.findFirst({
      where: { caseId: input.caseId, code: "COMPLETE_REQUIRED_DOCS" },
      select: { id: true },
    });

    if (docsTask) {
      await input.client.employeeOnboardingTask.update({
        where: { id: docsTask.id },
        data: {
          notes: `Still missing: ${standing.missingLabels.join(", ")}.`,
        },
      });
    }
  }
}

export async function openEmployeeOffboardingCase(input: {
  organizationId: string;
  employeeId: string;
  openedByUserId: string | null;
  reason?: string | null;
  reasonCode?: OffboardingCaseReason | null;
  notes?: string | null;
  noticeDate?: Date | null;
  lastWorkingDate?: Date | null;
  separationDate?: Date | null;
  /** The last day their login works. The caller has checked the account. Null = closed by hand. */
  accessEndsOn?: Date | null;
  accessFollowsLastDay?: boolean;
  /** They approve or look after something, so it has to be handed over. */
  holdsResponsibilities?: boolean;
  ownerUserId?: string | null;
  /** A template HR chose; otherwise the one that matches. */
  templateId?: string | null;
  client?: Tx;
}) {
  const client = dbOrDefault(input.client);

  const existing = await client.employeeOffboardingCase.findFirst({
    where: {
      employeeId: input.employeeId,
      status: { in: ["OPEN", "CLEARED"] },
    },
    select: { id: true },
  });

  if (existing) {
    return existing;
  }

  const template = await resolveTasksForOffboardingCase({
    templateId: input.templateId,
    organizationId: input.organizationId,
    reasonCode: input.reasonCode ?? null,
    client,
  });

  const handover: LifecycleTemplateTaskSpec[] =
    input.holdsResponsibilities &&
    !template.tasks.some((t) => t.requirementKeys?.includes("authority:handover"))
      ? [
          {
            code: null,
            taskKey: "hand_over",
            label: "Hand over what they approve and look after",
            sortOrder: Math.max(0, ...template.tasks.map((t) => t.sortOrder)) + 10,
            neededBy: "COMPLETION",
            requirementKeys: ["authority:handover"],
            dueAnchor: input.lastWorkingDate ? "START" : "OPENED",
            dueOffsetDays: input.lastWorkingDate ? 0 : 7,
          },
        ]
      : [];
  // Nobody can ask the person themself after a death, so HR has those tasks.
  const tasks = [...template.tasks, ...handover].map((task) =>
    input.reasonCode === "DEATH_IN_SERVICE" && task.ownerKind === "EMPLOYEE"
      ? { ...task, ownerKind: null, ownerId: null }
      : task,
  );
  const ownerUserId = input.ownerUserId ?? input.openedByUserId;
  const openedAt = new Date();

  return withLifecycleCaseLock(
    client,
    input.organizationId,
    "OFB",
    async (tx) => {
      const raced = await tx.employeeOffboardingCase.findFirst({
        where: {
          employeeId: input.employeeId,
          status: { in: ["OPEN", "CLEARED"] },
        },
        select: { id: true },
      });
      if (raced) {
        return raced;
      }
      const caseNumber = await allocateLifecycleCaseNumber(
        tx,
        input.organizationId,
        "OFB",
      );
      const opened = await tx.employeeOffboardingCase.create({
        data: {
          organizationId: input.organizationId,
          employeeId: input.employeeId,
          caseNumber,
          openedByUserId: input.openedByUserId,
          ownerUserId,
          reason: input.reason ?? null,
          reasonCode: input.reasonCode ?? null,
          lastWorkingDate: input.lastWorkingDate ?? null,
          separationDate: input.separationDate ?? null,
          noticeDate: input.noticeDate ?? null,
          ...(input.accessEndsOn
            ? {
                accessEndsOn: input.accessEndsOn,
                accessFollowsLastDay: input.accessFollowsLastDay ?? false,
                accessSetByUserId: input.openedByUserId,
                accessSetAt: openedAt,
              }
            : {}),
          openedAt,
          notes: input.notes ?? null,
          templateId: template.templateId,
          templateVersion: template.templateVersion,
          tasks: {
            create: newCaseTasks(tasks, {
              openedAt,
              start: input.lastWorkingDate ?? null,
              ownerUserId: ownerUserId ?? null,
            }),
          },
        },
        select: { id: true },
      });
      // What they hold now is kept as the starting list.
      await recomputeCase(tx, "offboarding", opened.id);
      return opened;
    },
  );
}

/**
 * Completes a task. Returns null, changing nothing, when the task is already
 * settled or its case is closed.
 */
export async function completeOnboardingTask(input: {
  taskId: string;
  /** Null when the system did it. */
  completedByUserId: string | null;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
  notes?: string | null;
}) {
  const found = await prisma.employeeOnboardingTask.findUnique({
    where: { id: input.taskId },
    select: { caseId: true },
  });
  if (!found) return null;

  const task = await prisma.$transaction(async (tx) => {
    await lockCase(tx, found.caseId);
    const now = new Date();
    const claimed = await tx.employeeOnboardingTask.updateMany({
      where: {
        id: input.taskId,
        status: { in: [...OPEN_TASK_STATUSES] },
        case: { status: { in: ["OPEN", "READY"] } },
      },
      data: {
        status: "COMPLETED",
        completedAt: now,
        completedByUserId: input.completedByUserId,
        relatedEntityType: input.relatedEntityType ?? null,
        relatedEntityId: input.relatedEntityId ?? null,
        notes: input.notes ?? null,
      },
    });
    if (claimed.count !== 1) return null;

    const done = await tx.employeeOnboardingTask.findUniqueOrThrow({
      where: { id: input.taskId },
      select: {
        code: true,
        label: true,
        caseId: true,
        case: {
          select: {
            employeeId: true,
            organizationId: true,
            employee: { select: { workforceCategory: true } },
          },
        },
      },
    });

    const status = await recomputeCase(tx, "onboarding", done.caseId);
    await auditTask(tx, "onboarding", {
      actor: input.completedByUserId
        ? { userId: input.completedByUserId, employeeId: null, organizationId: done.case.organizationId }
        : null,
      organizationId: done.case.organizationId,
      taskId: input.taskId,
      action: "COMPLETE",
      description: `Completed "${done.label}".`,
      after: { code: done.code, caseId: done.caseId, caseStatus: status },
    });
    return done;
  });

  if (task?.code === "SEED_FILE_CHECKLIST") {
    const { seedChecklistFromPack } = await import(
      "@/src/modules/hr/services/employee-file-packs"
    );
    await seedChecklistFromPack({
      organizationId: task.case.organizationId,
      employeeId: task.case.employeeId,
      workforceCategory: task.case.employee.workforceCategory,
    });
  }

  return task;
}

/** Why this account may not be switched off, or null when it may. */
export type AccountChangeCheck = (
  user: { id: string; email: string | null },
  tx: Prisma.TransactionClient,
) => Promise<string | null>;

export class AccessRevocationDenied extends Error {}

/**
 * Completes a task. Returns null, changing nothing, when the task is already
 * settled or its case is closed. REVOKE_ACCESS needs `checkAccountChange`, so
 * offboarding cannot switch off an account the Access page would protect;
 * a refusal throws AccessRevocationDenied and rolls everything back.
 */
export async function completeOffboardingTask(input: {
  taskId: string;
  /** Null when the system did it. */
  completedByUserId: string | null;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
  notes?: string | null;
  checkAccountChange?: AccountChangeCheck;
}) {
  const found = await prisma.employeeOffboardingTask.findUnique({
    where: { id: input.taskId },
    select: { caseId: true },
  });
  if (!found) return null;

  return prisma.$transaction(async (tx) => {
    await lockCase(tx, found.caseId);
    const now = new Date();
    const claimed = await tx.employeeOffboardingTask.updateMany({
      where: {
        id: input.taskId,
        status: { in: [...OPEN_TASK_STATUSES] },
        case: { status: { in: ["OPEN", "CLEARED"] } },
      },
      data: {
        status: "COMPLETED",
        completedAt: now,
        completedByUserId: input.completedByUserId,
        relatedEntityType: input.relatedEntityType ?? null,
        relatedEntityId: input.relatedEntityId ?? null,
        notes: input.notes ?? null,
      },
    });
    if (claimed.count !== 1) return null;

    const task = await tx.employeeOffboardingTask.findUniqueOrThrow({
      where: { id: input.taskId },
      select: {
        code: true,
        label: true,
        caseId: true,
        case: {
          select: {
            employeeId: true,
            organizationId: true,
          },
        },
      },
    });

    if (task.code === "FREEZE_EMPLOYEE_FILE") {
      await tx.employee.update({
        where: { id: task.case.employeeId },
        data: { fileFrozenAt: now },
      });
    }

    let revokedUserId: string | null = null;
    if (task.code === "REVOKE_ACCESS") {
      const user = await tx.user.findFirst({
        where: {
          employeeId: task.case.employeeId,
          organizationId: task.case.organizationId,
        },
        select: { id: true, email: true },
      });
      if (user) {
        const denied = input.checkAccountChange
          ? await input.checkAccountChange(user, tx)
          : "This account's protection could not be checked.";
        if (denied) throw new AccessRevocationDenied(denied);
      }
      revokedUserId = await closeLogin(tx, {
        caseId: task.caseId,
        organizationId: task.case.organizationId,
        employeeId: task.case.employeeId,
      });
    }

    const status = await recomputeCase(tx, "offboarding", task.caseId);
    await auditTask(tx, "offboarding", {
      actor: input.completedByUserId
        ? { userId: input.completedByUserId, employeeId: null, organizationId: task.case.organizationId }
        : null,
      organizationId: task.case.organizationId,
      taskId: input.taskId,
      action: "COMPLETE",
      description: `Completed "${task.label}".`,
      after: {
        code: task.code,
        caseId: task.caseId,
        caseStatus: status,
        ...(revokedUserId ? { revokedUserId } : {}),
      },
    });
    return task;
  });
}

export async function getEmployeeLifecycleCases(employeeId: string) {
  const [onboarding, offboarding] = await Promise.all([
    prisma.employeeOnboardingCase.findMany({
      where: { employeeId },
      orderBy: { openedAt: "desc" },
      include: {
        tasks: {
          orderBy: { sortOrder: "asc" },
          include: {
            assignee: {
              select: { id: true, firstName: true, lastName: true },
            },
          },
        },
      },
    }),
    prisma.employeeOffboardingCase.findMany({
      where: { employeeId },
      orderBy: { openedAt: "desc" },
      include: {
        tasks: {
          orderBy: { sortOrder: "asc" },
          include: {
            assignee: {
              select: { id: true, firstName: true, lastName: true },
            },
          },
        },
      },
    }),
  ]);

  return { onboarding, offboarding };
}

/**
 * Cancel an open/ready onboarding case started in error.
 * Does not delete historical completed tasks; marks remaining pending work skipped.
 */
export async function cancelEmployeeOnboardingCase(input: {
  caseId: string;
  organizationId: string;
  cancelledByUserId: string;
  notes?: string | null;
}) {
  const existing = await prisma.employeeOnboardingCase.findFirst({
    where: { id: input.caseId, organizationId: input.organizationId },
    select: {
      id: true,
      status: true,
      employeeId: true,
    },
  });

  if (!existing) {
    throw new Error("ONBOARDING_CASE_NOT_FOUND");
  }

  if (existing.status === "COMPLETED" || existing.status === "CANCELLED") {
    throw new Error("ONBOARDING_CASE_NOT_CANCELLABLE");
  }

  await prisma.$transaction(async (transaction) => {
    await lockCase(transaction, input.caseId);
    const stillOpen = await transaction.employeeOnboardingCase.count({
      where: { id: input.caseId, status: { in: ["OPEN", "READY"] } },
    });
    if (stillOpen !== 1) {
      throw new Error("ONBOARDING_CASE_NOT_CANCELLABLE");
    }
    await transaction.employeeOnboardingTask.updateMany({
      where: {
        caseId: input.caseId,
        status: { in: ["PENDING", "IN_PROGRESS", "BLOCKED"] },
      },
      data: {
        status: "SKIPPED",
        completedAt: new Date(),
        completedByUserId: input.cancelledByUserId,
        notes: input.notes ?? "Skipped because onboarding was cancelled.",
      },
    });

    await transaction.employeeOnboardingCase.update({
      where: { id: input.caseId },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
        cancelledReason: input.notes ?? "Cancelled.",
        ...(input.notes ? { notes: input.notes } : {}),
      },
    });
  });

  return { employeeId: existing.employeeId };
}

/**
 * Cancel an open/cleared offboarding case started in error.
 * Clears file freeze if the freeze task had already been completed.
 * Does not automatically re-enable a revoked user account.
 */
export async function cancelEmployeeOffboardingCase(input: {
  caseId: string;
  organizationId: string;
  cancelledByUserId: string;
  notes?: string | null;
}) {
  const existing = await prisma.employeeOffboardingCase.findFirst({
    where: { id: input.caseId, organizationId: input.organizationId },
    select: {
      id: true,
      status: true,
      employeeId: true,
      accessClosedAt: true,
      tasks: {
        select: {
          code: true,
          status: true,
        },
      },
    },
  });

  if (!existing) {
    throw new Error("OFFBOARDING_CASE_NOT_FOUND");
  }

  if (existing.status === "COMPLETED" || existing.status === "CANCELLED") {
    throw new Error("OFFBOARDING_CASE_NOT_CANCELLABLE");
  }

  const freezeDone = existing.tasks.some(
    (task) =>
      task.code === "FREEZE_EMPLOYEE_FILE" && task.status === "COMPLETED",
  );
  // The closing day goes with the case. A login already closed stays closed.
  const accessRevoked =
    existing.accessClosedAt != null ||
    existing.tasks.some(
      (task) => task.code === "REVOKE_ACCESS" && task.status === "COMPLETED",
    );

  await prisma.$transaction(async (transaction) => {
    await lockCase(transaction, input.caseId);
    const stillOpen = await transaction.employeeOffboardingCase.count({
      where: { id: input.caseId, status: { in: ["OPEN", "CLEARED"] } },
    });
    if (stillOpen !== 1) {
      throw new Error("OFFBOARDING_CASE_NOT_CANCELLABLE");
    }
    await transaction.employeeOffboardingTask.updateMany({
      where: {
        caseId: input.caseId,
        status: { in: ["PENDING", "IN_PROGRESS", "BLOCKED"] },
      },
      data: {
        status: "SKIPPED",
        completedAt: new Date(),
        completedByUserId: input.cancelledByUserId,
        notes: input.notes ?? "Skipped because offboarding was cancelled.",
      },
    });

    await transaction.employeeOffboardingCase.update({
      where: { id: input.caseId },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
        cancelledReason: input.notes ?? "Cancelled.",
        ...(input.notes ? { notes: input.notes } : {}),
      },
    });

    if (freezeDone) {
      await transaction.employee.update({
        where: { id: existing.employeeId },
        data: { fileFrozenAt: null },
      });
    }
  });

  return {
    employeeId: existing.employeeId,
    accessRevoked,
    fileUnfrozen: freezeDone,
  };
}

export type OrgLifecycleQueueItem = {
  kind: "onboarding" | "offboarding";
  caseId: string;
  caseNumber: string | null;
  status: string;
  caseTypeOrReason: string | null;
  progressPercent: number;
  atRisk: boolean;
  openedAt: Date;
  employeeId: string;
  employeeNumber: string;
  employeeName: string;
  ownerName: string | null;
};

export async function getOrgLifecycleQueue(
  organizationId: string,
  limit = 50,
): Promise<OrgLifecycleQueueItem[]> {
  const [onboarding, offboarding] = await Promise.all([
    prisma.employeeOnboardingCase.findMany({
      where: {
        organizationId,
        status: { in: ["OPEN", "READY"] },
        // Board members have no onboarding/offboarding (payroll-only).
        employee: staffOnlyEmployeeWhere(),
      },
      orderBy: { openedAt: "asc" },
      take: limit,
      select: {
        id: true,
        caseNumber: true,
        caseType: true,
        status: true,
        openedAt: true,
        employee: {
          select: {
            id: true,
            employeeNumber: true,
            firstName: true,
            lastName: true,
            preferredName: true,
          },
        },
        owner: {
          select: { firstName: true, lastName: true },
        },
        tasks: { select: { status: true, dueAt: true, mandatory: true } },
      },
    }),
    prisma.employeeOffboardingCase.findMany({
      where: {
        organizationId,
        status: { in: ["OPEN", "CLEARED"] },
        employee: staffOnlyEmployeeWhere(),
      },
      orderBy: { openedAt: "asc" },
      take: limit,
      select: {
        id: true,
        caseNumber: true,
        reasonCode: true,
        reason: true,
        status: true,
        openedAt: true,
        employee: {
          select: {
            id: true,
            employeeNumber: true,
            firstName: true,
            lastName: true,
            preferredName: true,
          },
        },
        owner: {
          select: { firstName: true, lastName: true },
        },
        tasks: { select: { status: true, dueAt: true, mandatory: true } },
      },
    }),
  ]);

  const now = new Date();
  const items: OrgLifecycleQueueItem[] = [
    ...onboarding.map((row) => ({
      kind: "onboarding" as const,
      caseId: row.id,
      caseNumber: row.caseNumber,
      status: row.status,
      caseTypeOrReason: row.caseType,
      progressPercent: lifecycleTaskProgress(row.tasks),
      atRisk: isLifecycleCaseAtRisk(row.tasks, now),
      openedAt: row.openedAt,
      employeeId: row.employee.id,
      employeeNumber: row.employee.employeeNumber,
      employeeName:
        `${row.employee.preferredName ?? row.employee.firstName} ${row.employee.lastName}`.trim(),
      ownerName: row.owner
        ? `${row.owner.firstName} ${row.owner.lastName}`.trim()
        : null,
    })),
    ...offboarding.map((row) => ({
      kind: "offboarding" as const,
      caseId: row.id,
      caseNumber: row.caseNumber,
      status: row.status,
      caseTypeOrReason: row.reasonCode ?? row.reason,
      progressPercent: lifecycleTaskProgress(row.tasks),
      atRisk: isLifecycleCaseAtRisk(row.tasks, now),
      openedAt: row.openedAt,
      employeeId: row.employee.id,
      employeeNumber: row.employee.employeeNumber,
      employeeName:
        `${row.employee.preferredName ?? row.employee.firstName} ${row.employee.lastName}`.trim(),
      ownerName: row.owner
        ? `${row.owner.firstName} ${row.owner.lastName}`.trim()
        : null,
    })),
  ];

  items.sort((a, b) => a.openedAt.getTime() - b.openedAt.getTime());
  return items.slice(0, limit);
}

type LifecycleTaskKind = "onboarding" | "offboarding";

async function findLifecycleTaskForEmployee(
  kind: LifecycleTaskKind,
  taskId: string,
  employeeId: string,
  organizationId: string,
) {
  if (kind === "onboarding") {
    return prisma.employeeOnboardingTask.findFirst({
      where: {
        id: taskId,
        case: { employeeId, organizationId, status: { in: ["OPEN", "READY"] } },
      },
      select: { id: true, status: true },
    });
  }

  return prisma.employeeOffboardingTask.findFirst({
    where: {
      id: taskId,
      case: { employeeId, organizationId, status: { in: ["OPEN", "CLEARED"] } },
    },
    select: { id: true, status: true },
  });
}

export async function assignLifecycleTask(input: {
  kind: LifecycleTaskKind;
  taskId: string;
  employeeId: string;
  organizationId: string;
  assigneeUserId: string | null;
}) {
  const existing = await findLifecycleTaskForEmployee(
    input.kind,
    input.taskId,
    input.employeeId,
    input.organizationId,
  );
  if (!existing) {
    throw new Error("LIFECYCLE_TASK_NOT_FOUND");
  }

  if (input.assigneeUserId) {
    const user = await prisma.user.findFirst({
      where: {
        id: input.assigneeUserId,
        organizationId: input.organizationId,
      },
      select: { id: true, isActive: true },
    });
    if (!user?.isActive) {
      throw new Error("LIFECYCLE_ASSIGNEE_INVALID");
    }
  }

  const data = { assigneeUserId: input.assigneeUserId };
  if (input.kind === "onboarding") {
    return prisma.employeeOnboardingTask.update({
      where: { id: input.taskId },
      data,
      select: { id: true, assigneeUserId: true },
    });
  }

  return prisma.employeeOffboardingTask.update({
    where: { id: input.taskId },
    data,
    select: { id: true, assigneeUserId: true },
  });
}

export async function setLifecycleTaskDueAt(input: {
  kind: LifecycleTaskKind;
  taskId: string;
  employeeId: string;
  organizationId: string;
  dueAt: Date | null;
}) {
  const existing = await findLifecycleTaskForEmployee(
    input.kind,
    input.taskId,
    input.employeeId,
    input.organizationId,
  );
  if (!existing) {
    throw new Error("LIFECYCLE_TASK_NOT_FOUND");
  }

  // A date set by hand no longer follows the case's own date.
  const data = { dueAt: input.dueAt, dueAnchor: null, dueOffsetDays: null };
  if (input.kind === "onboarding") {
    return prisma.employeeOnboardingTask.update({
      where: { id: input.taskId },
      data,
      select: { id: true, dueAt: true },
    });
  }

  return prisma.employeeOffboardingTask.update({
    where: { id: input.taskId },
    data,
    select: { id: true, dueAt: true },
  });
}

export async function blockLifecycleTask(input: {
  kind: LifecycleTaskKind;
  taskId: string;
  employeeId: string;
  organizationId: string;
  reason: string;
}) {
  const reason = input.reason.trim();
  if (!reason) {
    throw new Error("LIFECYCLE_BLOCK_REASON_REQUIRED");
  }

  const existing = await findLifecycleTaskForEmployee(
    input.kind,
    input.taskId,
    input.employeeId,
    input.organizationId,
  );
  if (!existing) {
    throw new Error("LIFECYCLE_TASK_NOT_FOUND");
  }

  if (
    existing.status === "COMPLETED" ||
    existing.status === "SKIPPED"
  ) {
    throw new Error("LIFECYCLE_TASK_NOT_BLOCKABLE");
  }

  const data = {
    status: "BLOCKED" as const,
    notes: reason,
  };

  if (input.kind === "onboarding") {
    return prisma.employeeOnboardingTask.update({
      where: { id: input.taskId },
      data,
      select: { id: true, status: true, notes: true },
    });
  }

  return prisma.employeeOffboardingTask.update({
    where: { id: input.taskId },
    data,
    select: { id: true, status: true, notes: true },
  });
}

