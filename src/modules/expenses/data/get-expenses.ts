import { claimRoute, claimsOnPolicy, hadPartInClaim } from "@/src/modules/expenses/data/claim-route";
import type { RouteView } from "@/src/modules/governance/services/governed-requests";
import { isRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { canDecideClaim, canViewClaim, EXPENSE_ADMIN_PERMISSIONS } from "@/src/modules/expenses/data/expense-access";
import { canDeleteClaim, type ExpenseStatus } from "@/src/modules/expenses/lib/expense-claims";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";

export type ExpenseCategoryRow = {
  id: string;
  name: string;
  limitAmount: number | null;
  receiptRequiredAbove: number | null;
  isActive: boolean;
};

export type ExpenseClaimRow = {
  id: string;
  claimNumber: string;
  employeeId: string;
  employeeName: string;
  categoryName: string;
  amount: number;
  incurredOn: string;
  description: string;
  status: ExpenseStatus;
  approverName: string | null;
  submittedAt: string;
  hasReceipt: boolean;
};

const claimSelect = {
  id: true,
  claimNumber: true,
  employeeId: true,
  amount: true,
  incurredOn: true,
  description: true,
  status: true,
  approverUserId: true,
  submittedAt: true,
  receiptStorageKey: true,
  category: { select: { name: true } },
  employee: { select: { firstName: true, lastName: true, preferredName: true } },
} as const;

type ClaimRecord = {
  id: string;
  claimNumber: string;
  employeeId: string;
  amount: { toString(): string };
  incurredOn: Date;
  description: string;
  status: string;
  approverUserId: string | null;
  submittedAt: Date;
  receiptStorageKey: string | null;
  category: { name: string };
  employee: { firstName: string; lastName: string; preferredName: string | null };
};

function toRow(claim: ClaimRecord, names: Map<string, string>): ExpenseClaimRow {
  return {
    id: claim.id,
    claimNumber: claim.claimNumber,
    employeeId: claim.employeeId,
    employeeName: `${claim.employee.preferredName ?? claim.employee.firstName} ${claim.employee.lastName}`,
    categoryName: claim.category.name,
    amount: Number(claim.amount.toString()),
    incurredOn: claim.incurredOn.toISOString().slice(0, 10),
    description: claim.description,
    status: claim.status as ExpenseStatus,
    approverName: claim.approverUserId ? (names.get(claim.approverUserId) ?? null) : null,
    submittedAt: claim.submittedAt.toISOString(),
    hasReceipt: Boolean(claim.receiptStorageKey),
  };
}

async function userNames(organizationId: string, ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (!unique.length) return new Map();
  const users = await prisma.user.findMany({
    where: { organizationId, id: { in: unique } },
    select: { id: true, firstName: true, lastName: true },
  });
  return new Map(users.map((user) => [user.id, `${user.firstName} ${user.lastName}`]));
}

export type ExpensesPage = {
  today: string;
  isAdmin: boolean;
  isStaff: boolean;
  categories: ExpenseCategoryRow[];
  mine: ExpenseClaimRow[];
  toApprove: ExpenseClaimRow[];
  waitingForPayroll: ExpenseClaimRow[];
  recent: ExpenseClaimRow[];
};

/** What people can claim for, with the limits (Settings → Expense categories). */
export async function getExpenseCategories(organizationId: string): Promise<ExpenseCategoryRow[]> {
  const rows = await prisma.expenseCategory.findMany({
    where: { organizationId },
    orderBy: [{ isActive: "desc" }, { sortOrder: "asc" }, { name: "asc" }],
  });
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    limitAmount: c.limitAmount === null ? null : Number(c.limitAmount),
    receiptRequiredAbove: c.receiptRequiredAbove === null ? null : Number(c.receiptRequiredAbove),
    isActive: c.isActive,
  }));
}

