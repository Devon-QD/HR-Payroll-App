"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { todayIsoDate } from "@/src/lib/today";
import { isOutstanding } from "@/src/modules/assets/lib/exit-assets";
import { readExitAssets } from "@/src/modules/assets/services/exit-assets";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { isExitReason } from "@/src/modules/hr/lib/exit-reasons";
import { countHandover } from "@/src/modules/hr/services/exit-handover";
import { findLogin, loginProblem } from "@/src/modules/hr/services/exit-login";
import {
  AccessRevocationDenied,
  assignLifecycleTask,
  blockLifecycleTask,
  completeOffboardingTask,
  completeOnboardingTask,
  cancelEmployeeOffboardingCase,
  cancelEmployeeOnboardingCase,
  openEmployeeOffboardingCase,
  openEmployeeOnboardingCase,
  setLifecycleTaskDueAt,
} from "@/src/modules/hr/services/employee-lifecycle-cases";
import { beforeManualCompletion, reconcileCase } from "@/src/modules/hr/services/lifecycle-tasks";
import { isBoardMember } from "@/src/modules/hr/lib/staff-only";
import { BOARD_NOT_HR_MANAGED_MESSAGE } from "@/src/modules/hr/lib/hr-managed-workforce";

export type LifecycleActionState = {
  status: "idle" | "error" | "success";
  message: string;
};

const TASK_NOT_OPEN_MESSAGE =
  "This task is already settled, or its case is closed. Refresh the page to see where it stands.";

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

const TEMPLATE_GONE: LifecycleActionState = {
  status: "error",
  message: "That template is no longer in use. Choose another.",
};
const templateGone = (error: unknown) =>
  error instanceof Error && error.message === "LIFECYCLE_TEMPLATE_NOT_FOUND";

/** Some of it may already be in place, for example an active contract. */
async function settleWhatIsDone(kind: "onboarding" | "offboarding", caseId: string) {
  try {
    await reconcileCase(kind, caseId);
  } catch (error) {
    // The case is open; the scheduled pass tries again.
    console.error("[lifecycle] new case not brought up to date yet:", error);
  }
}

function revalidateEmployeeLifecycle(employeeId: string) {
  revalidatePath(`/people/employees/${employeeId}`);
  revalidatePath(`/people/employees/${employeeId}/lifecycle`);
  revalidatePath("/people/lifecycle");
}

export async function startEmployeeOnboarding(
  _prev: LifecycleActionState,
  formData: FormData,
): Promise<LifecycleActionState> {
  const actor = await requireActor("people.manage");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const employeeId = textValue(formData, "employeeId");
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, organizationId: await requireSessionOrganizationId() },
    select: {
      id: true,
      organizationId: true,
      hireDate: true,
      workforceCategory: true,
      contracts: {
        where: { isCurrent: true, status: { not: "CANCELLED" } },
        orderBy: { startDate: "desc" },
        take: 1,
        select: { startDate: true },
      },
    },
  });

  if (!employee) {
    return { status: "error", message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };
  }

  if (isBoardMember(employee.workforceCategory)) {
    return { status: "error", message: BOARD_NOT_HR_MANAGED_MESSAGE };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const proposedStartRaw = textValue(formData, "proposedStartDate");
  const caseTypeRaw = textValue(formData, "caseType");
  const contractStart = employee.contracts[0]?.startDate ?? null;
  let opened: { id: string };
  try {
    opened = await openEmployeeOnboardingCase({
    templateId: textValue(formData, "templateId") || null,
    organizationId: employee.organizationId,
    employeeId,
    openedByUserId: actor.actor.userId,
    notes: textValue(formData, "notes") || null,
    caseType:
      caseTypeRaw === "NEW_HIRE" ||
      caseTypeRaw === "REHIRE" ||
      caseTypeRaw === "CONTRACTOR" ||
      caseTypeRaw === "CONTINUING"
        ? caseTypeRaw
        : null,
    // Prefer submitted date; otherwise contract start / hireDate (service also defaults).
    proposedStartDate: proposedStartRaw
      ? new Date(`${proposedStartRaw}T00:00:00.000Z`)
      : (contractStart ?? employee.hireDate),
    });
  } catch (error) {
    if (templateGone(error)) return TEMPLATE_GONE;
    throw error;
  }

  await prisma.auditEvent.create({
    data: {
      userId: actor.actor.userId,
      moduleKey: "hr",
      action: "CREATE",
      entityType: "EmployeeOnboardingCase",
      entityId: opened.id,
      description: "Opened employee onboarding case.",
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
      clientHostName: metadata.clientHostName,
    },
  });

  await settleWhatIsDone("onboarding", opened.id);
  revalidateEmployeeLifecycle(employeeId);
  return { status: "success", message: "Onboarding case opened." };
}

