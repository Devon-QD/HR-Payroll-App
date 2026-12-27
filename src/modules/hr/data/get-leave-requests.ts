import { leaveRequestTypeName } from "@/src/modules/hr/lib/employment-profile";
import { todayIsoDate } from "@/src/lib/today";
import { prisma } from "@/lib/prisma";
import { governedLeaveAccess } from "@/src/modules/governance/data/my-tasks";
import { canChangeLeaveCover } from "@/src/modules/hr/lib/leave-cover-rules";
import {
  findLeaveDelegatedAuthority,
  getLeaveRequestEngineMode,
} from "@/src/modules/workflow/services/leave-workflow-engine";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getLeaveRules } from "@/src/modules/hr/data/get-leave-rules";
import { getStoredLeaveEvent, leaveEventDetails } from "@/src/modules/hr/data/leave-event-access";
import { maySeeLeaveEvent } from "@/src/modules/hr/lib/leave-event";
import { resolveEmployeePositionTitle } from "@/src/modules/hr/lib/employee-position";
import { parseStaffingSnapshot } from "@/src/modules/hr/lib/leave-staffing-snapshot";
import { parseLeaveCategoryPipelineSnapshot } from "@/src/modules/hr/lib/leave-category-pipeline-api";
import {
  poolCapabilityForStep,
  resolveStepActorAuthority,
  type StepActorAuthority,
} from "@/src/modules/hr/lib/workflow-step-authority";
import { resolveLeaveDisplayColour } from "@/src/modules/hr/lib/leave-display-colour";
import { canAddLeaveDocument, leaveDocumentStatus, leaveDocumentWaivable, parseLeaveEvaluation } from "@/src/modules/hr/lib/leave-document-rules";
import {
  assertLeaveRequestSameOrganization,
  isActorOwnLeaveRequest,
  resolveActorOrganizationId,
} from "@/src/modules/hr/lib/leave-request-organization";

function formatDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function serializeRequest(request: {
  id: string;
  requestNumber: string | null;
  startDate: Date;
  endDate: Date;
  requestedQuantity: { toString(): string };
  /** Sick days past the balance: they take nothing from it. */
  extendedQuantity?: { toString(): string } | null;
  leaveBalanceId?: string | null;
  reason: string | null;
  employeeComment: string | null;
  shortNoticeReason?: string | null;
  shortNoticeDaysGiven?: number | null;
  status: string;
  submittedAt: Date | null;
  approvedAt: Date | null;
  rejectedAt: Date | null;
  cancelledAt: Date | null;
  withdrawnAt: Date | null;
  finalDecisionComment: string | null;
  createdAt: Date;
  leaveTypeLabel: string | null;
  leaveType: {
    code: string;
    name: string;
    category: string;
    colour: string | null;
    requiresDocument?: boolean;
    documentRequiredAfter?: { toString(): string } | null;
  };
  contract: {
    id: string;
    contractNumber: string | null;
    jobTitle: string;
  };
  employee: {
    id: string;
    employeeNumber: string;
    firstName: string;
    lastName: string;
    position: {
      title: string;
    } | null;
    assignments: {
      position: {
        title: string;
      } | null;
    }[];
  };
  finalDecisionBy: {
    firstName: string;
    lastName: string;
  } | null;
  approvalSteps?: {
    id: string;
    stepNumber: number;
    status: string;
    decidedAt: Date | null;
    decisionComment: string | null;
    approverUserId: string | null;
    approverPosition: {
      title: string;
    } | null;
    approverUser: {
      firstName: string;
      lastName: string;
      email: string;
    } | null;
    staffingSnapshot?: unknown;
  }[];
  acknowledgements?: {
    id: string;
    sequenceNumber: number;
    status: string;
    acknowledgedAt: Date | null;
    comment: string | null;
    acknowledgerUserId: string | null;
    position: {
      title: string;
    } | null;
    acknowledgerUser: {
      firstName: string;
      lastName: string;
      email: string;
    } | null;
    acknowledgerEmployee: {
      firstName: string;
      lastName: string;
    } | null;
    staffingSnapshot?: unknown;
  }[];
  returnToDutyRequired?: boolean;
  returnConfirmedAt?: Date | null;
  returnConfirmedBy?: {
    firstName: string;
    lastName: string;
  } | null;
  receivedAt?: Date | null;
  physicalDocumentReceivedAt?: Date | null;
  physicalDocumentNote?: string | null;
  physicalDocumentReceivedBy?: {
    firstName: string;
    lastName: string;
  } | null;
  evaluation?: unknown;
  sickCase?: { id: string; caseNumber: string; status: string } | null;
  documentWaivedAt?: Date | null;
  documentWaiverReason?: string | null;
  documentWaivedBy?: {
    firstName: string;
    lastName: string;
  } | null;
  _count?: {
    attachments: number;
  };
}) {
  const hasDigitalAttachment = (request._count?.attachments ?? 0) > 0;
  const physicalDocumentReceived = Boolean(request.physicalDocumentReceivedAt);
  const documents = leaveDocumentStatus({
    evaluation: request.evaluation,
    legacy: {
      requiresDocument: request.leaveType.requiresDocument ?? false,
      documentRequiredAfter: request.leaveType.documentRequiredAfter?.toString() ?? null,
      requestedQuantity: request.requestedQuantity.toString(),
    },
    attachmentCount: request._count?.attachments ?? 0,
    physicalDocumentReceived,
    waived: request.documentWaivedAt != null,
  });
  const documentRequired = documents.required;
  const documentSatisfied = documents.satisfied;
  // Extended sick leave: the part past the balance, as worked out when sent.
  const sickEvaluation = parseLeaveEvaluation(request.evaluation)?.sick ?? null;
  const sick = sickEvaluation || request.sickCase
    ? {
        evaluation: sickEvaluation,
        caseId: request.sickCase?.id ?? null,
        caseNumber: request.sickCase?.caseNumber ?? sickEvaluation?.caseNumber ?? null,
        caseStatus: request.sickCase?.status ?? null,
      }
    : null;

  return {
    id: request.id,
    sick,
    requestNumber: request.requestNumber,
    startDate: formatDate(request.startDate),
    endDate: formatDate(request.endDate),
    requestedQuantity: request.requestedQuantity.toString(),
    /** What the request takes from the balance (extended sick days take nothing). */
    balanceQuantity: String(Math.max(0, Number(request.requestedQuantity.toString()) - Number(request.extendedQuantity?.toString() ?? 0))),
    leaveBalanceId: request.leaveBalanceId ?? null,
    reason: request.reason,
    employeeComment: request.employeeComment,
    shortNoticeReason: request.shortNoticeReason ?? null,
    shortNoticeDaysGiven: request.shortNoticeDaysGiven ?? null,
    status: request.status,
    submittedAt: request.submittedAt?.toISOString() ?? null,
    approvedAt: request.approvedAt?.toISOString() ?? null,
    receivedAt: request.receivedAt?.toISOString() ?? null,
    rejectedAt: request.rejectedAt?.toISOString() ?? null,
    cancelledAt: request.cancelledAt?.toISOString() ?? null,
    withdrawnAt: request.withdrawnAt?.toISOString() ?? null,
    finalDecisionComment: request.finalDecisionComment,
    createdAt: request.createdAt.toISOString(),
    documentRequired,
    documentSatisfied,
    /** Why a document is needed, which, by when, and whether the decision waits for it. */
    documents,
    documentWaivedAt: request.documentWaivedAt?.toISOString() ?? null,
    documentWaiverReason: request.documentWaiverReason ?? null,
    documentWaivedByName: request.documentWaivedBy
      ? `${request.documentWaivedBy.firstName} ${request.documentWaivedBy.lastName}`
      : null,
    hasDigitalAttachment,
    physicalDocumentReceived,
    physicalDocumentReceivedAt:
      request.physicalDocumentReceivedAt?.toISOString() ?? null,
    physicalDocumentNote: request.physicalDocumentNote ?? null,
    physicalDocumentReceivedByName: request.physicalDocumentReceivedBy
      ? `${request.physicalDocumentReceivedBy.firstName} ${request.physicalDocumentReceivedBy.lastName}`
      : null,
    leaveTypeCode: request.leaveType.code,
    leaveTypeName: leaveRequestTypeName(request),
    leaveTypeCategory: request.leaveType.category,
    leaveTypeColour: resolveLeaveDisplayColour({
      leaveTypeCategory: request.leaveType.category,
      leaveTypeColour: request.leaveType.colour,
      leaveTypeCode: request.leaveType.code,
      leaveTypeName: request.leaveType.name,
    }),
    contractId: request.contract.id,
    contractNumber: request.contract.contractNumber,
    positionTitle:
      resolveEmployeePositionTitle({
        assignmentPositionTitle:
          request.employee.assignments[0]?.position?.title,
        positionTitle: request.employee.position?.title,
        contractJobTitle: request.contract.jobTitle,
      }) ?? request.contract.jobTitle,
    employeeId: request.employee.id,
    employeeNumber: request.employee.employeeNumber,
    employeeName: `${request.employee.firstName} ${request.employee.lastName}`,
    finalDecisionByName: request.finalDecisionBy
      ? `${request.finalDecisionBy.firstName} ${request.finalDecisionBy.lastName}`
      : null,
    approvalSteps: (request.approvalSteps ?? []).map((step) => ({
      id: step.id,
      stepNumber: step.stepNumber,
      status: step.status,
      decidedAt: step.decidedAt?.toISOString() ?? null,
      decisionComment: step.decisionComment,
      approverUserId: step.approverUserId,
      approverPositionTitle: step.approverPosition?.title ?? null,
      approverName: step.approverUser
        ? `${step.approverUser.firstName} ${step.approverUser.lastName}`
        : null,
      approverEmail: step.approverUser?.email ?? null,
      staffingSnapshot: parseStaffingSnapshot(step.staffingSnapshot),
    })),
    acknowledgements: (request.acknowledgements ?? []).map((item) => ({
      id: item.id,
      sequenceNumber: item.sequenceNumber,
      status: item.status,
      acknowledgedAt: item.acknowledgedAt?.toISOString() ?? null,
      comment: item.comment,
      acknowledgerUserId: item.acknowledgerUserId,
      positionTitle: item.position?.title ?? null,
      acknowledgerName: item.acknowledgerUser
        ? `${item.acknowledgerUser.firstName} ${item.acknowledgerUser.lastName}`
        : item.acknowledgerEmployee
          ? `${item.acknowledgerEmployee.firstName} ${item.acknowledgerEmployee.lastName}`
          : null,
      acknowledgerEmail: item.acknowledgerUser?.email ?? null,
      staffingSnapshot: parseStaffingSnapshot(item.staffingSnapshot),
    })),
    returnToDutyRequired: request.returnToDutyRequired ?? false,
    returnConfirmedAt: request.returnConfirmedAt?.toISOString() ?? null,
    returnConfirmedByName: request.returnConfirmedBy
      ? `${request.returnConfirmedBy.firstName} ${request.returnConfirmedBy.lastName}`
      : null,
  };
}

