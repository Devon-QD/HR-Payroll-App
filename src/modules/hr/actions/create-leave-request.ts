"use server";

import { balanceQuantity } from "@/src/modules/hr/services/leave-balance-quantity";
import { linkSickCase } from "@/src/modules/hr/services/sick-cases";
import { todayIsoDate } from "@/src/lib/today";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  LeaveBalanceTransactionType,
  LeaveRequestStatus,
  Prisma,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { afterLeaveChange, chooseLeaveWorkflow } from "@/src/modules/governance/services/leave-entry";
import { startWorkflow } from "@/src/modules/governance/services/engine";
import { resolveLeaveCover } from "@/src/modules/hr/data/leave-cover";
import { ConcurrentChangeError, lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { snapshotLeaveCategoryPipelineForEmployee } from "@/src/modules/hr/data/leave-category-pipeline-server";
import {
  resolveLeaveCategoryPipelineAssignees,
  type ResolvedPipelineAssignee,
} from "@/src/modules/hr/data/resolve-leave-category-pipeline-assignees";
import {
  engineStepToPipelineAssignee,
  getWorkflowEngineSettings,
  legacyStepsFromAssignees,
  recordLeaveWorkflowStart,
  resolveLeaveEngineRoute,
  type LeaveEngineRoute,
} from "@/src/modules/workflow/services/leave-workflow-engine";
import {
  applyLeaveReserve,
  applyLeaveTakeDirect,
} from "@/src/modules/hr/lib/leave-balance-math";
import { leaveClashMessage } from "@/src/modules/hr/lib/leave-day-clash";
import { LeaveEventError, refuseLeaveEventPastLimits } from "@/src/modules/hr/services/leave-event";
import { findLeaveClash, refuseLeaveClashInTransaction } from "@/src/modules/hr/services/leave-day-clash";
import {
  isLeaveOnBehalfTargetAllowed,
  isLeaveRequestMode,
  LEAVE_ON_BEHALF_GATE,
  LEAVE_ON_BEHALF_OUT_OF_TEAM_MESSAGE,
  resolveLeaveRequestTargetEmployeeId,
} from "@/src/modules/hr/lib/leave-request-mode";
import { getLeaveOnBehalfScope } from "@/src/modules/hr/data/leave-on-behalf-scope";
import { checkLeaveOffered } from "@/src/modules/hr/data/get-leave-terms";
import { leaveRequestTypeName } from "@/src/modules/hr/lib/employment-profile";
import { storeLeaveAttachmentFile } from "@/src/modules/hr/lib/store-leave-attachment";
import { applyVacationSliceBalanceMovement } from "@/src/modules/hr/services/apply-vacation-slice-movement";
import {
  ShortNoticeReasonRequiredError,
  validateContractLeaveRequest,
} from "@/src/modules/hr/services/validate-contract-leave-request";
import { notifyLeaveStepAssignees } from "@/src/modules/hr/services/notify-leave-pipeline-events";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import {
  BOARD_NOT_HR_MANAGED_MESSAGE,
  isHrManagedWorkforce,
} from "@/src/modules/hr/lib/hr-managed-workforce";
import { NotificationSeverity } from "@/generated/prisma/client";
import { findUsersWithPermission } from "@/src/modules/hr/data/find-users-with-permission";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

export type LeaveRequestFormState = {
  status: "idle" | "error";
  message: string;
  fieldErrors?: Record<string, string>;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function nullableText(formData: FormData, key: string): string | null {
  const value = textValue(formData, key);
  return value.length > 0 ? value : null;
}

function parseDate(value: string): Date | null {
  if (!value) {
    return null;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function buildRequestNumber(sequence: number): string {
  const stamp = todayIsoDate().replaceAll("-", "");

  return `LR-${stamp}-${String(sequence).padStart(4, "0")}`;
}

export async function createLeaveRequest(
  _previousState: LeaveRequestFormState,
  formData: FormData,
): Promise<LeaveRequestFormState> {
  const modeRaw = textValue(formData, "mode");

  if (!isLeaveRequestMode(modeRaw)) {
    return {
      status: "error",
      message: "Something went wrong with this leave form. Refresh the page and try again.",
    };
  }

  const mode = modeRaw;
  const permissionCheck =
    mode === "onBehalf"
      ? await requireActor(...LEAVE_ON_BEHALF_GATE)
      : await requireActor("leave.request");

  if (!permissionCheck.ok) {
    return {
      status: "error",
      message: permissionCheck.message,
    };
  }

  const actorCapabilities = permissionCheck.actor;

  let actorUser;

  try {
    actorUser = await requireCurrentUser();
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "Your sign-in has ended or your account is switched off. Sign in again, or ask an administrator for help.",
    };
  }

  const targetResolution = resolveLeaveRequestTargetEmployeeId({
    mode,
    actorEmployeeId: actorCapabilities.employeeId,
    submittedEmployeeId: nullableText(formData, "employeeId"),
  });

  if (!targetResolution.ok) {
    return {
      status: "error",
      message: targetResolution.message,
      fieldErrors:
        mode === "onBehalf"
          ? { employeeId: targetResolution.message }
          : undefined,
    };
  }

  const targetEmployee = await prisma.employee.findFirst({
    where: {
      id: targetResolution.employeeId,
      organizationId: actorUser.organizationId,
      isArchived: false,
    },
    select: {
      id: true,
      organizationId: true,
      employeeNumber: true,
      firstName: true,
      lastName: true,
      workforceCategory: true,
    },
  });

  if (targetEmployee && !isHrManagedWorkforce(targetEmployee.workforceCategory)) {
    return {
      status: "error",
      message: BOARD_NOT_HR_MANAGED_MESSAGE,
      fieldErrors:
        mode === "onBehalf" ? { employeeId: BOARD_NOT_HR_MANAGED_MESSAGE } : undefined,
    };
  }

  if (!targetEmployee) {
    return {
      status: "error",
      message:
        mode === "onBehalf"
          ? "Select a valid employee in your organization."
          : "Your sign-in isn't linked to an employee record yet. Ask HR to link it for you.",
      fieldErrors:
        mode === "onBehalf"
          ? { employeeId: "Select a valid employee." }
          : undefined,
    };
  }

  // HR may apply for anyone; a supervisor only for their direct reports.
  const onBehalfScope =
    mode === "onBehalf" ? await getLeaveOnBehalfScope(actorCapabilities) : null;

  if (
    onBehalfScope &&
    !isLeaveOnBehalfTargetAllowed(onBehalfScope, targetEmployee.id)
  ) {
    return {
      status: "error",
      message: LEAVE_ON_BEHALF_OUT_OF_TEAM_MESSAGE,
      fieldErrors: { employeeId: LEAVE_ON_BEHALF_OUT_OF_TEAM_MESSAGE },
    };
  }

  const leaveTypeId = textValue(formData, "leaveTypeId");
  const contractId = textValue(formData, "contractId");
  const startDate = parseDate(textValue(formData, "startDate"));
  const endDate = parseDate(textValue(formData, "endDate"));
  const reason = nullableText(formData, "reason");
  const employeeComment = nullableText(formData, "employeeComment");
  const historicalRecord = formData.get("historicalRecord") === "on";
  const workInjury = formData.get("workInjury") === "yes";
  const injuryDetails = workInjury ? (nullableText(formData, "injuryDetails")?.slice(0, 2000) ?? null) : null;
  let injuryReported = false;
  const resubmitOfLeaveRequestId = nullableText(formData, "resubmitOfLeaveRequestId");
  // Leave given for an event: private, so it goes only to its own table.
  const event = {
    eventKindId: textValue(formData, "eventKindId"),
    relationship: nullableText(formData, "eventRelationship"),
    eventDate: nullableText(formData, "eventDate"),
    note: nullableText(formData, "eventNote"),
    confirmed: formData.get("eventStatement") === "on",
  };

  const fieldErrors: Record<string, string> = {};

  if (historicalRecord && mode !== "onBehalf") {
    return {
      status: "error",
      message:
        "Past approved leave can only be recorded on behalf of an employee.",
    };
  }

  // Recording past leave as already approved skips the route: HR only.
  if (historicalRecord && onBehalfScope?.kind !== "all") {
    return {
      status: "error",
      message: "Only HR can record past approved leave.",
    };
  }

  if (!leaveTypeId) {
    fieldErrors.leaveTypeId = "Select a leave type.";
  }

  if (!contractId) {
    fieldErrors.contractId = "Select the employment contract for this request.";
  }

  if (!startDate) {
    fieldErrors.startDate = "Enter the leave start date.";
  }

  if (!endDate) {
    fieldErrors.endDate = "Enter the leave end date.";
  }

  if (startDate && endDate && endDate < startDate) {
    fieldErrors.endDate = "The end date cannot be before the start date.";
  }

  if (historicalRecord && endDate) {
    const todayUtc = new Date(
      Date.UTC(
        new Date().getUTCFullYear(),
        new Date().getUTCMonth(),
        new Date().getUTCDate(),
      ),
    );

    if (endDate.getTime() >= todayUtc.getTime()) {
      fieldErrors.endDate =
        "Historical leave must end before today. Uncheck past approved leave for future or current requests.";
    }
  }

  const cover = await resolveLeaveCover({
    organizationId: targetEmployee.organizationId,
    employeeId: targetEmployee.id,
    coverEmployeeId: nullableText(formData, "coverEmployeeId"),
  });
  if (!cover.ok) {
    fieldErrors.coverEmployeeId = cover.message;
  }
  const coverEmployeeId = cover.ok ? cover.coverEmployeeId : null;

  if (Object.keys(fieldErrors).length > 0) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors,
    };
  }

  // The person's employment profile: is this leave part of their terms on the
  // first day, and what is it called for them? Past leave already approved is
  // recorded as it was, and a returned request keeps the leave it asked for.
  const terms = await checkLeaveOffered({ employeeId: targetEmployee.id, leaveTypeId, startDate: startDate! });
  let leaveTypeLabel = terms.offered ? terms.label : null;
  let refusedByTerms = !terms.offered && !historicalRecord ? terms.message : null;

  // Correcting a request that was returned: it must be this employee's and
  // still in RETURNED. The returned request stays as it is (history); the
  // correction is a new request linked to it in the workflow engine.
  let firstAskedOn: Date | null = null;
  if (resubmitOfLeaveRequestId) {
    const returned = await prisma.leaveRequest.findFirst({
      where: {
        id: resubmitOfLeaveRequestId,
        organizationId: targetEmployee.organizationId,
        employeeId: targetEmployee.id,
        status: LeaveRequestStatus.RETURNED,
      },
      select: { id: true, leaveTypeId: true, leaveTypeLabel: true, createdAt: true },
    });
    if (!returned || historicalRecord) {
      return {
        status: "error",
        message: "We couldn't find the request you're correcting. It may have been withdrawn — refresh the page.",
      };
    }
    if (returned.leaveTypeId === leaveTypeId) {
      firstAskedOn = returned.createdAt;
      refusedByTerms = null;
      leaveTypeLabel = returned.leaveTypeLabel ?? leaveTypeLabel;
    }
  }

  if (refusedByTerms) {
    return { status: "error", message: refusedByTerms, fieldErrors: { leaveTypeId: refusedByTerms } };
  }

  // A supervisor filing for someone isn't told about that person's earlier events.
  const eventRefusal = (error: LeaveEventError) =>
    error.revealsHistory && onBehalfScope && onBehalfScope.kind !== "all"
      ? "This is more than this event allows for these dates. Ask HR to check it."
      : error.message;

  let validated;

  try {
    validated = await validateContractLeaveRequest({
      employeeId: targetEmployee.id,
      contractId,
      leaveTypeId,
      startDate: startDate!,
      endDate: endDate!,
      skipNotice: historicalRecord,
      shortNoticeReason: String(formData.get("shortNoticeReason") ?? ""),
      actorUserId: actorUser.id,
      event,
      pastRecord: historicalRecord,
      firstAskedOn,
    });
  } catch (error) {
    if (error instanceof LeaveEventError) {
      const message = eventRefusal(error);
      return { status: "error", message, fieldErrors: { [error.field]: message } };
    }
    if (error instanceof ShortNoticeReasonRequiredError) {
      return {
        status: "error",
        message: error.message,
        fieldErrors: { shortNoticeReason: "Give the reason for the short notice (at least 10 characters)." },
      };
    }
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "The leave request could not be validated.",
    };
  }

  const leaveTypeMeta = await prisma.leaveType.findUnique({
    where: { id: validated.leaveTypeId },
    select: { category: true, name: true, code: true },
  });

  if (!leaveTypeMeta) {
    return {
      status: "error",
      message: "That leave type isn't available any more. Choose another leave type.",
    };
  }

  const clashSelf = mode !== "onBehalf";
  // Early answer; the save below looks again under the person's lock.
  const earlyClash = await findLeaveClash(prisma, {
    employeeId: targetEmployee.id,
    startDate: startDate!,
    endDate: endDate!,
  });

  if (earlyClash) {
    return {
      status: "error",
      message: leaveClashMessage(earlyClash, { self: clashSelf }),
    };
  }

  const attachmentEntry = formData.get("attachment");
  const attachmentFile =
    attachmentEntry instanceof File && attachmentEntry.size > 0
      ? attachmentEntry
      : null;
  const physicalDocumentReceived =
    formData.get("physicalDocumentReceived") === "on" ||
    formData.get("physicalDocumentReceived") === "true";
  const physicalDocumentNote = nullableText(formData, "physicalDocumentNote");

  // Documents (leave rules): BEFORE_SUBMIT needs them now; the other modes
  // let the request in and hold the final decision or flag it instead.
  const documents = validated.evaluation.documents;
  if (
    !historicalRecord &&
    documents.required &&
    documents.mode === "BEFORE_SUBMIT" &&
    !attachmentFile &&
    !physicalDocumentReceived
  ) {
    const why = documents.reasons.map((reason) => reason.text).join(" ");
    return {
      status: "error",
      message: `This leave needs a ${documents.documentKinds.join(", ").toLowerCase()}. ${why} Upload it, or confirm that a paper copy has been received.`,
      fieldErrors: {
        attachment:
          "Upload a supporting document, or mark that a physical document was received.",
      },
    };
  }

  type ApprovalStepCreate = {
    stepNumber: number;
    approverUserId: string | null;
    approverPositionId: string | null;
    status: "PENDING";
  };

  type AcknowledgementCreate = {
    sequenceNumber: number;
    positionId: string | null;
    acknowledgerUserId: string | null;
    acknowledgerEmployeeId: string | null;
    status: "PENDING";
  };

  let acknowledgementCreates: AcknowledgementCreate[] = [];
  let approvalStepsCreate: ApprovalStepCreate[] = [];
  let pipelineSnapshot: Awaited<
    ReturnType<typeof snapshotLeaveCategoryPipelineForEmployee>
  >["snapshot"] | null = null;
  let pipelineResolution: Awaited<
    ReturnType<typeof snapshotLeaveCategoryPipelineForEmployee>
  >["resolution"] | null = null;
  let initialStatus: LeaveRequestStatus = LeaveRequestStatus.PENDING_APPROVAL;
  let firstStepNotify: {
    stepKind: "acknowledge" | "approve";
    recipients: Array<{
      userId: string;
      email: string | null;
      name: string | null;
    }>;
    fallbackCapabilityCode?: string | null;
  } | null = null;

  let engineRoute: LeaveEngineRoute | null = null;
  let engineMode: "SHADOW" | "AUTHORITATIVE" = "SHADOW";
  let legacyAssignees: ResolvedPipelineAssignee[] = [];
  let legacyRouteError: string | null = null;
  /** Set when the governance engine handles this request from start to end. */
  let governedDefinitionId: string | null = null;

  if (historicalRecord) {
    initialStatus = LeaveRequestStatus.APPROVED;
  } else if ((await getWorkflowEngineSettings(targetEmployee.organizationId)).leaveMode === "GOVERNANCE") {
    const chosen = await chooseLeaveWorkflow({
      organizationId: targetEmployee.organizationId,
      employeeId: targetEmployee.id,
      category: leaveTypeMeta.category,
      leaveTypeId: validated.leaveTypeId,
    });
    if (!chosen.ok) return { status: "error", message: chosen.message };
    governedDefinitionId = chosen.definitionId;
    initialStatus = chosen.acknowledges
      ? LeaveRequestStatus.AWAITING_ACKNOWLEDGEMENT
      : LeaveRequestStatus.PENDING_APPROVAL;
    // Kept for return-to-duty and the leave category. No earlier-style steps
    // are written, so only one engine can ever act on the request.
    ({ snapshot: pipelineSnapshot, resolution: pipelineResolution } =
      await snapshotLeaveCategoryPipelineForEmployee({
        organizationId: targetEmployee.organizationId,
        employeeId: targetEmployee.id,
        category: leaveTypeMeta.category,
      }));
  } else {
    // employee profile → position default → org categoryPipelines
    const resolvedPipeline = await snapshotLeaveCategoryPipelineForEmployee({
      organizationId: targetEmployee.organizationId,
      employeeId: targetEmployee.id,
      category: leaveTypeMeta.category,
    });
    pipelineSnapshot = resolvedPipeline.snapshot;
    pipelineResolution = resolvedPipeline.resolution;

    const legacyResolved = await resolveLeaveCategoryPipelineAssignees({
      employeeId: targetEmployee.id,
      organizationId: targetEmployee.organizationId,
      steps: pipelineSnapshot.steps,
      subjectLabel:
        mode === "onBehalf"
          ? `${targetEmployee.firstName} ${targetEmployee.lastName}`
          : "You",
    });
    legacyAssignees = legacyResolved.ok ? legacyResolved.assignees : [];
    legacyRouteError = legacyResolved.ok ? null : legacyResolved.message;

    // Workflow engine: shadow by default (legacy route decides), or the
    // route itself when `workflow.engine.leaveMode` is AUTHORITATIVE.
    const engineSettings = await getWorkflowEngineSettings(
      targetEmployee.organizationId,
    );
    engineMode =
      engineSettings.leaveMode === "AUTHORITATIVE" ? "AUTHORITATIVE" : "SHADOW";
    try {
      engineRoute = await resolveLeaveEngineRoute({
        organizationId: targetEmployee.organizationId,
        employeeId: targetEmployee.id,
        category: leaveTypeMeta.category,
      });
    } catch (error) {
      console.error("Workflow engine route failed:", error);
      if (engineMode === "AUTHORITATIVE") {
        return {
          status: "error",
          message: "We couldn't work out who needs to approve this. Please try again. If it keeps happening, ask HR to check the approval settings.",
        };
      }
    }

    let resolved: { assignees: ResolvedPipelineAssignee[] };
    if (engineMode === "AUTHORITATIVE" && engineRoute) {
      if (!engineRoute.route.ok) {
        return { status: "error", message: engineRoute.route.message };
      }
      resolved = {
        assignees: engineRoute.route.steps.map(engineStepToPipelineAssignee),
      };
    } else {
      if (!legacyResolved.ok) {
        return {
          status: "error",
          message: legacyResolved.message,
        };
      }
      resolved = legacyResolved;
    }

    if (pipelineSnapshot.kind === "ACKNOWLEDGE") {
      initialStatus = LeaveRequestStatus.AWAITING_ACKNOWLEDGEMENT;
      acknowledgementCreates = resolved.assignees.map((assignee) => ({
        sequenceNumber: assignee.sequenceNumber,
        positionId: assignee.positionId,
        acknowledgerUserId: assignee.userId,
        acknowledgerEmployeeId: assignee.employeeId,
        status: "PENDING" as const,
      }));

      const first = resolved.assignees[0]!;
      firstStepNotify = {
        stepKind: "acknowledge",
        recipients: first.userId
          ? [
              {
                userId: first.userId,
                email: first.userEmail,
                name: first.userName,
              },
            ]
          : [],
        fallbackCapabilityCode: first.capabilityCode,
      };
    } else {
      initialStatus = LeaveRequestStatus.PENDING_APPROVAL;
      // Sequential approve: create only the first pending step; later steps
      // are created from pipelineSnapshot as prior steps approve.
      const first = resolved.assignees[0]!;
      approvalStepsCreate = [
        {
          stepNumber: first.sequenceNumber,
          approverUserId: first.userId,
          approverPositionId: first.positionId,
          status: "PENDING",
        },
      ];
      firstStepNotify = {
        stepKind: "approve",
        recipients: first.userId
          ? [
              {
                userId: first.userId,
                email: first.userEmail,
                name: first.userName,
              },
            ]
          : [],
        fallbackCapabilityCode: first.capabilityCode,
      };
    }
  }

  const metadata = await getAuditRequestMetadata(formData);

  try {
    const leaveRequest = await prisma.$transaction(async (transaction) => {
      // Request numbers are `count + 1`: serialise per org. The leave days
      // are checked again under the person's own lock (same as date changes).
      await lockAdvisoryXact(
        transaction,
        "leave-request-create",
        targetEmployee.organizationId,
      );
      const clash = await refuseLeaveClashInTransaction(transaction, {
        employeeId: targetEmployee.id,
        startDate: startDate!,
        endDate: endDate!,
        self: clashSelf,
      });
      if (clash) {
        throw new ConcurrentChangeError(clash);
      }
      // Two requests for one event at the same moment: count again under the lock.
      if (validated.event && !historicalRecord) {
        await refuseLeaveEventPastLimits(
          { employeeId: targetEmployee.id, contractId: validated.contractId, leaveTypeId: validated.leaveTypeId, startDate: startDate!, endDate: endDate!, quantity: Number(validated.requestedQuantity.toString()) },
          validated.event,
          transaction,
        );
      }

      const sequence =
        (await transaction.leaveRequest.count({
          where: {
            organizationId: targetEmployee.organizationId,
          },
        })) + 1;

      const requestNumber = buildRequestNumber(sequence);

      // vacationSliceQuantity requires prisma generate after the schema lands.
      const created = await transaction.leaveRequest.create({
        data: {
          organizationId: targetEmployee.organizationId,
          employeeId: targetEmployee.id,
          contractId: validated.contractId,
          leaveTypeId: validated.leaveTypeId,
          leaveTypeLabel,
          leaveBalanceId: validated.leaveBalanceId,
          requestNumber,
          startDate: startDate!,
          endDate: endDate!,
          requestedQuantity: validated.requestedQuantity,
          // Sick leave past the balance: the extended part (not from the balance).
          extendedQuantity: validated.sick?.extendedQuantity ?? null,
          extendedFrom: validated.sick?.extendedFrom ?? null,
          // Persisted at create so later approve/reject/cancel do not re-read year rows.
          vacationSliceQuantity: validated.vacationSliceQuantity,
          linkedLeaveTypeId: validated.linkedLeaveTypeId,
          ownBalanceQuantity: validated.ownBalanceQuantity,
          reason,
          employeeComment,
          shortNoticeReason: validated.shortNotice?.reason ?? null,
          shortNoticeDaysGiven: validated.shortNotice?.daysGiven ?? null,
          coverEmployeeId,
          status: initialStatus,
          submittedAt: new Date(),
          ...(physicalDocumentReceived
            ? {
                physicalDocumentReceivedAt: new Date(),
                physicalDocumentReceivedByUserId: actorUser.id,
                physicalDocumentNote,
              }
            : {}),
          pipelineSnapshot: pipelineSnapshot
            ? (pipelineSnapshot as unknown as Prisma.InputJsonValue)
            : undefined,
          returnToDutyRequired: pipelineSnapshot?.returnToDutyRequired === true,
          evaluation: validated.evaluation as unknown as Prisma.InputJsonValue,
          ...(historicalRecord
            ? {
                approvedAt: new Date(),
                finalDecisionByUserId: actorUser.id,
                finalDecisionComment:
                  "Recorded as past approved leave during cutover.",
              }
            : {}),
          createdByUserId: actorUser.id,
          days: {
            create: validated.days.map((day) => ({
              leaveDate: day.leaveDate,
              quantity: day.quantity,
              isWorkingDay: day.isWorkingDay,
              isPublicHoliday: day.isPublicHoliday,
              portion: day.portion ?? null,
            })),
          },
          ...(approvalStepsCreate.length > 0
            ? {
                approvalSteps: {
                  create: approvalStepsCreate,
                },
              }
            : {}),
          ...(acknowledgementCreates.length > 0
            ? {
                acknowledgements: {
                  create: acknowledgementCreates,
                },
              }
            : {}),
        } as Parameters<typeof transaction.leaveRequest.create>[0]["data"] & {
          vacationSliceQuantity?: Prisma.Decimal | null;
        },
        include: {
          leaveType: {
            select: {
              name: true,
              code: true,
              category: true,
            },
          },
        },
      });

      if (validated.event) {
        const { eventKindId, relationship, eventDate, note } = validated.event.answer;
        await transaction.leaveRequestEvent.create({
          data: { leaveRequestId: created.id, eventKindId, relationship, eventDate: eventDate ? new Date(`${eventDate}T00:00:00.000Z`) : null, note, statement: validated.event.answer.confirmed ? (validated.event.kind.statement ?? null) : null },
        });
      }

      // Said with sick leave only, and kept out of the request itself: the
      // officers deciding never read it.
      if (workInjury && created.leaveType.category === "SICK") {
        await transaction.leaveInjuryReport.create({ data: { leaveRequestId: created.id, details: injuryDetails, reportedByUserId: actorUser.id } });
        injuryReported = true;
      }

      if (attachmentFile) {
        const stored = await storeLeaveAttachmentFile({
          employee: targetEmployee,
          leaveRequestId: created.id,
          file: attachmentFile,
        });

        await transaction.leaveAttachment.create({
          data: {
            leaveRequestId: created.id,
            fileName: stored.fileName,
            storageKey: stored.storageKey,
            mimeType: stored.mimeType,
            fileSize: stored.fileSize,
            uploadedByUserId: actorUser.id,
          },
        });
      }

      const sickCase = await linkSickCase(transaction, {
        organizationId: targetEmployee.organizationId,
        employeeId: targetEmployee.id,
        leaveRequestId: created.id,
        startDate: startDate!,
        sick: validated.sick,
        actorUserId: actorUser.id,
      });

      // Extended sick days take nothing from the balance.
      const drawnQuantity = balanceQuantity({ requestedQuantity: validated.requestedQuantity, extendedQuantity: validated.sick?.extendedQuantity ?? null, ownBalanceQuantity: validated.ownBalanceQuantity });

      if (validated.leaveBalanceId && drawnQuantity.gt(0)) {
        const balance = await transaction.employeeLeaveBalance.findUnique({
          where: {
            id: validated.leaveBalanceId,
          },
          select: {
            id: true,
            reserved: true,
            taken: true,
            availableBalance: true,
          },
        });

        if (!balance) {
          throw new Error(
            "We couldn't find the leave balance for this request. Refresh the page, or ask HR to check the balance.",
          );
        }

        const snapshot = {
          reserved: balance.reserved.toString(),
          taken: balance.taken.toString(),
          availableBalance: balance.availableBalance.toString(),
        };
        const quantity = drawnQuantity.toString();
        const next = historicalRecord
          ? applyLeaveTakeDirect(snapshot, quantity)
          : applyLeaveReserve(snapshot, quantity);

        const balanceResult = await transaction.employeeLeaveBalance.updateMany(
          {
            where: {
              id: balance.id,
              reserved: balance.reserved,
              taken: balance.taken,
              availableBalance: balance.availableBalance,
            },
            data: {
              reserved: new Prisma.Decimal(next.reserved),
              taken: new Prisma.Decimal(next.taken),
              availableBalance: new Prisma.Decimal(next.availableBalance),
              lastCalculatedAt: new Date(),
            },
          },
        );

        if (balanceResult.count !== 1) {
          throw new Error(
            "Someone else changed this leave balance at the same time. Refresh the page and try again.",
          );
        }

        await transaction.leaveBalanceTransaction.create({
          data: {
            employeeId: targetEmployee.id,
            contractId: validated.contractId,
            leaveTypeId: validated.leaveTypeId,
            leaveBalanceId: balance.id,
            transactionType: historicalRecord
              ? LeaveBalanceTransactionType.LEAVE_TAKEN
              : LeaveBalanceTransactionType.REQUEST_RESERVED,
            quantity: drawnQuantity,
            balanceBefore: balance.availableBalance,
            balanceAfter: new Prisma.Decimal(next.availableBalance),
            effectiveDate: startDate!,
            referenceType: "LeaveRequest",
            referenceId: created.id,
            description: historicalRecord
              ? `Historical leave taken for request ${requestNumber}.`
              : `Reserved leave for request ${requestNumber}.`,
            createdByUserId: actorUser.id,
          },
        });
      }

      // Same movement on vacation for vacationSliceQuantity only (slice of vacation).
      if (validated.vacationSliceQuantity != null) {
        await applyVacationSliceBalanceMovement({
          transaction,
          movement: historicalRecord ? "takeDirect" : "reserve",
          vacationSliceQuantity: validated.vacationSliceQuantity,
          vacationLeaveBalanceId: validated.vacationLeaveBalanceId,
          employeeId: targetEmployee.id,
          contractId: validated.contractId,
          organizationId: targetEmployee.organizationId,
          leaveRequestId: created.id,
          requestNumber,
          actorUserId: actorUser.id,
          effectiveDate: startDate!,
          description: historicalRecord
            ? `Historical vacation slice taken for personal leave request ${requestNumber}.`
            : `Reserved vacation slice for personal leave request ${requestNumber}.`,
        });
      }

      const actorLabel = `${actorUser.firstName} ${actorUser.lastName}`.trim();
      const auditDescription = historicalRecord
        ? `Recorded historical leave ${requestNumber} for ${targetEmployee.employeeNumber} by ${actorLabel}.`
        : mode === "onBehalf"
          ? `Submitted leave request ${requestNumber} on behalf of ${targetEmployee.employeeNumber} by ${actorLabel}.`
          : `Submitted leave request ${requestNumber} for ${targetEmployee.employeeNumber}.`;

      await transaction.auditEvent.create({
        data: {
          userId: actorUser.id,
          moduleKey: "hr",
          action: "CREATE",
          entityType: "LeaveRequest",
          entityId: created.id,
          description: auditDescription,
          newValues: {
            requestNumber,
            leaveTypeId: validated.leaveTypeId,
            contractId: validated.contractId,
            employeeId: targetEmployee.id,
            mode,
            historicalRecord,
            requestedOnBehalf:
              mode === "onBehalf"
                ? {
                    employeeId: targetEmployee.id,
                    employeeNumber: targetEmployee.employeeNumber,
                    byUserId: actorUser.id,
                    byUserName: actorLabel,
                  }
                : null,
            startDate: startDate!.toISOString(),
            endDate: endDate!.toISOString(),
            coverEmployeeId,
            requestedQuantity: validated.requestedQuantity.toString(),
            extendedQuantity: validated.sick?.extendedQuantity?.toString() ?? null,
            sickCase: sickCase ? { number: sickCase.caseNumber, opened: sickCase.opened } : null,
            status: initialStatus,
            pipelineKind: pipelineSnapshot?.kind ?? null,
            pipelineCategory: pipelineSnapshot?.category ?? null,
            pipelineSource: pipelineResolution?.source ?? null,
            pipelineProfileId: pipelineResolution?.profileId ?? null,
            pipelineProfileName: pipelineResolution?.profileName ?? null,
            approverUserId: approvalStepsCreate[0]?.approverUserId ?? null,
            acknowledgementCount: acknowledgementCreates.length,
          },
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });

      if (governedDefinitionId) {
        await startWorkflow(transaction, {
          subjectType: "LeaveRequest",
          subjectId: created.id,
          definitionId: governedDefinitionId,
          startedByUserId: actorUser.id,
          resubmissionOfSubjectId: resubmitOfLeaveRequestId,
        });
      }

      return created;
    }, { maxWait: 10_000, timeout: 30_000 });

    if (injuryReported) {
      try {
        const hr = (await findUsersWithPermission(targetEmployee.organizationId, "leave.manage")).filter((user) => user.id !== actorUser.id);
        if (hr.length > 0) {
          await createSystemNotification({
            title: "Leave needs HR to look at it",
            message: `Leave ${leaveRequest.requestNumber ?? "request"} has a private note for HR.`,
            severity: NotificationSeverity.INFORMATION,
            moduleKey: "hr",
            actionUrl: `/people/leave/${leaveRequest.id}`,
            relatedType: "LeaveRequest",
            relatedId: leaveRequest.id,
            recipients: hr.map((user) => ({ userId: user.id, email: user.email, name: `${user.firstName} ${user.lastName}` })),
          });
        }
      } catch (error) {
        console.error("The leave was sent, but HR could not be told of the private note:", error);
      }
    }

    if (!historicalRecord) {
      await afterLeaveChange({
        organizationId: targetEmployee.organizationId,
        leaveRequestId: leaveRequest.id,
        actorUserId: actorUser.id,
      });
    }

    if (!historicalRecord && engineRoute && pipelineSnapshot) {
      // Never throws: a failure here leaves the legacy request intact.
      await recordLeaveWorkflowStart({
        organizationId: targetEmployee.organizationId,
        leaveRequestId: leaveRequest.id,
        employeeId: targetEmployee.id,
        mode: engineMode,
        engine: engineRoute,
        legacySteps: legacyStepsFromAssignees(pipelineSnapshot.kind, legacyAssignees),
        legacyError: legacyRouteError,
        startedByUserId: actorUser.id,
        resubmissionOfSubjectId: resubmitOfLeaveRequestId,
      });
    }

    if (!historicalRecord && firstStepNotify) {
      const quantityLabel = leaveRequest.requestedQuantity.toString();
      const employeeDisplayName =
        mode === "onBehalf"
          ? `${targetEmployee.firstName} ${targetEmployee.lastName} (requested by ${actorUser.firstName} ${actorUser.lastName})`
          : `${targetEmployee.firstName} ${targetEmployee.lastName}`;

      await notifyLeaveStepAssignees({
        leaveRequestId: leaveRequest.id,
        organizationId: targetEmployee.organizationId,
        stepKind:
          firstStepNotify.stepKind === "acknowledge" ? "ACKNOWLEDGE" : "APPROVE",
        employeeDisplayName,
        leaveTypeName: leaveRequestTypeName(leaveRequest),
        requestNumber: leaveRequest.requestNumber,
        startDate: startDate!,
        endDate: endDate!,
        chargeableDays: quantityLabel,
        recipients: firstStepNotify.recipients.map((recipient) => ({
          userId: recipient.userId,
          email: recipient.email,
          name: recipient.name,
          sendEmail: Boolean(recipient.email),
        })),
        fallbackCapabilityCode: firstStepNotify.fallbackCapabilityCode,
        excludeUserIds: [actorUser.id],
      });
    }

    // Sent from a saved plan (Plan my leave): the plan is now this request.
    const planDraftId = formData.get("planDraftId");
    if (typeof planDraftId === "string" && planDraftId) {
      await prisma.leavePlanDraft.deleteMany({
        where: { id: planDraftId, createdByUserId: actorUser.id, employeeId: targetEmployee.id },
      });
    }

    revalidatePath("/people/leave");
    revalidatePath("/me/leave");
    revalidatePath("/me/leave/new");
    revalidatePath("/people/leave/new");
    revalidatePath("/people/leave/balances");
    revalidatePath(`/people/leave/${leaveRequest.id}`);
    revalidatePath("/notifications");

    redirect(`/people/leave/${leaveRequest.id}?sent=1`);
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "NEXT_REDIRECT") {
      throw error;
    }

    if (error instanceof LeaveEventError) {
      const message = eventRefusal(error);
      return { status: "error", message, fieldErrors: { [error.field]: message } };
    }

    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return {
        status: "error",
        message:
          "A leave request with this reference already exists. Try again.",
      };
    }

    console.error("Unable to create leave request:", error);

    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "The leave request could not be submitted.",
    };
  }
}