export async function startEmployeeOffboarding(
  _prev: LifecycleActionState,
  formData: FormData,
): Promise<LifecycleActionState> {
  const actor = await requireActor("people.manage");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const employeeId = textValue(formData, "employeeId");
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, organizationId: await requireSessionOrganizationId() },
    select: { id: true, organizationId: true, workforceCategory: true },
  });

  if (!employee) {
    return { status: "error", message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };
  }

  if (isBoardMember(employee.workforceCategory)) {
    return { status: "error", message: BOARD_NOT_HR_MANAGED_MESSAGE };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const reasonCodeRaw = textValue(formData, "reasonCode");
  const reasonCode = isExitReason(reasonCodeRaw) ? reasonCodeRaw : null;

  const dates: Record<string, Date | null> = {};
  for (const key of ["noticeDate", "lastWorkingDate", "separationDate", "accessEndsOn"]) {
    const raw = textValue(formData, key);
    if (raw && (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(raw)))) {
      return { status: "error", message: "Check the dates." };
    }
    dates[key] = raw ? new Date(`${raw}T00:00:00.000Z`) : null;
  }
  const { noticeDate, lastWorkingDate, separationDate } = dates;
  if (noticeDate && lastWorkingDate && lastWorkingDate < noticeDate) {
    return { status: "error", message: "The last working day can't be before notice was given." };
  }

  // LAST_DAY, DAY, or by hand.
  const loginChoice = textValue(formData, "loginCloses");
  let accessEndsOn: Date | null = null;
  if (loginChoice === "LAST_DAY" || loginChoice === "DAY") {
    const login = await findLogin(prisma, { organizationId: employee.organizationId, employeeId });
    if (login?.isActive) {
      accessEndsOn = loginChoice === "LAST_DAY" ? lastWorkingDate : dates.accessEndsOn;
      if (!accessEndsOn) {
        return {
          status: "error",
          message:
            loginChoice === "LAST_DAY"
              ? "Enter their last working day, or choose another time for their login to close."
              : "Choose the day their login closes.",
        };
      }
      if (loginChoice === "DAY" && accessEndsOn.toISOString().slice(0, 10) < todayIsoDate()) {
        return { status: "error", message: "Their login can't close on a day that has passed." };
      }
      const problem = await loginProblem(actor.actor.userId, login, prisma);
      if (problem) {
        return { status: "error", message: `${problem} Choose to close their login by hand.` };
      }
    }
  }

  const alreadyOpen = await prisma.employeeOffboardingCase.count({
    where: { employeeId, status: { in: ["OPEN", "CLEARED"] } },
  });
  if (alreadyOpen > 0) {
    return { status: "error", message: "An exit is already open for this person." };
  }
  const toHandOver = await countHandover(employee.organizationId, employeeId);

  let opened: { id: string };
  try {
    opened = await openEmployeeOffboardingCase({
      templateId: textValue(formData, "templateId") || null,
      organizationId: employee.organizationId,
      employeeId,
      openedByUserId: actor.actor.userId,
      reason: textValue(formData, "reason") || null,
      reasonCode,
      notes: textValue(formData, "notes") || null,
      noticeDate,
      lastWorkingDate,
      separationDate,
      accessEndsOn,
      accessFollowsLastDay: loginChoice === "LAST_DAY",
      holdsResponsibilities: toHandOver > 0,
    });
  } catch (error) {
    if (templateGone(error)) return TEMPLATE_GONE;
    throw error;
  }

  await prisma.auditEvent.create({
    data: {
      userId: actor.actor.userId,
      moduleKey: "hr",
      action: "CREATE",
      entityType: "EmployeeOffboardingCase",
      entityId: opened.id,
      description: "Opened employee offboarding case.",
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
      clientHostName: metadata.clientHostName,
    },
  });

  await settleWhatIsDone("offboarding", opened.id);
  revalidateEmployeeLifecycle(employeeId);
  return { status: "success", message: "Offboarding case opened." };
}

