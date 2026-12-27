import { confirmedProbationSelect } from "@/src/modules/hr/lib/probation-decision-where";
import { todayIsoDate } from "@/src/lib/today";
import { prisma } from "@/lib/prisma";
import { formatDisplayDate } from "@/src/lib/format";
import { getCachedProfileExtras } from "@/src/modules/hr/data/get-employee-record-summary";
import {
  requireAuthenticatedCapabilities,
  requirePeopleDirectoryAccess,
} from "@/src/modules/hr/data/require-people-access";
import { isCancelledLifecycleStatus } from "@/src/modules/hr/lib/employee-employment-span";
import {
  resolveEmployeeTimelineLinks,
  type EmployeeTimelineLinkMode,
} from "@/src/modules/hr/lib/employee-timeline-links";
import {
  contractLength,
  contractTerms,
  describeChangedFields,
  type HistoryContract,
  type HistoryEvent,
  type HistoryLeave,
} from "@/src/modules/hr/lib/employment-history";
import { getPrivateLeaveTypeIds, PRIVATE_LEAVE_TYPE } from "@/src/modules/hr/data/leave-event-access";
import { VACATION_LEAVE_TYPE_CODE } from "@/src/modules/hr/lib/vacation-forfeiture";
import { getProbationWarningDays } from "@/src/modules/hr/data/probation-warning";
import { DEFAULT_PROBATION_WARNING_DAYS } from "@/src/modules/hr/lib/probation-warning";

export type EmployeeTimelineEvent = HistoryEvent;

export type EmployeeTimelinePayload = {
  /** ISO day the history was read (the page's "today"). */
  today: string;
  hireDate: string | null;
  terminationDate: string | null;
  contracts: HistoryContract[];
  leaves: HistoryLeave[];
  events: HistoryEvent[];
  /** Null unless the viewer may see leave balances. */
  vacationAvailable: number | null;
  vacationAtRisk: { availableDays: number; contractEndDateIso: string } | null;
  /** The organisation's probation warning window (Settings → Employment setup). */
  probationWarningDays: number;
  links: { contracts: string };
};

/** What this viewer may see on the History tab (decided by the page). */
export type TimelineAccess = {
  /** Training, qualifications, certificates and finished appraisals. */
  development: boolean;
  /** Approved change requests (the employee and HR only). */
  changes: boolean;
  /** Vacation balance and days at risk (employee, manager, HR). */
  leaveBalance: boolean;
  /** Which leave was for an event: the person and HR. Others read "Leave". */
  privateLeave: boolean;
};

const emptyTimeline = (): EmployeeTimelinePayload => ({
  today: todayIsoDate(),
  hireDate: null,
  terminationDate: null,
  contracts: [],
  leaves: [],
  events: [],
  vacationAvailable: null,
  vacationAtRisk: null,
  probationWarningDays: DEFAULT_PROBATION_WARNING_DAYS,
  links: { contracts: "/me/contracts" },
});