const requestSelect = {
  id: true,
  requestNumber: true,
  startDate: true,
  endDate: true,
  requestedQuantity: true,
  leaveBalanceId: true,
  reason: true,
  employeeComment: true,
  shortNoticeReason: true,
  shortNoticeDaysGiven: true,
  status: true,
  submittedAt: true,
  approvedAt: true,
  receivedAt: true,
  rejectedAt: true,
  cancelledAt: true,
  withdrawnAt: true,
  finalDecisionComment: true,
  createdAt: true,
  physicalDocumentReceivedAt: true,
  physicalDocumentNote: true,
  evaluation: true,
  sickCase: { select: { id: true, caseNumber: true, status: true } },
      extendedQuantity: true,
  documentWaivedAt: true,
  documentWaiverReason: true,
  documentWaivedBy: { select: { firstName: true, lastName: true } },
  returnToDutyRequired: true,
  returnConfirmedAt: true,
  returnConfirmedBy: {
    select: {
      firstName: true,
      lastName: true,
    },
  },
  physicalDocumentReceivedBy: {
    select: {
      firstName: true,
      lastName: true,
    },
  },
  _count: {
    select: {
      attachments: true,
    },
  },
  leaveTypeLabel: true,
  leaveType: {
    select: {
      code: true,
      name: true,
      category: true,
      colour: true,
      requiresDocument: true,
      documentRequiredAfter: true,
    },
  },
  contract: {
    select: {
      id: true,
      contractNumber: true,
      jobTitle: true,
    },
  },
  employee: {
    select: {
      id: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
      position: {
        select: {
          title: true,
        },
      },
      assignments: {
        where: {
          isCurrent: true,
        },
        take: 1,
        select: {
          position: {
            select: {
              title: true,
            },
          },
        },
      },
    },
  },
  finalDecisionBy: {
    select: {
      firstName: true,
      lastName: true,
    },
  },
  approvalSteps: {
    orderBy: {
      stepNumber: "asc" as const,
    },
    select: {
      id: true,
      stepNumber: true,
      status: true,
      decidedAt: true,
      decisionComment: true,
      approverUserId: true,
      approverPosition: {
        select: {
          title: true,
        },
      },
      approverUser: {
        select: {
          firstName: true,
          lastName: true,
          email: true,
        },
      },
      staffingSnapshot: true,
    },
  },
  acknowledgements: {
    orderBy: {
      sequenceNumber: "asc" as const,
    },
    select: {
      id: true,
      sequenceNumber: true,
      status: true,
      acknowledgedAt: true,
      comment: true,
      acknowledgerUserId: true,
      position: {
        select: {
          title: true,
        },
      },
      acknowledgerUser: {
        select: {
          firstName: true,
          lastName: true,
          email: true,
        },
      },
      acknowledgerEmployee: {
        select: {
          firstName: true,
          lastName: true,
        },
      },
      staffingSnapshot: true,
    },
  },
} as const;