export async function markOnboardingTaskComplete(
  _prev: LifecycleActionState,
  formData: FormData,
): Promise<LifecycleActionState> {
  const actor = await requireActor("people.manage");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const taskId = textValue(formData, "taskId");
  const employeeId = textValue(formData, "employeeId");

  const task = await prisma.employeeOnboardingTask.findFirst({
    where: {
      id: taskId,
      case: { organizationId: await requireSessionOrganizationId() },
    },
    select: {
      id: true,
      code: true,
      case: {
        select: {
          employeeId: true,
        },
      },
    },
  });

  if (!task || task.case.employeeId !== employeeId) {
    return { status: "error", message: "We couldn't find this joining task. It may have been deleted — refresh the page." };
  }

  const manual = await beforeManualCompletion(
    "onboarding",
    {
      userId: actor.actor.userId,
      employeeId: actor.actor.employeeId,
      organizationId: await requireSessionOrganizationId(),
      audit: await getAuditRequestMetadata(formData),
    },
    taskId,
    textValue(formData, "notes") || null,
  );
  if (manual.next === "STOP") {
    if (manual.result.ok) revalidateEmployeeLifecycle(employeeId);
    return {
      status: manual.result.ok ? "success" : "error",
      message: manual.result.message,
    };
  }

  if (task.code === "CREATE_DRAFT_CONTRACT") {
    const draft = await prisma.employmentContract.findFirst({
      where: {
        employeeId,
        status: {
          in: ["DRAFT", "PENDING_APPROVAL", "APPROVED", "AWAITING_SIGNATURE"],
        },
      },
      select: { id: true },
    });

    if (!draft) {
      return {
        status: "error",
        message:
          "Create a draft contract first (or submit one for approval), then mark this done.",
      };
    }
  }

  if (task.code === "ACTIVATE_CONTRACT") {
    const active = await prisma.employmentContract.findFirst({
      where: {
        employeeId,
        isCurrent: true,
        status: "ACTIVE",
      },
      select: { id: true },
    });

    if (!active) {
      return {
        status: "error",
        message:
          "Activate an employment contract on the contract page before marking this done.",
      };
    }
  }

  if (task.code === "PAYROLL_READINESS") {
    const { payrollProblems } = await import(
      "@/src/modules/payroll/data/payroll-lifecycle-facts"
    );
    const problems = await payrollProblems(employeeId);

    if (problems.length > 0) {
      return {
        status: "error",
        message: `Payroll is not ready yet: ${problems.slice(0, 3).join(" ")}`,
      };
    }
  }

  if (task.code === "COMPLETE_REQUIRED_DOCS") {
    const { getEmployeeFileChecklist } = await import(
      "@/src/modules/hr/data/get-employee-file-checklist"
    );
    const { assessStandingEmployeeFileDocs } = await import(
      "@/src/modules/hr/lib/employee-file-checklist"
    );
    const checklist = await getEmployeeFileChecklist(employeeId);
    const standing = assessStandingEmployeeFileDocs(checklist?.items ?? []);

    if (!standing.standingDocsComplete) {
      return {
        status: "error",
        message: `Standing file documents still missing: ${standing.missingLabels.join(", ") || "required items"}.`,
      };
    }
  }

  const completed = await completeOnboardingTask({
    taskId,
    completedByUserId: actor.actor.userId,
    notes: textValue(formData, "notes") || null,
  });
  if (!completed) {
    return { status: "error", message: TASK_NOT_OPEN_MESSAGE };
  }

  revalidateEmployeeLifecycle(employeeId);
  return { status: "success", message: "Onboarding task completed." };
}