function isoDay(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (typeof value === "string") return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

/** Leave shown in the activity list (and as ticks / "Leave booked"). */
const SHOWN_LEAVE = new Set(["APPROVED", "MANAGER_APPROVED", "RECEIVED", "SUBMITTED", "PENDING_APPROVAL", "AWAITING_ACKNOWLEDGEMENT"]);
const PENDING_LEAVE = new Set(["SUBMITTED", "PENDING_APPROVAL", "AWAITING_ACKNOWLEDGEMENT", "MANAGER_APPROVED"]);
const HIDDEN_CONTRACT = new Set(["DRAFT", "CANCELLED", "PENDING_APPROVAL"]);

function days(quantity: unknown): number | null {
  if (quantity == null) return null;
  const value = Number(String(quantity));
  return Number.isFinite(value) && value > 0 ? Math.round(value * 10) / 10 : null;
}

function plural(count: number, word: string): string {
  return `${count} ${count === 1 ? word : `${word}s`}`;
}

async function loadEmployeeTimeline(
  employeeId: string,
  linkMode: EmployeeTimelineLinkMode,
  access: TimelineAccess,
): Promise<EmployeeTimelinePayload> {
  const selfService = linkMode === "self";
  const visibleToSelf = selfService ? { employeeVisible: true } : undefined;
  const today = todayIsoDate();

  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: {
      id: true,
      organizationId: true,
      hireDate: true,
      terminationDate: true,
      previousPeriods: { orderBy: { startDate: "asc" }, select: { id: true, startDate: true, endDate: true, jobTitle: true, departmentName: true } },
      contracts: {
        orderBy: { startDate: "desc" },
        take: 30,
        select: {
          id: true,
          status: true,
          changeType: true,
          isCurrent: true,
          startDate: true,
          endDate: true,
          probationEndDate: true,
          probationDecisions: confirmedProbationSelect,
          jobTitle: true,
        },
      },
      leaveRequests: {
        orderBy: { startDate: "desc" },
        take: 80,
        select: {
          id: true,
          status: true,
          startDate: true,
          endDate: true,
          requestedQuantity: true,
          leaveTypeId: true,
          leaveType: { select: { name: true } },
        },
      },
      assetAssignments: {
        orderBy: { assignedAt: "desc" },
        take: 20,
        select: {
          id: true,
          assignedAt: true,
          returnedAt: true,
          asset: { select: { assetNumber: true, assetTag: true, modelName: true, description: true } },
        },
      },
      onboardingCases: {
        orderBy: { openedAt: "desc" },
        take: 8,
        select: { id: true, caseNumber: true, status: true, openedAt: true },
      },
      offboardingCases: {
        orderBy: { openedAt: "desc" },
        take: 8,
        select: { id: true, caseNumber: true, status: true, openedAt: true },
      },
      trainingRecords: access.development
        ? {
            where: visibleToSelf,
            orderBy: { completedAt: "desc" },
            take: 20,
            select: { id: true, courseName: true, provider: true, completedAt: true, expiryDate: true },
          }
        : false,
      qualificationDocuments: access.development
        ? {
            where: visibleToSelf,
            orderBy: { createdAt: "desc" },
            take: 20,
            select: { id: true, title: true, issuer: true, issueDate: true, year: true, createdAt: true },
          }
        : false,
      credentials: access.development
        ? {
            where: visibleToSelf,
            orderBy: { createdAt: "desc" },
            take: 20,
            select: { id: true, name: true, issuer: true, issueDate: true, expiryDate: true, createdAt: true },
          }
        : false,
      appraisals: access.development
        ? {
            // Finished appraisals only; drafts and reviews in progress stay on the Appraisals tab.
            where: { status: { in: ["EMPLOYEE_ACKNOWLEDGED", "COMPLETED"] } },
            orderBy: { periodEnd: "desc" },
            take: 20,
            select: { id: true, title: true, periodStart: true, periodEnd: true, completedAt: true, employeeAcknowledgedAt: true },
          }
        : false,
      correspondences: {
        where: selfService ? { employeeVisible: true } : undefined,
        orderBy: { effectiveDate: "desc" },
        take: 20,
        select: { id: true, title: true, effectiveDate: true, issueDate: true, status: true },
      },
    },
  });

  if (!employee) {
    return emptyTimeline();
  }

  const links = resolveEmployeeTimelineLinks(employee.id, linkMode);
  const events: HistoryEvent[] = [];
  const push = (event: HistoryEvent) => events.push(event);

  const contracts: HistoryContract[] = employee.contracts.map((row) => ({
    id: row.id,
    startDate: isoDay(row.startDate)!,
    endDate: isoDay(row.endDate),
    probationEndDate: isoDay(row.probationEndDate),
    probationConfirmed: row.probationDecisions.length > 0,
    status: row.status,
    changeType: row.changeType,
    isCurrent: row.isCurrent,
    jobTitle: row.jobTitle,
  }));
  const terms = contractTerms(contracts);
  const firstTerm = terms[0] ?? null;
  const hireDate = isoDay(employee.hireDate);
  // Joined: the hire date, or the first contract if it started earlier.
  const firstHire = isoDay(employee.previousPeriods[0]?.startDate ?? null) ?? hireDate;
  const startDate =
    firstHire && firstTerm ? (firstHire < firstTerm.startDate ? firstHire : firstTerm.startDate) : firstHire ?? firstTerm?.startDate ?? null;

  // Joining: one entry for the hire and the first contract.
  if (startDate) {
    push({
      id: `hire-${employee.id}`,
      at: startDate,
      kind: "hire",
      title: firstTerm ? `Joined as ${firstTerm.jobTitle}` : "Joined",
      detail: firstTerm
        ? [
            firstTerm.startDate !== startDate
              ? `First contract ${formatDisplayDate(firstTerm.startDate)}${firstTerm.endDate ? ` – ${formatDisplayDate(firstTerm.endDate)}` : ""}`
              : firstTerm.endDate
                ? `Initial contract to ${formatDisplayDate(firstTerm.endDate)}`
                : "Initial contract",
            firstTerm.probationEndDate ? `probation to ${formatDisplayDate(firstTerm.probationEndDate)}` : null,
          ]
            .filter(Boolean)
            .join(" · ")
        : "Employment start",
      href: firstTerm ? links.contract(firstTerm.id) : links.profile,
    });
  }

  for (const row of [...contracts].reverse()) {
    if (HIDDEN_CONTRACT.has(row.status) || row.id === firstTerm?.id) continue;
    const length = contractLength(row.startDate, row.endDate);
    let title: string;
    let detail: string;
    switch (row.changeType) {
      case "RENEWAL":
        title = length ? `Contract renewed · ${length}` : "Contract renewed";
        detail = [row.jobTitle, row.endDate ? `to ${formatDisplayDate(row.endDate)}` : null].filter(Boolean).join(" · ");
        break;
      case "EXTENSION":
        title = row.endDate ? `Contract extended to ${formatDisplayDate(row.endDate)}` : "Contract extended";
        detail = row.jobTitle;
        break;
      case "POSITION_CHANGE":
        title = `Position changed to ${row.jobTitle}`;
        detail = row.endDate ? `Contract to ${formatDisplayDate(row.endDate)}` : "";
        break;
      case "TERMINATION":
        title = "Contract ended early";
        detail = row.jobTitle;
        break;
      default:
        // Amendments and salary adjustments: no figures on the History tab.
        title = "Contract updated";
        detail = row.jobTitle;
    }
    if (row.status === "APPROVED" || row.status === "AWAITING_SIGNATURE") {
      detail = [detail, row.status === "APPROVED" ? "approved, not started" : "awaiting signature"].filter(Boolean).join(" · ");
    }
    push({ id: `contract-${row.id}`, at: row.startDate, kind: "contract", title, detail, href: links.contract(row.id) });
  }

  // Someone who left and came back: each time they left, and each return.
  employee.previousPeriods.forEach((period, i) => {
    push({ id: `left-${period.id}`, at: isoDay(period.endDate)!, kind: "termination", title: "Left the organisation", detail: [period.jobTitle, period.departmentName].filter(Boolean).join(" · ") || "Last day of employment", href: links.profile });
    const again = isoDay(employee.previousPeriods[i + 1]?.startDate ?? employee.hireDate);
    if (again) push({ id: `back-${period.id}`, at: again, kind: "hire", title: "Came back", detail: "Started again on the same record", href: links.profile });
  });

  const terminationDate = isoDay(employee.terminationDate);
  if (terminationDate) {
    push({
      id: `term-${employee.id}`,
      at: terminationDate,
      kind: "termination",
      title: "Left the organisation",
      detail: "Last day of employment",
      href: links.profile,
    });
  }

  const hiddenTypes: ReadonlySet<string> = access.privateLeave ? new Set() : await getPrivateLeaveTypeIds(employee.organizationId);
  const leaves: HistoryLeave[] = [];
  for (const row of employee.leaveRequests) {
    if (!SHOWN_LEAVE.has(row.status)) continue;
    const leave: HistoryLeave = {
      id: row.id,
      startDate: isoDay(row.startDate)!,
      endDate: isoDay(row.endDate)!,
      status: row.status,
      leaveTypeName: hiddenTypes.has(row.leaveTypeId) ? PRIVATE_LEAVE_TYPE.name : row.leaveType.name,
      days: days(row.requestedQuantity),
      href: links.leave(row.id),
    };
    leaves.push(leave);
    // Future leave shows under "Coming up", not in the past activity.
    if (leave.startDate > today) continue;
    const range = leave.startDate === leave.endDate
      ? formatDisplayDate(leave.startDate)
      : `${formatDisplayDate(leave.startDate)} – ${formatDisplayDate(leave.endDate)}`;
    push({
      id: `leave-${row.id}`,
      at: leave.startDate,
      kind: "leave",
      title: leave.days ? `${leave.leaveTypeName} · ${plural(leave.days, "day")}` : leave.leaveTypeName,
      detail: PENDING_LEAVE.has(row.status) && row.status !== "MANAGER_APPROVED" ? `${range} · waiting for approval` : range,
      href: leave.href,
    });
  }

  for (const row of employee.assetAssignments) {
    const name = row.asset.modelName || row.asset.description || "Asset";
    const tag = row.asset.assetTag || row.asset.assetNumber;
    const assetHref = links.assets;
    push({ id: `asset-${row.id}`, at: isoDay(row.assignedAt)!, kind: "asset", title: `Issued: ${name}`, detail: tag ?? "", href: assetHref });
    if (row.returnedAt) {
      push({ id: `asset-return-${row.id}`, at: isoDay(row.returnedAt)!, kind: "asset", title: `Returned: ${name}`, detail: tag ?? "", href: assetHref });
    }
  }

  for (const row of employee.onboardingCases) {
    if (isCancelledLifecycleStatus(row.status) || !links.onboarding) continue;
    push({ id: `onboard-${row.id}`, at: isoDay(row.openedAt)!, kind: "lifecycle", title: "Onboarding started", detail: [row.caseNumber, row.status.replaceAll("_", " ").toLowerCase()].filter(Boolean).join(" · "), href: links.onboarding });
  }
  for (const row of employee.offboardingCases) {
    if (isCancelledLifecycleStatus(row.status) || !links.offboarding) continue;
    push({ id: `offboard-${row.id}`, at: isoDay(row.openedAt)!, kind: "lifecycle", title: "Exit process started", detail: [row.caseNumber, row.status.replaceAll("_", " ").toLowerCase()].filter(Boolean).join(" · "), href: links.offboarding });
  }

  for (const note of employee.correspondences) {
    if (note.status === "DRAFT") continue;
    const at = isoDay(note.issueDate) ?? isoDay(note.effectiveDate);
    if (!at) continue;
    push({
      id: `corr-${note.id}`,
      at,
      kind: "correspondence",
      title: note.title || "Letter added",
      detail: "Employee file",
      href: selfService ? `${links.documents}/${note.id}` : links.documents,
    });
  }

  if (access.changes) {
    const changes = await prisma.employeeChangeRequest.findMany({
      where: { employeeId: employee.id, status: "APPROVED" },
      orderBy: { decidedAt: "desc" },
      take: 20,
      select: { id: true, kind: true, changes: true, decidedAt: true, createdAt: true },
    });
    for (const row of changes) {
      const at = isoDay(row.decidedAt) ?? isoDay(row.createdAt)!;
      push(
        row.kind === "BANK"
          ? { id: `change-${row.id}`, at, kind: "change", title: "Change approved: bank account", detail: "Pay goes to the new account", href: selfService ? "/me#update-details" : null }
          : { id: `change-${row.id}`, at, kind: "change", title: `Change approved: ${describeChangedFields(row.changes)}`, detail: "Requested by the employee · approved by HR", href: selfService ? "/me#update-details" : null },
      );
    }
  }

  const developmentHref = selfService ? "/me/qualifications" : links.documents;
  for (const record of employee.trainingRecords ?? []) {
    const at = isoDay(record.completedAt);
    if (!at) continue;
    const expires = isoDay(record.expiryDate);
    push({ id: `training-${record.id}`, at, kind: "training", title: `Training: ${record.courseName}`, detail: [record.provider, expires ? `valid until ${formatDisplayDate(expires)}` : null].filter(Boolean).join(" · "), href: developmentHref });
  }
  for (const doc of employee.qualificationDocuments ?? []) {
    const at = isoDay(doc.issueDate) ?? (doc.year ? `${doc.year}-01-01` : null) ?? isoDay(doc.createdAt)!;
    push({ id: `qualification-${doc.id}`, at, kind: "qualification", title: doc.title, detail: doc.issuer ?? "", href: developmentHref });
  }
  for (const credential of employee.credentials ?? []) {
    const at = isoDay(credential.issueDate) ?? isoDay(credential.createdAt)!;
    const expires = isoDay(credential.expiryDate);
    push({ id: `credential-${credential.id}`, at, kind: "qualification", title: `Certificate: ${credential.name}`, detail: [credential.issuer, expires ? `valid until ${formatDisplayDate(expires)}` : null].filter(Boolean).join(" · "), href: developmentHref });
  }
  for (const appraisal of employee.appraisals ?? []) {
    const at = isoDay(appraisal.completedAt) ?? isoDay(appraisal.employeeAcknowledgedAt) ?? isoDay(appraisal.periodEnd)!;
    push({
      id: `appraisal-${appraisal.id}`,
      at,
      kind: "appraisal",
      title: `Appraisal: ${appraisal.title}`,
      detail: [isoDay(appraisal.periodStart), isoDay(appraisal.periodEnd)].filter(Boolean).map((value) => formatDisplayDate(value)).join(" – "),
      href: selfService ? `/me/appraisals/${appraisal.id}` : `/people/employees/${employee.id}/appraisals/${appraisal.id}`,
    });
  }

  let vacationAvailable: number | null = null;
  let vacationAtRisk: EmployeeTimelinePayload["vacationAtRisk"] = null;
  if (access.leaveBalance) {
    // Same source as the record's Quick facts: this leave year's balance.
    const extras = await getCachedProfileExtras(employee.id);
    const vacation = extras.leaveBalances.find((row) => row.leaveTypeCode === VACATION_LEAVE_TYPE_CODE);
    vacationAvailable = vacation ? Math.max(0, days(vacation.availableBalance) ?? 0) : null;
    const warning = extras.vacationForfeitureWarning;
    vacationAtRisk = warning ? { availableDays: warning.availableDays, contractEndDateIso: warning.contractEndDateIso } : null;
  }

  return {
    today,
    hireDate,
    terminationDate,
    contracts,
    leaves,
    events,
    vacationAvailable,
    vacationAtRisk,
    probationWarningDays: await getProbationWarningDays(employee.organizationId),
    links: { contracts: links.contracts },
  };
}

/** HR directory / manager view of a specific employee. */
export async function getEmployeeTimeline(
  employeeId: string,
  options: { isDirectManager: boolean },
): Promise<EmployeeTimelinePayload> {
  await requirePeopleDirectoryAccess();
  const capabilities = await requireAuthenticatedCapabilities();
  const canManage = capabilities.can("people.manage");
  return loadEmployeeTimeline(employeeId, "people", {
    // The employee file and the Appraisals tab are HR's, so only HR sees them here.
    development: canManage,
    changes: canManage,
    leaveBalance: canManage || options.isDirectManager,
    privateLeave: capabilities.can("leave.manage"),
  });
}

/**
 * Self-service history for the signed-in user's linked employee.
 * Resolves employee id from session capabilities (never from route params).
 */
export async function getMeEmployeeTimeline(): Promise<EmployeeTimelinePayload> {
  const capabilities = await requireAuthenticatedCapabilities();

  if (!capabilities.can("people.profile.view_own") || !capabilities.employeeId) {
    return emptyTimeline();
  }

  return loadEmployeeTimeline(capabilities.employeeId, "self", { development: true, changes: true, leaveBalance: true, privateLeave: true });
}