/** Everything the Expenses page shows to this viewer (one place for everyone). */
export async function getExpensesPage(capabilities: UserCapabilities): Promise<ExpensesPage | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return null;
  const isAdmin = EXPENSE_ADMIN_PERMISSIONS.some((code) => capabilities.permissions.includes(code));
  const employee = capabilities.employeeId
    ? await prisma.employee.findFirst({
        where: { id: capabilities.employeeId, organizationId, ...staffOnlyEmployeeWhere() },
        select: { id: true },
      })
    : null;

  const policy = await claimsOnPolicy({ userId: capabilities.userId, organizationId, permissions: capabilities.permissions });
  const [categories, mine, toApprove, waiting, recent] = await Promise.all([
    getExpenseCategories(organizationId),
    employee
      ? prisma.expenseClaim.findMany({ where: { organizationId, employeeId: employee.id, status: { not: "DELETED" } }, orderBy: { submittedAt: "desc" }, take: 50, select: claimSelect })
      : Promise.resolve([]),
    prisma.expenseClaim.findMany({
      where: {
        organizationId,
        status: "SUBMITTED",
        // On a policy only the officer it is with decides; HR and payroll see it under recent claims.
        OR: [{ id: { in: [...policy.mine] } }, { id: { notIn: [...policy.who.keys()] }, ...(isAdmin ? {} : { approverUserId: capabilities.userId }) }],
        ...(capabilities.employeeId ? { employeeId: { not: capabilities.employeeId } } : {}),
      },
      orderBy: { submittedAt: "asc" },
      select: claimSelect,
    }),
    isAdmin
      ? prisma.expenseClaim.findMany({ where: { organizationId, status: { in: ["APPROVED", "IN_PAY_RUN"] } }, orderBy: { submittedAt: "asc" }, select: claimSelect })
      : Promise.resolve([]),
    isAdmin
      ? prisma.expenseClaim.findMany({ where: { organizationId, status: { not: "DELETED" } }, orderBy: { submittedAt: "desc" }, take: 100, select: claimSelect })
      : Promise.resolve([]),
  ]);

  const names = await userNames(organizationId, [...mine, ...toApprove, ...waiting, ...recent].map((c) => c.approverUserId));
  const row = (c: ClaimRecord) => ({ ...toRow(c, names), ...(policy.who.has(c.id) ? { approverName: policy.who.get(c.id)! } : {}) });
  return {
    today: todayIsoDate(),
    isAdmin,
    isStaff: Boolean(employee),
    categories,
    mine: mine.map(row),
    toApprove: toApprove.map(row),
    waitingForPayroll: waiting.map(row),
    recent: recent.map(row),
  };
}

export type ExpenseClaimDetail = ExpenseClaimRow & {
  categoryId: string;
  routeNote: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  decidedByName: string | null;
  sentByName: string | null;
  payRunId: string | null;
  paidAt: string | null;
  receiptFileName: string | null;
  canDecide: boolean;
  isOwn: boolean;
  canDelete: boolean;
  /** Its approval steps, when it follows a policy. */
  route: RouteView | null;
};

export async function getExpenseClaim(id: string, capabilities: UserCapabilities): Promise<ExpenseClaimDetail | null> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return null;
  const claim = await prisma.expenseClaim.findFirst({
    where: { id, organizationId },
    select: {
      ...claimSelect,
      categoryId: true,
      routeNote: true,
      decisionNote: true,
      decidedAt: true,
      decidedByUserId: true,
      createdByUserId: true,
      payRunId: true,
      paidAt: true,
      receiptFileName: true,
    },
  });
  if (!claim || claim.status === "DELETED") return null;
  const isAdmin = EXPENSE_ADMIN_PERMISSIONS.some((code) => capabilities.permissions.includes(code));
  const viewer = { userId: capabilities.userId, employeeId: capabilities.employeeId, admin: isAdmin };
  const who = { userId: capabilities.userId, organizationId, permissions: capabilities.permissions }, own = claim.employeeId === capabilities.employeeId;
  if (!canViewClaim(claim, viewer) && !(await hadPartInClaim(who, id))) return null;
  const route = await claimRoute(who, claim, own);
  const names = await userNames(organizationId, [claim.approverUserId, claim.decidedByUserId, claim.createdByUserId]);
  return {
    ...toRow(claim, names),
    categoryId: claim.categoryId,
    routeNote: claim.routeNote,
    decisionNote: claim.decisionNote,
    decidedAt: claim.decidedAt?.toISOString() ?? null,
    decidedByName: claim.decidedByUserId ? (names.get(claim.decidedByUserId) ?? null) : null,
    sentByName: names.get(claim.createdByUserId) ?? null,
    payRunId: claim.payRunId,
    paidAt: claim.paidAt?.toISOString() ?? null,
    receiptFileName: claim.receiptFileName,
    route,
    canDecide: !route && claim.status === "SUBMITTED" && canDecideClaim(claim, viewer),
    isOwn: claim.employeeId === capabilities.employeeId,
    canDelete:
      canDeleteClaim(claim.status as ExpenseStatus, { own: claim.employeeId === capabilities.employeeId, admin: isAdmin }) &&
      (await isRecordDeletionAllowed(organizationId)),
  };
}

/** Approved claims waiting for this draft pay run's people (pay run page button). */
export async function countApprovedExpensesForPayRun(payRunId: string): Promise<number> {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return 0;
  const payslips = await prisma.payslip.findMany({
    where: { payRunId, status: "DRAFT" },
    select: { employeeId: true },
  });
  if (!payslips.length) return 0;
  return prisma.expenseClaim.count({
    where: { organizationId, status: "APPROVED", employeeId: { in: payslips.map((p) => p.employeeId) } },
  });
}