export async function markOffboardingTaskComplete(
  _prev: LifecycleActionState,
  formData: FormData,
): Promise<LifecycleActionState> {
  const actor = await requireActor("people.manage");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const taskId = textValue(formData, "taskId");
  const employeeId = textValue(formData, "employeeId");
  const notes = textValue(formData, "notes");

  const task = await prisma.employeeOffboardingTask.findFirst({
    where: {
      id: taskId,
      case: { organizationId: await requireSessionOrganizationId() },
    },
    select: {
      id: true,
      code: true,
      case: {
        select: {
          id: true,
          organizationId: true,
          openedAt: true,
          employeeId: true,
          tasks: { select: { code: true, status: true } },
        },
      },
    },
  });

  if (!task || task.case.employeeId !== employeeId) {
    return { status: "error", message: "We couldn't find this leaving task. It may have been deleted — refresh the page." };
  }

  const manual = await beforeManualCompletion(
    "offboarding",
    {
      userId: actor.actor.userId,
      employeeId: actor.actor.employeeId,
      organizationId: await requireSessionOrganizationId(),
      audit: await getAuditRequestMetadata(formData),
    },
    taskId,
    textValue(formData, "notes") || null,
  );
  if (manual.next === "STOP") {
    if (manual.result.ok) revalidateEmployeeLifecycle(employeeId);
    return {
      status: manual.result.ok ? "success" : "error",
      message: manual.result.message,
    };
  }

  if (task.code === "CLOSE_CONTRACT") {
    const stillActive = await prisma.employmentContract.findFirst({
      where: {
        employeeId,
        isCurrent: true,
        status: "ACTIVE",
      },
      select: { id: true },
    });

    if (stillActive) {
      return {
        status: "error",
        message:
          "Close or expire the current active contract before marking this done.",
      };
    }
  }

  if (task.code === "FINAL_PAY_CHECK") {
    const contractClosed = task.case.tasks.some(
      (row) =>
        row.code === "CLOSE_CONTRACT" &&
        (row.status === "COMPLETED" || row.status === "SKIPPED"),
    );
    const stillActive = await prisma.employmentContract.findFirst({
      where: {
        employeeId,
        isCurrent: true,
        status: "ACTIVE",
      },
      select: { id: true },
    });

    if (!contractClosed && stillActive) {
      return {
        status: "error",
        message:
          "Close the employment contract (or mark Close contract done) before confirming final pay.",
      };
    }

    if (!notes) {
      return {
        status: "error",
        message:
          "Add a confirmation note (e.g. final pay run reference or “no further pay due”) before marking final pay checked.",
      };
    }
  }

  if (task.code === "RETURN_ASSETS") {
    const open = (await readExitAssets(prisma, task.case)).filter((item) =>
      isOutstanding(item.state),
    );
    if (open.length > 0) {
      return {
        status: "error",
        message: `Not yet: ${open.map((item) => item.assetNumber).join(", ")}. Return each item, or allow an exception for it, under Equipment.`,
      };
    }
  }

  try {
    const completed = await completeOffboardingTask({
      taskId,
      completedByUserId: actor.actor.userId,
      notes: notes || null,
      // The same protections as the Access page.
      checkAccountChange: (user, tx) =>
        loginProblem(actor.actor.userId, user, tx),
    });
    if (!completed) {
      return { status: "error", message: TASK_NOT_OPEN_MESSAGE };
    }
  } catch (error) {
    if (error instanceof AccessRevocationDenied) {
      return { status: "error", message: error.message };
    }
    throw error;
  }

  revalidateEmployeeLifecycle(employeeId);
  revalidatePath(`/people/employees/${employeeId}/assets`);
  return { status: "success", message: "Offboarding task completed." };
}

