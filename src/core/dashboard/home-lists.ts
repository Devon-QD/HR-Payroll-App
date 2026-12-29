import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { OPEN_LEAVING_STATUSES, RENEWAL_IN_PROGRESS_STATUSES } from "@/src/core/dashboard/contract-end-rules";
import { requestCache } from "@/src/lib/request-memo";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { todayIsoDate } from "@/src/lib/today";
import { getDocumentReminders } from "@/src/modules/hr/data/document-reminders";
import { getExpiringDocuments, type ExpiringDocument } from "@/src/modules/hr/data/get-expiring-documents";
import { addIsoDays, DOCUMENT_HOME_DAYS } from "@/src/modules/hr/lib/document-expiry";
import { FIELD_LABELS } from "@/src/modules/hr/lib/employee-change-request";
import { resolveEmployeePositionTitle } from "@/src/modules/hr/lib/employee-position";
import { probationDecisionsFromDate, probationUndecidedWhere } from "@/src/modules/hr/lib/probation-decision-where";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { getStockAccess } from "@/src/modules/inventory/data/inventory-access";
import { getStockRequestsWaiting, NO_STOCK_REQUESTS, type StockRequestsWaiting } from "@/src/modules/inventory/data/get-request-counts";

/**
 * The lists Home and To do both show. One loader each, so the two always
 * agree, and To do (and the menu counts, checked every 30 s) can read them
 * without building the rest of Home.
 */

