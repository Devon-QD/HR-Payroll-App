import { prisma } from "@/lib/prisma";
import { formatDisplayDate } from "@/src/lib/format";
import {
  requireAuthenticatedCapabilities,
  requirePeopleDirectoryAccess,
} from "@/src/modules/hr/data/require-people-access";
import {
  filterTimelineActivityEvents,
  isCancelledLifecycleStatus,
  isPlottableLeaveStatus,
  type EmploymentSpanLeaveInput,
  type EmploymentSpanLifecycleInput,
  type EmploymentSpanRenewalInput,
} from "@/src/modules/hr/lib/employee-employment-span";
import {
  resolveEmployeeTimelineLinks,
  type EmployeeTimelineLinkMode,
} from "@/src/modules/hr/lib/employee-timeline-links";

export type EmployeeTimelineEvent = {
  id: string;
  at: string;
  atLabel: string;
  kind:
    | "hire"
    | "contract"
    | "leave"
    | "asset"
    | "lifecycle"
    | "correspondence"
    | "training"
    | "qualification"
    | "appraisal"
    | "termination";
  title: string;
  detail: string;
  href: string | null;
  /** Present for lifecycle / leave rows — used to filter cancelled cases. */
  status?: string | null;
};

export type EmployeeTimelinePayload = {
  events: EmployeeTimelineEvent[];
  leaves: EmploymentSpanLeaveInput[];
  renewals: EmploymentSpanRenewalInput[];
  lifecycle: EmploymentSpanLifecycleInput[];
};

const EMPTY_TIMELINE: EmployeeTimelinePayload = {
  events: [],
  leaves: [],
  renewals: [],
  lifecycle: [],
};