export async function cancelEmployeeOnboarding(
  _prev: LifecycleActionState,
  formData: FormData,
): Promise<LifecycleActionState> {
  const actor = await requireActor("people.manage");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const caseId = textValue(formData, "caseId");
  const employeeId = textValue(formData, "employeeId");
  const notes = textValue(formData, "notes") || "Cancelled — started in error.";
  const metadata = await getAuditRequestMetadata(formData);

  try {
    const result = await cancelEmployeeOnboardingCase({
      caseId,
      organizationId: await requireSessionOrganizationId(),
      cancelledByUserId: actor.actor.userId,
      notes,
    });

    await prisma.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        moduleKey: "hr",
        action: "CANCEL",
        entityType: "EmployeeOnboardingCase",
        entityId: caseId,
        description: "Cancelled employee onboarding case.",
        newValues: { notes },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });

    revalidateEmployeeLifecycle(result.employeeId || employeeId);
    return {
      status: "success",
      message: "Onboarding cancelled. You can start again if needed.",
    };
  } catch (error) {
    const message =
      error instanceof Error && error.message === "ONBOARDING_CASE_NOT_CANCELLABLE"
        ? "This onboarding case is already completed or cancelled."
        : "Joining couldn't be cancelled. Please try again.";
    return { status: "error", message };
  }
}

export async function cancelEmployeeOffboarding(
  _prev: LifecycleActionState,
  formData: FormData,
): Promise<LifecycleActionState> {
  const actor = await requireActor("people.manage");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const caseId = textValue(formData, "caseId");
  const employeeId = textValue(formData, "employeeId");
  const notes = textValue(formData, "notes") || "Cancelled — started in error.";
  const metadata = await getAuditRequestMetadata(formData);

  try {
    const result = await cancelEmployeeOffboardingCase({
      caseId,
      organizationId: await requireSessionOrganizationId(),
      cancelledByUserId: actor.actor.userId,
      notes,
    });

    await prisma.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        moduleKey: "hr",
        action: "CANCEL",
        entityType: "EmployeeOffboardingCase",
        entityId: caseId,
        description: "Cancelled employee offboarding case.",
        newValues: {
          notes,
          fileUnfrozen: result.fileUnfrozen,
          accessRevoked: result.accessRevoked,
        },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });

    revalidateEmployeeLifecycle(result.employeeId || employeeId);

    if (result.accessRevoked) {
      return {
        status: "success",
        message:
          "Offboarding cancelled and file unfrozen if needed. Re-enable the user account in Access if it was already revoked.",
      };
    }

    return {
      status: "success",
      message: result.fileUnfrozen
        ? "Offboarding cancelled and employee file unfrozen."
        : "Offboarding cancelled. You can start again if needed.",
    };
  } catch (error) {
    const message =
      error instanceof Error &&
      error.message === "OFFBOARDING_CASE_NOT_CANCELLABLE"
        ? "This offboarding case is already completed or cancelled."
        : "Leaving couldn't be cancelled. Please try again.";
    return { status: "error", message };
  }
}

function parseLifecycleKind(
  raw: string,
): "onboarding" | "offboarding" | null {
  if (raw === "onboarding" || raw === "offboarding") {
    return raw;
  }
  return null;
}