/** List/card rows — omit approval/ack graphs until the detail page. */
const listRequestSelect = {
  id: true,
  leaveBalanceId: true,
  requestNumber: true,
  startDate: true,
  endDate: true,
  requestedQuantity: true,
  reason: true,
  employeeComment: true,
  shortNoticeReason: true,
  shortNoticeDaysGiven: true,
  status: true,
  submittedAt: true,
  approvedAt: true,
  receivedAt: true,
  rejectedAt: true,
  cancelledAt: true,
  withdrawnAt: true,
  finalDecisionComment: true,
  createdAt: true,
  physicalDocumentReceivedAt: true,
  physicalDocumentNote: true,
  evaluation: true,
  sickCase: { select: { id: true, caseNumber: true, status: true } },
      extendedQuantity: true,
  documentWaivedAt: true,
  documentWaiverReason: true,
  documentWaivedBy: { select: { firstName: true, lastName: true } },
  physicalDocumentReceivedBy: {
    select: {
      firstName: true,
      lastName: true,
    },
  },
  _count: {
    select: {
      attachments: true,
    },
  },
  leaveTypeLabel: true,
  leaveType: {
    select: {
      code: true,
      name: true,
      category: true,
      colour: true,
      requiresDocument: true,
      documentRequiredAfter: true,
    },
  },
  contract: {
    select: {
      id: true,
      contractNumber: true,
      jobTitle: true,
    },
  },
  employee: {
    select: {
      id: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
      position: {
        select: {
          title: true,
        },
      },
      assignments: {
        where: {
          isCurrent: true,
        },
        take: 1,
        select: {
          position: {
            select: {
              title: true,
            },
          },
        },
      },
    },
  },
  finalDecisionBy: {
    select: {
      firstName: true,
      lastName: true,
    },
  },
} as const;

const MY_LEAVE_REQUESTS_LIMIT = 50;