export function startOfUtcDay(value = new Date()): Date {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

export function addUtcDays(value: Date, days: number): Date {
  const next = new Date(value);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

export function daysBetween(from: Date, to: Date): number {
  return Math.ceil((to.getTime() - from.getTime()) / (1000 * 60 * 60 * 24));
}

/** The signed-in person as Home sees them; null when signed out. */
export async function getHomeViewer() {
  const [capabilities, user] = await Promise.all([getUserCapabilities(), getCurrentUser()]);
  if (!capabilities || !user || user.id !== capabilities.userId) return null;
  return {
    capabilities,
    user,
    organizationId: user.employee?.organizationId ?? user.organizationId ?? null,
    canViewContracts: capabilities.canAny("contracts.view", "contracts.manage", "people.manage"),
    canDecideProbation: capabilities.canAny("contracts.manage", "people.manage"),
    canViewPeople: capabilities.canAny("people.directory.view", "people.manage"),
    canViewPayroll: capabilities.canAny("payroll.view", "payroll.manage", "payroll.setup"),
  };
}

/** Current contracts ending within 90 days (or already past their end). */
export function contractsExpiringWhere(organizationId: string | null, today: Date): Prisma.EmploymentContractWhereInput {
  return {
    isCurrent: true,
    endDate: { not: null, lte: addUtcDays(today, 90) },
    employee: {
      ...staffOnlyEmployeeWhere(),
      ...(organizationId ? { organizationId } : {}),
    },
  };
}

/** Current contracts whose probation still needs a decision, now or later. Stays until someone decides, even after the date. */
export function probationWaitingWhere(organizationId: string | null): Prisma.EmploymentContractWhereInput {
  return {
    isCurrent: true,
    status: "ACTIVE",
    probationEndDate: { gte: probationDecisionsFromDate },
    ...probationUndecidedWhere,
    employee: {
      ...staffOnlyEmployeeWhere(),
      ...(organizationId ? { organizationId } : {}),
    },
  };
}

const contractEmployeeSelect = {
  firstName: true,
  lastName: true,
  position: { select: { title: true } },
  assignments: {
    where: { isCurrent: true },
    take: 1,
    select: { position: { select: { title: true } } },
  },
} satisfies Prisma.EmployeeSelect;

function contractPositionTitle(row: {
  jobTitle: string;
  employee: { position: { title: string } | null; assignments: { position: { title: string } | null }[] };
}): string {
  return (
    resolveEmployeePositionTitle({
      assignmentPositionTitle: row.employee.assignments[0]?.position?.title,
      positionTitle: row.employee.position?.title,
      contractJobTitle: row.jobTitle,
    }) ?? row.jobTitle
  );
}

export type HomeContractExpiring = {
  id: string;
  employeeId: string;
  employeeName: string;
  endDate: string;
  daysUntilExpiry: number;
  positionTitle: string;
  /** Already decided: their leaving is started, or a renewal is on its way. */
  settled?: "leaving" | "renewing" | null;
};

/** The first eight, soonest first. Empty without access to contracts. */
export const getHomeContractsExpiring = requestCache(async (): Promise<HomeContractExpiring[]> => {
  const viewer = await getHomeViewer();
  if (!viewer?.canViewContracts) return [];
  const today = startOfUtcDay();
  const rows = await prisma.employmentContract.findMany({
    where: contractsExpiringWhere(viewer.organizationId, today),
    orderBy: { endDate: "asc" },
    take: 8,
    select: {
      id: true,
      endDate: true,
      jobTitle: true,
      employeeId: true,
      employee: {
        select: {
          ...contractEmployeeSelect,
          _count: { select: { offboardingCases: { where: { status: { in: [...OPEN_LEAVING_STATUSES] } } } } },
        },
      },
      _count: {
        select: {
          amendments: {
            where: {
              changeType: { in: ["RENEWAL", "EXTENSION"] },
              status: { in: [...RENEWAL_IN_PROGRESS_STATUSES] },
            },
          },
        },
      },
    },
  });
  return rows
    .filter((contract) => contract.endDate)
    .map((contract) => ({
      id: contract.id,
      employeeId: contract.employeeId,
      employeeName: `${contract.employee.firstName} ${contract.employee.lastName}`,
      endDate: contract.endDate!.toISOString().slice(0, 10),
      daysUntilExpiry: daysBetween(today, contract.endDate!),
      positionTitle: contractPositionTitle(contract),
      settled:
        contract.employee._count.offboardingCases > 0
          ? ("leaving" as const)
          : contract._count.amendments > 0
            ? ("renewing" as const)
            : null,
    }));
});

export type HomeProbationEnding = {
  id: string;
  employeeId: string;
  employeeName: string;
  probationEndDate: string;
  daysUntilEnd: number;
  positionTitle: string;
};

/** The first eight, soonest first. Empty without access to contracts. */
export const getHomeProbationsEnding = requestCache(async (): Promise<HomeProbationEnding[]> => {
  const viewer = await getHomeViewer();
  if (!viewer?.canViewContracts) return [];
  const today = startOfUtcDay();
  const rows = await prisma.employmentContract.findMany({
    where: probationWaitingWhere(viewer.organizationId),
    orderBy: { probationEndDate: "asc" },
    take: 8,
    select: {
      id: true,
      probationEndDate: true,
      jobTitle: true,
      employeeId: true,
      employee: { select: contractEmployeeSelect },
    },
  });
  return rows
    .filter((contract) => contract.probationEndDate)
    .map((contract) => ({
      id: contract.id,
      employeeId: contract.employeeId,
      employeeName: `${contract.employee.firstName} ${contract.employee.lastName}`,
      probationEndDate: contract.probationEndDate!.toISOString().slice(0, 10),
      daysUntilEnd: daysBetween(today, contract.probationEndDate!),
      positionTitle: contractPositionTitle(contract),
    }));
});

/**
 * Licences, permits, certificates and training HR should act on: run out, or
 * running out within 30 days (sooner when the first reminder is later than that).
 */
export const getHomeExpiringDocuments = requestCache(async (): Promise<ExpiringDocument[]> => {
  const viewer = await getHomeViewer();
  if (!viewer?.organizationId || !viewer.capabilities.can("people.manage")) return [];
  const { firstDays } = await getDocumentReminders(viewer.organizationId);
  return getExpiringDocuments({
    organizationId: viewer.organizationId,
    until: addIsoDays(todayIsoDate(), Math.min(DOCUMENT_HOME_DAYS, firstDays)),
  });
});

/** The viewer's own, from their first reminder on. Empty when the person is not reminded. */
export const getOwnExpiringDocuments = requestCache(async (): Promise<ExpiringDocument[]> => {
  const viewer = await getHomeViewer();
  if (!viewer?.organizationId || !viewer.capabilities.employeeId || !viewer.capabilities.can("people.profile.view_own")) return [];
  const settings = await getDocumentReminders(viewer.organizationId);
  if (!settings.person) return [];
  return getExpiringDocuments({
    organizationId: viewer.organizationId,
    until: addIsoDays(todayIsoDate(), settings.firstDays),
    ownEmployeeId: viewer.capabilities.employeeId,
  });
});

/** Personal details changes listed one by one on Home; the rest stay on Change requests. */
const PERSONAL_CHANGES_ON_HOME = 12;

/** Field names only, never values. */
export type HomePersonalChange = { id: string; employeeId: string; employeeName: string; fields: string[]; createdAt: string };

/** The oldest personal details changes waiting for this viewer (HR), never their own. */
export const getHomePersonalChanges = requestCache(async (): Promise<HomePersonalChange[]> => {
  const viewer = await getHomeViewer();
  if (!viewer?.organizationId || !viewer.capabilities.can("people.manage")) return [];
  const { organizationId, user } = viewer;
  const oldest = await prisma.employeeChangeRequest.findMany({
    where: {
      organizationId,
      kind: "PERSONAL",
      status: "PENDING",
      ...(user.employeeId ? { employeeId: { not: user.employeeId } } : {}),
    },
    orderBy: { createdAt: "asc" },
    take: PERSONAL_CHANGES_ON_HOME,
    select: { id: true, employeeId: true, changes: true, createdAt: true },
  });
  if (oldest.length === 0) return [];
  // board-allowed: names for the requests listed, as on Change requests
  const people = await prisma.employee.findMany({
    where: { id: { in: [...new Set(oldest.map((row) => row.employeeId))] }, organizationId },
    select: { id: true, firstName: true, lastName: true, preferredName: true },
  });
  const nameOf = new Map(people.map((row) => [row.id, `${row.preferredName?.trim() || row.firstName} ${row.lastName}`]));
  return oldest.map((row) => ({
    id: row.id,
    employeeId: row.employeeId,
    employeeName: nameOf.get(row.employeeId) ?? "An employee",
    fields: Object.keys((row.changes ?? {}) as Record<string, unknown>).map(
      (field) => FIELD_LABELS[field as keyof typeof FIELD_LABELS] ?? field,
    ),
    createdAt: row.createdAt.toISOString(),
  }));
});

/** Stock requests to approve or give out (their steps, or inventory.issue). */
export const getHomeStockRequests = requestCache(async (): Promise<StockRequestsWaiting> => {
  const viewer = await getHomeViewer();
  if (!viewer?.organizationId || !(await isFeatureEnabled("assets"))) return NO_STOCK_REQUESTS;
  const stock = await getStockAccess();
  return getStockRequestsWaiting({
    userId: viewer.capabilities.userId,
    organizationId: viewer.organizationId,
    permissions: viewer.capabilities.permissions,
    canIssue: viewer.capabilities.can("inventory.issue") || (stock?.can("inventory.issue") ?? false),
    within: viewer.capabilities.can("inventory.issue") ? null : (stock?.within("inventory.issue") ?? []),
  }).catch(() => NO_STOCK_REQUESTS);
});