export async function assignEmployeeLifecycleTask(
  _prev: LifecycleActionState,
  formData: FormData,
): Promise<LifecycleActionState> {
  const actor = await requireActor("people.manage");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const kind = parseLifecycleKind(textValue(formData, "kind"));
  const taskId = textValue(formData, "taskId");
  const employeeId = textValue(formData, "employeeId");
  const assigneeRaw = textValue(formData, "assigneeUserId");
  const assigneeUserId =
    assigneeRaw === "" || assigneeRaw === "me"
      ? actor.actor.userId
      : assigneeRaw === "clear"
        ? null
        : assigneeRaw;

  if (!kind || !taskId || !employeeId) {
    return { status: "error", message: "Something went wrong opening this task. Refresh the page and try again." };
  }

  try {
    await assignLifecycleTask({
      kind,
      taskId,
      employeeId,
      organizationId: await requireSessionOrganizationId(),
      assigneeUserId,
    });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (code === "LIFECYCLE_TASK_NOT_FOUND") {
      return { status: "error", message: "We couldn't find this task. It may have been deleted — refresh the page." };
    }
    if (code === "LIFECYCLE_ASSIGNEE_INVALID") {
      return { status: "error", message: "Assignee must be an active user." };
    }
    return { status: "error", message: "The task couldn't be assigned. Please try again." };
  }

  revalidateEmployeeLifecycle(employeeId);
  return {
    status: "success",
    message: assigneeUserId ? "Task assigned." : "Assignee cleared.",
  };
}

export async function setEmployeeLifecycleTaskDueDate(
  _prev: LifecycleActionState,
  formData: FormData,
): Promise<LifecycleActionState> {
  const actor = await requireActor("people.manage");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const kind = parseLifecycleKind(textValue(formData, "kind"));
  const taskId = textValue(formData, "taskId");
  const employeeId = textValue(formData, "employeeId");
  const dueRaw = textValue(formData, "dueAt");

  if (!kind || !taskId || !employeeId) {
    return { status: "error", message: "Something went wrong opening this task. Refresh the page and try again." };
  }

  const dueAt = dueRaw ? new Date(`${dueRaw}T23:59:59.000Z`) : null;
  if (dueRaw && Number.isNaN(dueAt?.getTime())) {
    return { status: "error", message: "Enter the due date as day/month/year, or leave it blank." };
  }

  try {
    await setLifecycleTaskDueAt({
      kind,
      taskId,
      employeeId,
      organizationId: await requireSessionOrganizationId(),
      dueAt,
    });
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "LIFECYCLE_TASK_NOT_FOUND"
    ) {
      return { status: "error", message: "We couldn't find this task. It may have been deleted — refresh the page." };
    }
    return { status: "error", message: "The due date couldn't be saved. Please try again." };
  }

  revalidateEmployeeLifecycle(employeeId);
  return { status: "success", message: "Due date updated." };
}

export async function blockEmployeeLifecycleTask(
  _prev: LifecycleActionState,
  formData: FormData,
): Promise<LifecycleActionState> {
  const actor = await requireActor("people.manage");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const kind = parseLifecycleKind(textValue(formData, "kind"));
  const taskId = textValue(formData, "taskId");
  const employeeId = textValue(formData, "employeeId");
  const reason = textValue(formData, "reason");

  if (!kind || !taskId || !employeeId) {
    return { status: "error", message: "Something went wrong opening this task. Refresh the page and try again." };
  }

  if (!reason) {
    return { status: "error", message: "A block reason is required." };
  }

  try {
    await blockLifecycleTask({
      kind,
      taskId,
      employeeId,
      organizationId: await requireSessionOrganizationId(),
      reason,
    });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (code === "LIFECYCLE_TASK_NOT_FOUND") {
      return { status: "error", message: "We couldn't find this task. It may have been deleted — refresh the page." };
    }
    if (code === "LIFECYCLE_TASK_NOT_BLOCKABLE") {
      return {
        status: "error",
        message: "Completed or skipped tasks cannot be blocked.",
      };
    }
    if (code === "LIFECYCLE_BLOCK_REASON_REQUIRED") {
      return { status: "error", message: "A block reason is required." };
    }
    return { status: "error", message: "The task couldn't be marked as blocked. Please try again." };
  }

  revalidateEmployeeLifecycle(employeeId);
  return { status: "success", message: "Task marked blocked." };
}