function isoDay(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (typeof value === "string") return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

/** Training, qualifications, certificates and appraisals on the timeline. */
type TimelineExtras = { development: boolean };

async function loadEmployeeTimeline(
  employeeId: string,
  linkMode: EmployeeTimelineLinkMode,
  extras: TimelineExtras = { development: false },
): Promise<EmployeeTimelinePayload> {
  const selfService = linkMode === "self";
  const visibleToSelf = selfService ? { employeeVisible: true } : undefined;

  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: {
      id: true,
      hireDate: true,
      terminationDate: true,
      contracts: {
        orderBy: { startDate: "desc" },
        take: 20,
        select: {
          id: true,
          contractNumber: true,
          status: true,
          changeType: true,
          isCurrent: true,
          startDate: true,
          endDate: true,
          jobTitle: true,
          activatedAt: true,
          createdAt: true,
        },
      },
      leaveRequests: {
        orderBy: { startDate: "desc" },
        take: 40,
        select: {
          id: true,
          requestNumber: true,
          status: true,
          startDate: true,
          endDate: true,
          submittedAt: true,
          leaveType: {
            select: { name: true, code: true, colour: true, category: true },
          },
        },
      },
      assetAssignments: {
        orderBy: { assignedAt: "desc" },
        take: 10,
        select: {
          id: true,
          assignedAt: true,
          returnedAt: true,
          asset: {
            select: {
              assetNumber: true,
              assetTag: true,
              modelName: true,
              description: true,
            },
          },
        },
      },
      onboardingCases: {
        orderBy: { openedAt: "desc" },
        take: 8,
        select: {
          id: true,
          caseType: true,
          caseNumber: true,
          status: true,
          openedAt: true,
        },
      },
      offboardingCases: {
        orderBy: { openedAt: "desc" },
        take: 8,
        select: {
          id: true,
          caseNumber: true,
          status: true,
          openedAt: true,
          reasonCode: true,
        },
      },
      trainingRecords: extras.development
        ? {
            where: visibleToSelf,
            orderBy: { completedAt: "desc" },
            take: 20,
            select: { id: true, courseName: true, provider: true, completedAt: true, expiryDate: true },
          }
        : false,
      qualificationDocuments: extras.development
        ? {
            where: visibleToSelf,
            orderBy: { createdAt: "desc" },
            take: 20,
            select: { id: true, title: true, issuer: true, issueDate: true, year: true, createdAt: true },
          }
        : false,
      credentials: extras.development
        ? {
            where: visibleToSelf,
            orderBy: { createdAt: "desc" },
            take: 20,
            select: { id: true, name: true, issuer: true, issueDate: true, expiryDate: true, createdAt: true },
          }
        : false,
      appraisals: extras.development
        ? {
            // Finished appraisals only; drafts and reviews in progress stay on the Appraisals tab.
            where: { status: { in: ["EMPLOYEE_ACKNOWLEDGED", "COMPLETED"] } },
            orderBy: { periodEnd: "desc" },
            take: 20,
            select: { id: true, title: true, status: true, periodStart: true, periodEnd: true, completedAt: true, employeeAcknowledgedAt: true },
          }
        : false,
      correspondences: {
        where: selfService
          ? {
              employeeVisible: true,
            }
          : undefined,
        orderBy: { effectiveDate: "desc" },
        take: 10,
        select: {
          id: true,
          title: true,
          effectiveDate: true,
          issueDate: true,
          status: true,
        },
      },
    },
  });

  if (!employee) {
    return EMPTY_TIMELINE;
  }

  const links = resolveEmployeeTimelineLinks(employee.id, linkMode);
  const events: EmployeeTimelineEvent[] = [];

  {
    // SoT: prefer earliest current/live contract start when available.
    const currentContractStart =
      employee.contracts.find((row) => row.isCurrent)?.startDate ?? null;
    const startAt =
      isoDay(currentContractStart) ?? isoDay(employee.hireDate);
    if (startAt) {
      events.push({
        id: `hire-${employee.id}`,
        at: startAt,
        atLabel: formatDisplayDate(startAt),
        kind: "hire",
        title: currentContractStart ? "Contract start" : "Hired",
        detail: currentContractStart
          ? "Employment hire date from contract"
          : "Employment start",
        href: links.contracts,
      });
    }
  }

  if (employee.terminationDate) {
    const at = isoDay(employee.terminationDate)!;
    events.push({
      id: `term-${employee.id}`,
      at,
      atLabel: formatDisplayDate(at),
      kind: "termination",
      title: "Employment ended",
      detail: "Termination date on employee record",
      href: links.profile,
    });
  }

  const renewals: EmploymentSpanRenewalInput[] = [];

  for (const contract of employee.contracts) {
    const at =
      isoDay(contract.activatedAt) ??
      isoDay(contract.startDate) ??
      isoDay(contract.createdAt)!;
    events.push({
      id: `contract-${contract.id}`,
      at,
      atLabel: formatDisplayDate(at),
      kind: "contract",
      title: `${contract.status.replaceAll("_", " ")} · ${contract.jobTitle}`,
      detail: [
        contract.contractNumber,
        contract.changeType,
        contract.endDate ? `Ends ${formatDisplayDate(contract.endDate)}` : null,
      ]
        .filter(Boolean)
        .join(" · "),
      href: links.contract(contract.id),
      status: contract.status,
    });

    if (
      (contract.changeType === "RENEWAL" ||
        contract.changeType === "EXTENSION") &&
      contract.status !== "CANCELLED" &&
      contract.status !== "DRAFT"
    ) {
      renewals.push({
        id: contract.id,
        startDate: isoDay(contract.startDate)!,
        changeType: contract.changeType,
        status: contract.status,
        jobTitle: contract.jobTitle,
        href: links.contract(contract.id),
      });
    }
  }

  const leaves: EmploymentSpanLeaveInput[] = [];

  for (const leave of employee.leaveRequests) {
    const startDate = isoDay(leave.startDate)!;
    const endDate = isoDay(leave.endDate)!;
    const at = isoDay(leave.submittedAt) ?? startDate;
    const href = links.leave(leave.id);

    if (isPlottableLeaveStatus(leave.status)) {
      leaves.push({
        id: leave.id,
        startDate,
        endDate,
        status: leave.status,
        leaveTypeName: leave.leaveType.name,
        leaveTypeCode: leave.leaveType.code,
        leaveTypeColour: leave.leaveType.colour,
        leaveTypeCategory: leave.leaveType.category,
        href,
      });
    }

    // Keep non-cancelled leave history in the activity list.
    if (
      leave.status === "CANCELLED" ||
      leave.status === "WITHDRAWN" ||
      leave.status === "DRAFT"
    ) {
      continue;
    }

    events.push({
      id: `leave-${leave.id}`,
      at,
      atLabel: formatDisplayDate(at),
      kind: "leave",
      title: `${leave.leaveType.name} · ${leave.status.replaceAll("_", " ")}`,
      detail: `${formatDisplayDate(leave.startDate)} – ${formatDisplayDate(leave.endDate)}${
        leave.requestNumber ? ` · ${leave.requestNumber}` : ""
      }`,
      href,
      status: leave.status,
    });
  }

  for (const assignment of employee.assetAssignments) {
    const at = isoDay(assignment.assignedAt)!;
    events.push({
      id: `asset-${assignment.id}`,
      at,
      atLabel: formatDisplayDate(at),
      kind: "asset",
      title: assignment.returnedAt ? "Asset returned" : "Asset assigned",
      detail: [
        assignment.asset.assetTag || assignment.asset.assetNumber,
        assignment.asset.modelName || assignment.asset.description,
      ]
        .filter(Boolean)
        .join(" · "),
      href: links.assets,
    });
  }

  const lifecycle: EmploymentSpanLifecycleInput[] = [];

  for (const row of employee.onboardingCases) {
    if (isCancelledLifecycleStatus(row.status)) continue;
    const at = isoDay(row.openedAt)!;
    const href = links.onboarding;
    const label = [row.caseNumber, row.caseType].filter(Boolean).join(" · ");
    lifecycle.push({
      id: row.id,
      kind: "onboarding",
      openedAt: at,
      status: row.status,
      label,
      href,
    });
    events.push({
      id: `onboard-${row.id}`,
      at,
      atLabel: formatDisplayDate(at),
      kind: "lifecycle",
      title: `Onboarding · ${row.status}`,
      detail: label,
      href,
      status: row.status,
    });
  }

  for (const row of employee.offboardingCases) {
    if (isCancelledLifecycleStatus(row.status)) continue;
    const at = isoDay(row.openedAt)!;
    const href = links.offboarding;
    const label = [row.caseNumber, row.reasonCode].filter(Boolean).join(" · ");
    lifecycle.push({
      id: row.id,
      kind: "offboarding",
      openedAt: at,
      status: row.status,
      label,
      href,
    });
    events.push({
      id: `offboard-${row.id}`,
      at,
      atLabel: formatDisplayDate(at),
      kind: "lifecycle",
      title: `Offboarding · ${row.status}`,
      detail: label,
      href,
      status: row.status,
    });
  }

  for (const note of employee.correspondences) {
    const at = isoDay(note.issueDate) ?? isoDay(note.effectiveDate)!;
    events.push({
      id: `corr-${note.id}`,
      at,
      atLabel: formatDisplayDate(at),
      kind: "correspondence",
      title: note.title || "Correspondence",
      detail: note.status.replaceAll("_", " "),
      href: selfService
        ? `${links.documents}/${note.id}`
        : links.documents,
      status: note.status,
    });
  }

  const developmentHref = selfService ? "/me/qualifications" : links.documents;
  const range = (from: string | null, to: string | null) =>
    [from ? formatDisplayDate(from) : null, to ? formatDisplayDate(to) : null].filter(Boolean).join(" – ");

  for (const record of employee.trainingRecords ?? []) {
    const at = isoDay(record.completedAt)!;
    const expires = isoDay(record.expiryDate);
    events.push({
      id: `training-${record.id}`,
      at,
      atLabel: formatDisplayDate(at),
      kind: "training",
      title: `Training completed: ${record.courseName}`,
      detail: [record.provider, expires ? `valid until ${formatDisplayDate(expires)}` : null].filter(Boolean).join(" · "),
      href: developmentHref,
    });
  }

  for (const doc of employee.qualificationDocuments ?? []) {
    const at = isoDay(doc.issueDate) ?? (doc.year ? `${doc.year}-01-01` : null) ?? isoDay(doc.createdAt)!;
    events.push({
      id: `qualification-${doc.id}`,
      at,
      atLabel: doc.issueDate ? formatDisplayDate(at) : doc.year ? String(doc.year) : formatDisplayDate(at),
      kind: "qualification",
      title: `Qualification: ${doc.title}`,
      detail: doc.issuer ?? "",
      href: developmentHref,
    });
  }

  for (const credential of employee.credentials ?? []) {
    const at = isoDay(credential.issueDate) ?? isoDay(credential.createdAt)!;
    const expires = isoDay(credential.expiryDate);
    events.push({
      id: `credential-${credential.id}`,
      at,
      atLabel: formatDisplayDate(at),
      kind: "qualification",
      title: `Certificate: ${credential.name}`,
      detail: [credential.issuer, expires ? `valid until ${formatDisplayDate(expires)}` : null].filter(Boolean).join(" · "),
      href: developmentHref,
    });
  }

  for (const appraisal of employee.appraisals ?? []) {
    const at = isoDay(appraisal.completedAt) ?? isoDay(appraisal.employeeAcknowledgedAt) ?? isoDay(appraisal.periodEnd)!;
    events.push({
      id: `appraisal-${appraisal.id}`,
      at,
      atLabel: formatDisplayDate(at),
      kind: "appraisal",
      title: `Appraisal: ${appraisal.title}`,
      detail: range(isoDay(appraisal.periodStart), isoDay(appraisal.periodEnd)),
      href: selfService ? `/me/appraisals/${appraisal.id}` : `/people/employees/${employee.id}/appraisals/${appraisal.id}`,
      status: appraisal.status,
    });
  }

  const filteredEvents = filterTimelineActivityEvents(events).sort((a, b) =>
    a.at < b.at ? 1 : a.at > b.at ? -1 : 0,
  );

  return {
    events: filteredEvents,
    leaves,
    renewals,
    lifecycle,
  };
}

/** HR directory / manage timeline for a specific employee. */
export async function getEmployeeTimeline(
  employeeId: string,
): Promise<EmployeeTimelinePayload> {
  await requirePeopleDirectoryAccess();
  const capabilities = await requireAuthenticatedCapabilities();
  // Training, qualifications and appraisals: the employee file and the
  // Appraisals tab are HR's (people.manage), so only HR sees them here.
  return loadEmployeeTimeline(employeeId, "people", { development: capabilities.can("people.manage") });
}

/**
 * Self-service timeline for the signed-in user's linked employee.
 * Resolves employee id from session capabilities (never from route params).
 */
export async function getMeEmployeeTimeline(): Promise<EmployeeTimelinePayload> {
  const capabilities = await requireAuthenticatedCapabilities();

  if (!capabilities.can("people.profile.view_own") || !capabilities.employeeId) {
    return EMPTY_TIMELINE;
  }

  return loadEmployeeTimeline(capabilities.employeeId, "self", { development: true });
}