/** Self-service list of the current employee's own leave requests. */
export async function getMyLeaveRequests() {
  const user = await requireCurrentUser();

  if (!user.employeeId) {
    return [];
  }

  const requests = await prisma.leaveRequest.findMany({
    where: {
      employeeId: user.employeeId,
    },
    orderBy: [
      {
        startDate: "desc",
      },
      {
        createdAt: "desc",
      },
    ],
    take: MY_LEAVE_REQUESTS_LIMIT,
    select: listRequestSelect,
  });

  return requests.map(serializeRequest);
}

export async function getLeaveRequestDetail(leaveRequestId: string) {
  const user = await requireCurrentUser();

  const request = await prisma.leaveRequest.findUnique({
    where: {
      id: leaveRequestId,
    },
    select: {
      ...requestSelect,
      organizationId: true,
      employeeId: true,
      createdByUserId: true,
      createdBy: { select: { firstName: true, lastName: true } },
      pipelineSnapshot: true,
      coverEmployeeId: true,
      coverEmployee: { select: { firstName: true, lastName: true } },
      attachments: {
        orderBy: {
          uploadedAt: "asc",
        },
        select: {
          id: true,
          fileName: true,
          mimeType: true,
          fileSize: true,
          uploadedAt: true,
        },
      },
    },
  });

  if (!request) {
    return null;
  }

  const actorOrganizationId = resolveActorOrganizationId(user);
  const organizationAccess = assertLeaveRequestSameOrganization(
    request.organizationId,
    actorOrganizationId,
  );
  const isOwner = request.employeeId === user.employeeId;

  // Cross-organization ids stay hidden. An employee with no resolved
  // organization can still open their own request.
  if (!organizationAccess.ok && !(isOwner && !actorOrganizationId)) {
    return null;
  }

  const capabilities = await getUserCapabilities();
  const canManageLeave = capabilities?.can("leave.manage") ?? false;

  const governed = await governedLeaveAccess(
    { userId: user.id, organizationId: user.organizationId, permissions: capabilities?.permissions ?? [] },
    request.id,
  );
  const canView =
    canManageLeave ||
    governed.request ||
    request.employeeId === user.employeeId ||
    request.createdByUserId === user.id ||
    request.approvalSteps.some((step) => step.approverUserId === user.id) ||
    request.acknowledgements.some(
      (item) => item.acknowledgerUserId === user.id,
    );

  // Engine-authoritative requests: a dated delegate (or an alternate while
  // the approver is away) sees and acts on the approver's pending step.
  let delegated: { onBehalfOfUserId: string; delegationId: string } | null =
    null;
  const pendingAssigneeIds = [
    ...request.approvalSteps
      .filter((step) => step.status === "PENDING")
      .map((step) => step.approverUserId),
    ...request.acknowledgements
      .filter((item) => item.status === "PENDING")
      .map((item) => item.acknowledgerUserId),
  ];
  if (
    !pendingAssigneeIds.includes(user.id) &&
    pendingAssigneeIds.some(Boolean) &&
    (await getLeaveRequestEngineMode(request.id)) === "AUTHORITATIVE"
  ) {
    delegated = await findLeaveDelegatedAuthority({
      organizationId: request.organizationId,
      leaveRequestId: request.id,
      subjectEmployeeId: request.employeeId,
      actorUserId: user.id,
      actorEmployeeId: user.employeeId ?? null,
      assigneeUserIds: pendingAssigneeIds,
    });
  }
  const effectiveActorUserId = delegated?.onBehalfOfUserId ?? user.id;

  if (!canView && !delegated) {
    return null;
  }

  // Officers who only acknowledge do not see supporting (medical) documents.
  const isFiler = request.createdByUserId === user.id;
  // Leave given for an event: the event and its papers stay with the person
  // and HR, unless HR lets the people deciding see them.
  const storedEvent = await getStoredLeaveEvent(request.id);
  const eventHidden =
    storedEvent != null &&
    !maySeeLeaveEvent({ isOwner, isFiler, canManageLeave, isOnRoute: true }, storedEvent.approversSeeDetails);
  const sickHidden = request.leaveType.category === "SICK" && !canManageLeave && !isOwner && !isFiler && !(await getLeaveRules(request.organizationId)).officersSeeSickDocuments;
  const hideDocuments =
    eventHidden ||
    sickHidden ||
    (governed.request &&
      !governed.documents &&
      !canManageLeave &&
      !isOwner &&
      !isFiler);

  const actorPermissions = capabilities?.permissions ?? [];
  const pipelineSteps =
    parseLeaveCategoryPipelineSnapshot(request.pipelineSnapshot)?.steps ?? null;
  const pendingSteps = request.approvalSteps.filter(
    (step) => step.status === "PENDING",
  );
  // Own step first; otherwise the first pending step (pool or override).
  const pendingStep =
    pendingSteps.find((step) => step.approverUserId === effectiveActorUserId) ??
    pendingSteps[0];
  const decideAuthority: StepActorAuthority = pendingStep
    ? resolveStepActorAuthority({
        assigneeUserId: pendingStep.approverUserId,
        actorUserId: effectiveActorUserId,
        actorPermissions,
        poolCapabilityCode: poolCapabilityForStep({
          stepNumber: pendingStep.stepNumber,
          pipelineSteps,
        }),
      })
    : "none";

  // Today in Trinidad, not UTC (from 8 PM local the UTC date is tomorrow).
  const todayUtc = new Date(`${todayIsoDate()}T00:00:00.000Z`);
  const leaveStartUtc = new Date(
    Date.UTC(
      request.startDate.getUTCFullYear(),
      request.startDate.getUTCMonth(),
      request.startDate.getUTCDate(),
    ),
  );
  const awaitingDecision =
    request.status === "SUBMITTED" ||
    request.status === "AWAITING_ACKNOWLEDGEMENT" ||
    request.status === "PENDING_APPROVAL" ||
    request.status === "MANAGER_APPROVED";
  const awaitingApprovalDecision =
    request.status === "SUBMITTED" ||
    request.status === "PENDING_APPROVAL" ||
    request.status === "MANAGER_APPROVED";

  const pendingAcks = request.acknowledgements.filter(
    (item) => item.status === "PENDING",
  );
  const pendingAck =
    pendingAcks.find((item) => item.acknowledgerUserId === effectiveActorUserId) ??
    pendingAcks[0];
  const acknowledgeAuthority: StepActorAuthority = pendingAck
    ? resolveStepActorAuthority({
        assigneeUserId: pendingAck.acknowledgerUserId,
        actorUserId: effectiveActorUserId,
        actorPermissions,
        poolCapabilityCode: poolCapabilityForStep({
          stepNumber: pendingAck.sequenceNumber,
          pipelineSteps,
        }),
      })
    : "none";

  const serialized = serializeRequest(request);
  return {
    ...serialized,
    physicalDocumentNote: eventHidden || sickHidden ? null : serialized.physicalDocumentNote,
    /** What the leave is for; null when there is none or this viewer may not know it. */
    event: storedEvent && !eventHidden ? leaveEventDetails(storedEvent) : null,
    /** There is an event, and this viewer may not see it. */
    eventHidden,
    submittedByName: request.createdBy ? `${request.createdBy.firstName} ${request.createdBy.lastName}`.trim() : null,
    attachments: (hideDocuments ? [] : request.attachments).map((attachment) => ({
      id: attachment.id,
      fileName: attachment.fileName,
      mimeType: attachment.mimeType,
      fileSize: attachment.fileSize,
      uploadedAt: attachment.uploadedAt.toISOString(),
      viewUrl: `/people/leave/${request.id}/attachments/${attachment.id}?disposition=inline`,
      downloadUrl: `/people/leave/${request.id}/attachments/${attachment.id}?disposition=attachment`,
    })),
    decisionMode:
      request.status === "MANAGER_APPROVED" && canManageLeave
        ? ("hr" as const)
        : ("manager" as const),
    canDecide:
      Boolean(pendingStep) &&
      awaitingApprovalDecision &&
      !isActorOwnLeaveRequest(user.employeeId, request.employeeId) &&
      decideAuthority !== "none",
    /** Acting on someone else's step: reason required, audited as OVERRIDE. */
    decisionRequiresOverride: decideAuthority === "override",
    canAcknowledge:
      request.status === "AWAITING_ACKNOWLEDGEMENT" &&
      Boolean(pendingAck) &&
      !isActorOwnLeaveRequest(user.employeeId, request.employeeId) &&
      acknowledgeAuthority !== "none",
    acknowledgeRequiresOverride: acknowledgeAuthority === "override",
    canWithdraw: isOwner && awaitingDecision,
    /** Current-step actor may send the request back for correction. */
    canReturn:
      awaitingDecision &&
      !isActorOwnLeaveRequest(user.employeeId, request.employeeId) &&
      (request.status === "AWAITING_ACKNOWLEDGEMENT"
        ? acknowledgeAuthority !== "none"
        : Boolean(pendingStep) && decideAuthority !== "none"),
    returnRequiresOverride:
      request.status === "AWAITING_ACKNOWLEDGEMENT"
        ? acknowledgeAuthority === "override"
        : decideAuthority === "override",
    /** Returned to the owner: they correct and resubmit as a new request. */
    canResubmit: isOwner && request.status === "RETURNED",
    /** Acting as a dated delegate / alternate for this approver. */
    delegatedFromUserId: delegated?.onBehalfOfUserId ?? null,
    coverEmployeeId: request.coverEmployeeId,
    coverName: request.coverEmployee
      ? `${request.coverEmployee.firstName} ${request.coverEmployee.lastName}`.trim()
      : null,
    /**
     * The person on leave, HR, or anyone on this request's route may name or
     * change who covers, until the leave is over or the request is closed.
     */
    canChangeCover: canChangeLeaveCover({
      status: request.status,
      endDate: request.endDate.toISOString().slice(0, 10),
      today: todayIsoDate(),
      isOwner,
      canManageLeave,
      isOnRoute:
        governed.request ||
        request.approvalSteps.some((step) => step.approverUserId === user.id) ||
        request.acknowledgements.some((item) => item.acknowledgerUserId === user.id),
    }),
    canCancel:
      request.status === "APPROVED" &&
      ((isOwner && leaveStartUtc > todayUtc) || (canManageLeave && !isOwner)),
    /** HR cancelling someone else's approved leave (allowed after it starts). */
    cancelByHr: request.status === "APPROVED" && canManageLeave && !isOwner,
    /** Admin hard-delete (leave.manage) — restores balance when still consumed. */
    canDelete: canManageLeave,
    /** The person, HR or anyone on the route may add a document while the leave is open or taken. */
    canAddDocument: canAddLeaveDocument({
      status: request.status,
      isOwner,
      canManageLeave,
      isOnRoute:
        governed.documents ||
        request.approvalSteps.some((step) => step.approverUserId === user.id) ||
        request.acknowledgements.some((item) => item.acknowledgerUserId === user.id),
    }),
    /** HR may waive a missing document where the leave type allows it (never on their own leave). */
    canWaiveDocument:
      canManageLeave &&
      !isActorOwnLeaveRequest(user.employeeId, request.employeeId) &&
      leaveDocumentWaivable({ status: request.status, outstanding: serialized.documents.outstanding, allowsWaiver: serialized.documents.allowsWaiver }),
    /** HR / assigned workflow actor may record a physical supporting document. */
    canRecordPhysicalDocument:
      !isActorOwnLeaveRequest(user.employeeId, request.employeeId) &&
      (canManageLeave ||
        governed.documents ||
        request.approvalSteps.some((step) => step.approverUserId === user.id) ||
        request.acknowledgements.some(
          (item) => item.acknowledgerUserId === user.id,
        )),
    isOwner,
    canConfirmReturn:
      request.returnToDutyRequired &&
      !request.returnConfirmedAt &&
      (request.status === "APPROVED" || request.status === "RECEIVED") &&
      (isOwner || canManageLeave),
  };
}

export type LeaveRequestDetail = NonNullable<
  Awaited<ReturnType<typeof getLeaveRequestDetail>>
>;
