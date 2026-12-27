"use server";

import { prisma } from "@/lib/prisma";
import { previewGovernedLeave } from "@/src/modules/governance/data/preview-leave";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { snapshotLeaveCategoryPipelineForEmployee } from "@/src/modules/hr/data/leave-category-pipeline-server";
import { resolveLeaveCategoryPipelineAssignees } from "@/src/modules/hr/data/resolve-leave-category-pipeline-assignees";
import {
  isLeaveOnBehalfTargetAllowed,
  isLeaveRequestMode,
  LEAVE_ON_BEHALF_GATE,
  LEAVE_ON_BEHALF_OUT_OF_TEAM_MESSAGE,
} from "@/src/modules/hr/lib/leave-request-mode";
import { getLeaveOnBehalfScope } from "@/src/modules/hr/data/leave-on-behalf-scope";
import {
  engineStepToPipelineAssignee,
  getWorkflowEngineSettings,
  resolveLeaveEngineRoute,
} from "@/src/modules/workflow/services/leave-workflow-engine";
import {
  leavePipelineAssigneeKindLabel,
  leavePipelineKindLabel,
  resolveLeaveCategoryPipelineKey,
} from "@/src/modules/hr/lib/leave-category-pipeline";

export type LeaveRequestRoutePreviewStep = {
  sequenceNumber: number;
  stepLabel: string;
  assigneeKind: string;
  assigneeDisplay: string;
  isCapabilityPool: boolean;
};

export type LeaveRequestRoutePreview =
  | {
      ok: true;
      pipelineKind: string;
      pipelineCategory: string;
      pipelineSource: string | null;
      terminalLabel: string;
      steps: LeaveRequestRoutePreviewStep[];
    }
  | {
      ok: false;
      message: string;
      steps: LeaveRequestRoutePreviewStep[];
    };

function assigneeDisplayName(step: {
  userName: string | null;
  employeeName: string | null;
  positionTitle: string | null;
  capabilityCode: string | null;
  isCapabilityPool: boolean;
  label: string | null;
  assigneeKind: string;
}): string {
  if (step.userName) {
    return step.userName;
  }
  if (step.employeeName) {
    return step.positionTitle
      ? `${step.employeeName} · ${step.positionTitle}`
      : step.employeeName;
  }
  if (step.isCapabilityPool && step.capabilityCode) {
    return step.label ?? `Users with ${step.capabilityCode}`;
  }
  if (step.label) {
    return step.label;
  }
  return leavePipelineAssigneeKindLabel(
    step.assigneeKind as Parameters<typeof leavePipelineAssigneeKindLabel>[0],
  );
}

export async function previewLeaveRequestRoute(input: {
  employeeId: string;
  leaveTypeCategory: string;
  /** The leave type, where a type may have a route of its own. */
  leaveTypeId?: string;
  /** Working days asked for, when known. */
  days?: number | null;
  mode: string;
  historicalRecord?: boolean;
}): Promise<LeaveRequestRoutePreview> {
  if (!isLeaveRequestMode(input.mode)) {
    return { ok: false, message: "Something went wrong with this leave form. Refresh the page and try again.", steps: [] };
  }

  if (input.historicalRecord) {
    return {
      ok: true,
      pipelineKind: "APPROVE",
      pipelineCategory: "OTHER",
      pipelineSource: null,
      terminalLabel: "Recorded as approved (historical)",
      steps: [],
    };
  }

  const permissionCheck =
    input.mode === "onBehalf"
      ? await requireActor(...LEAVE_ON_BEHALF_GATE)
      : await requireActor("leave.request");

  if (!permissionCheck.ok) {
    return { ok: false, message: permissionCheck.message, steps: [] };
  }

  let actorUser;
  try {
    actorUser = await requireCurrentUser();
  } catch {
    return {
      ok: false,
      message: "Your sign-in has ended or your account is switched off. Sign in again, or ask an administrator for help.",
      steps: [],
    };
  }

  const employee = await prisma.employee.findFirst({
    where: {
      id: input.employeeId,
      organizationId: actorUser.organizationId,
      isArchived: false,
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      organizationId: true,
    },
  });

  if (!employee) {
    return { ok: false, message: "We couldn't find this employee. Their record may have been deleted — refresh the page.", steps: [] };
  }

  if (
    input.mode === "self" &&
    permissionCheck.actor.employeeId !== employee.id
  ) {
    return {
      ok: false,
      message: "You can only preview routes for your own employee record.",
      steps: [],
    };
  }

  if (
    input.mode === "onBehalf" &&
    !isLeaveOnBehalfTargetAllowed(
      await getLeaveOnBehalfScope(permissionCheck.actor),
      employee.id,
    )
  ) {
    return {
      ok: false,
      message: LEAVE_ON_BEHALF_OUT_OF_TEAM_MESSAGE,
      steps: [],
    };
  }

  const category = resolveLeaveCategoryPipelineKey(input.leaveTypeCategory);

  const resolvedPipeline = await snapshotLeaveCategoryPipelineForEmployee({
    organizationId: employee.organizationId,
    employeeId: employee.id,
    category,
  });

  const subjectLabel =
    input.mode === "onBehalf"
      ? `${employee.firstName} ${employee.lastName}`
      : "You";

  // Engine-authoritative organisations preview the engine's route (it is
  // the one submit will use); otherwise the legacy route, as before.
  const engineSettings = await getWorkflowEngineSettings(employee.organizationId);
  if (engineSettings.leaveMode === "GOVERNANCE") {
    return previewGovernedLeave({ organizationId: employee.organizationId, employeeId: employee.id, category, leaveTypeId: typeof input.leaveTypeId === "string" ? input.leaveTypeId : null, days: typeof input.days === "number" && input.days > 0 ? input.days : null });
  }
  const resolved =
    engineSettings.leaveMode === "AUTHORITATIVE"
      ? await (async () => {
          const engine = await resolveLeaveEngineRoute({
            organizationId: employee.organizationId,
            employeeId: employee.id,
            category,
          });
          const assignees = engine.route.steps.map(engineStepToPipelineAssignee);
          return engine.route.ok
            ? ({ ok: true, assignees } as const)
            : ({ ok: false, message: engine.route.message, assignees } as const);
        })()
      : await resolveLeaveCategoryPipelineAssignees({
          employeeId: employee.id,
          organizationId: employee.organizationId,
          steps: resolvedPipeline.snapshot.steps,
          subjectLabel,
        });

  const steps: LeaveRequestRoutePreviewStep[] = resolved.assignees.map(
    (assignee) => ({
      sequenceNumber: assignee.sequenceNumber,
      stepLabel:
        assignee.label ??
        leavePipelineAssigneeKindLabel(assignee.assigneeKind),
      assigneeKind: assignee.assigneeKind,
      assigneeDisplay: assigneeDisplayName(assignee),
      isCapabilityPool: assignee.isCapabilityPool,
    }),
  );

  if (!resolved.ok) {
    return {
      ok: false,
      message: resolved.message,
      steps,
    };
  }

  const terminalLabel =
    resolvedPipeline.snapshot.kind === "ACKNOWLEDGE"
      ? "Received after acknowledgements"
      : "Approved or rejected after approvals";

  return {
    ok: true,
    pipelineKind: leavePipelineKindLabel(resolvedPipeline.snapshot.kind),
    pipelineCategory: category,
    pipelineSource: resolvedPipeline.resolution.source,
    terminalLabel,
    steps,
  };
}