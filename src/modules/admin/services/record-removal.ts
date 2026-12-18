import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { permanentRemovalBlockers } from "@/src/modules/registry/services/registry-lifecycle-service";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { APPRAISAL_RELATED_TYPE } from "@/src/modules/appraisals/services/appraisal-notifications";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import type { AssetAction } from "@/src/modules/assets/authz/asset-actions";
import { requireActor, requireCapability, type UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import type { RemovableKind } from "@/src/modules/admin/lib/removable-kinds";
import { deleteCorrespondenceAttachmentFile } from "@/src/modules/hr/lib/store-correspondence-attachment";
import { purgeNotificationsForRelatedEntities } from "@/src/modules/notifications/services/purge-related-notifications";

/**
 * Permanent delete for records people add in the app (settings lists,
 * templates, rounds, letters, cases of onboarding, registry entries…).
 *
 * Each kind says who may delete it (the same permission that adds and edits
 * it), how to find it in the organisation, what would stop the delete
 * (records that still use it, which keep their own history), what goes with
 * it, and how to remove it. Callers: actions/remove-record.ts.
 */

type Tx = Prisma.TransactionClient;

export type Gate = { ok: true; userId: string; capabilities: UserCapabilities | null } | { ok: false; message: string };

export type Found = { name: string; snapshot?: Record<string, unknown>; files?: string[] };

export type RemovalKind = {
  /** Lower-case noun for messages: "leave type". */
  noun: string;
  /** Audit entity type. */
  entityType: string;
  moduleKey: string;
  gate: () => Promise<Gate>;
  find: (organizationId: string, id: string) => Promise<Found | null>;
  /** Reasons the delete is refused (things that still use the record). */
  blockers?: (organizationId: string, id: string) => Promise<string[]>;
  /** What else is removed with it, for the confirmation. */
  removes?: (organizationId: string, id: string) => Promise<string[]>;
  remove: (tx: Tx, organizationId: string, id: string) => Promise<void>;
  /** Paths to revalidate. */
  paths: string[];
  /** Where to go afterwards when the record had its own page. */
  after?: string;
};

const NO_PERMISSION = "You do not have permission to delete this.";

function permission(...codes: string[]) {
  return async (): Promise<Gate> => {
    const actor = await requireActor(...codes);
    if (!actor.ok) return { ok: false, message: actor.message || NO_PERMISSION };
    return { ok: true, userId: actor.actor.userId, capabilities: actor.actor };
  };
}

function assetPermission(action: AssetAction) {
  return async (): Promise<Gate> => {
    if (!(await isFeatureEnabled("assets"))) return { ok: false, message: "Asset management is not enabled." };
    try {
      await requireCapability();
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : "Sign in again to continue." };
    }
    const access = await getAssetAccess();
    if (!access || !access.canEverywhere(action)) return { ok: false, message: NO_PERMISSION };
    return { ok: true, userId: access.capabilities.userId, capabilities: access.capabilities };
  };
}

function consumablesPermission() {
  return async (): Promise<Gate> => {
    if (!(await isFeatureEnabled("assets"))) return { ok: false, message: "Asset management is not enabled." };
    return permission("consumables.manage")();
  };
}

/** "3 leave requests" / "1 leave request"; nothing when zero. */
function counted(n: number, singular: string, plural = `${singular}s`): string[] {
  return n > 0 ? [`${n} ${n === 1 ? singular : plural}`] : [];
}

function usedBy(parts: string[]): string[] {
  return parts.length ? [`It is still used by ${parts.join(", ")}.`] : [];
}

const appraisalRelated = async (tx: Tx, appraisalIds: string[]) => {
  if (appraisalIds.length) {
    await purgeNotificationsForRelatedEntities(
      tx,
      appraisalIds.map((relatedId) => ({ relatedType: APPRAISAL_RELATED_TYPE, relatedId })),
    );
  }
};

export const REMOVAL_KINDS: Record<RemovableKind, RemovalKind> = {
  // ---------------------------------------------------------------- appraisals
  appraisalTemplate: {
    noun: "appraisal template",
    entityType: "AppraisalTemplate",
    moduleKey: "hr",
    gate: permission("people.manage"),
    find: async (organizationId, id) => {
      const row = await prisma.appraisalTemplate.findFirst({ where: { id, organizationId }, select: { name: true, status: true } });
      return row ? { name: row.name, snapshot: row } : null;
    },
    blockers: async (organizationId, id) =>
      usedBy(counted(await prisma.appraisalRound.count({ where: { templateId: id, organizationId } }), "appraisal round")).map(
        (m) => `${m} Delete those rounds first, or archive the template.`,
      ),
    removes: async () => ["its sections and questions (appraisals already started keep their own copy)"],
    remove: async (tx, organizationId, id) => {
      await tx.appraisalTemplate.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/appraisals", "/appraisals/templates"],
    after: "/appraisals/templates",
  },
  appraisalRound: {
    noun: "appraisal round",
    entityType: "AppraisalRound",
    moduleKey: "hr",
    gate: permission("people.manage"),
    find: async (organizationId, id) => {
      const row = await prisma.appraisalRound.findFirst({ where: { id, organizationId }, select: { title: true, status: true, periodStart: true, periodEnd: true } });
      return row ? { name: row.title, snapshot: row } : null;
    },
    removes: async (organizationId, id) =>
      counted(await prisma.performanceAppraisal.count({ where: { roundId: id, round: { organizationId } } }), "appraisal").map(
        (m) => `${m} in the round, with their ratings, comments and signatures`,
      ),
    remove: async (tx, organizationId, id) => {
      const appraisals = await tx.performanceAppraisal.findMany({ where: { roundId: id, round: { organizationId } }, select: { id: true } });
      await appraisalRelated(
        tx,
        appraisals.map((a) => a.id),
      );
      await tx.performanceAppraisal.deleteMany({ where: { id: { in: appraisals.map((a) => a.id) } } });
      await tx.appraisalRound.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/appraisals", "/me/appraisals"],
    after: "/appraisals?tab=rounds",
  },

  // ---------------------------------------------------------------- leave
  organizationHoliday: {
    noun: "holiday",
    entityType: "OrganizationHoliday",
    moduleKey: "hr",
    gate: permission("leave.manage"),
    find: async (organizationId, id) => {
      const row = await prisma.organizationHoliday.findFirst({ where: { id, organizationId }, select: { name: true, holidayDate: true } });
      return row ? { name: row.name, snapshot: row } : null;
    },
    remove: async (tx, organizationId, id) => {
      await tx.organizationHoliday.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/settings", "/people/leave"],
  },
  leaveType: {
    noun: "leave type",
    entityType: "LeaveType",
    moduleKey: "hr",
    gate: permission("leave.manage"),
    find: async (organizationId, id) => {
      const row = await prisma.leaveType.findFirst({ where: { id, organizationId }, select: { name: true, code: true } });
      return row ? { name: row.name, snapshot: row } : null;
    },
    blockers: async (_organizationId, id) => {
      const [requests, balances, transactions] = await Promise.all([
        prisma.leaveRequest.count({ where: { leaveTypeId: id } }),
        prisma.employeeLeaveBalance.count({ where: { leaveTypeId: id } }),
        prisma.leaveBalanceTransaction.count({ where: { leaveTypeId: id } }),
      ]);
      return usedBy([...counted(requests, "leave request"), ...counted(balances, "leave balance"), ...counted(transactions, "balance entry", "balance entries")]).map(
        (m) => `${m} Switch it off instead, or delete those first.`,
      );
    },
    removes: async (_organizationId, id) => counted(await prisma.leaveEntitlementRule.count({ where: { leaveTypeId: id } }), "entitlement rule"),
    remove: async (tx, organizationId, id) => {
      await tx.leaveType.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/settings", "/people/leave"],
  },
  leaveEntitlementRule: {
    noun: "entitlement rule",
    entityType: "LeaveEntitlementRule",
    moduleKey: "hr",
    gate: permission("leave.manage"),
    find: async (organizationId, id) => {
      const row = await prisma.leaveEntitlementRule.findFirst({ where: { id, organizationId }, select: { name: true } });
      return row ? { name: row.name, snapshot: row } : null;
    },
    remove: async (tx, organizationId, id) => {
      await tx.leaveEntitlementRule.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/settings", "/people/leave"],
  },

  // ---------------------------------------------------------------- people
  correspondenceTemplate: {
    noun: "letter template",
    entityType: "CorrespondenceTemplate",
    moduleKey: "hr",
    gate: permission("people.manage"),
    find: async (organizationId, id) => {
      const row = await prisma.correspondenceTemplate.findFirst({ where: { id, organizationId }, select: { name: true } });
      return row ? { name: row.name, snapshot: row } : null;
    },
    remove: async (tx, organizationId, id) => {
      await tx.correspondenceTemplate.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/settings", "/people"],
  },
  employeeCorrespondence: {
    noun: "letter",
    entityType: "EmployeeCorrespondence",
    moduleKey: "hr",
    gate: permission("people.manage"),
    find: async (organizationId, id) => {
      const row = await prisma.employeeCorrespondence.findFirst({
        where: { id, organizationId },
        select: { title: true, status: true, employeeId: true, attachments: { select: { storageKey: true } } },
      });
      return row ? { name: row.title, snapshot: { title: row.title, status: row.status, employeeId: row.employeeId }, files: row.attachments.map((a) => a.storageKey) } : null;
    },
    removes: async () => ["its attachments and the employee's responses"],
    remove: async (tx, organizationId, id) => {
      await purgeNotificationsForRelatedEntities(tx, [{ relatedType: "EmployeeCorrespondence", relatedId: id }]);
      await tx.employeeCorrespondence.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/people", "/me"],
  },
  employeeOnboardingCase: {
    noun: "onboarding checklist",
    entityType: "EmployeeOnboardingCase",
    moduleKey: "hr",
    gate: permission("people.manage"),
    find: async (organizationId, id) => {
      const row = await prisma.employeeOnboardingCase.findFirst({ where: { id, organizationId }, select: { status: true, employeeId: true } });
      return row ? { name: "Onboarding", snapshot: row } : null;
    },
    removes: async () => ["its tasks"],
    remove: async (tx, organizationId, id) => {
      await tx.employeeOnboardingCase.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/people"],
  },
  employeeOffboardingCase: {
    noun: "offboarding checklist",
    entityType: "EmployeeOffboardingCase",
    moduleKey: "hr",
    gate: permission("people.manage"),
    find: async (organizationId, id) => {
      const row = await prisma.employeeOffboardingCase.findFirst({ where: { id, organizationId }, select: { status: true, employeeId: true } });
      return row ? { name: "Offboarding", snapshot: row } : null;
    },
    removes: async () => ["its tasks"],
    remove: async (tx, organizationId, id) => {
      await tx.employeeOffboardingCase.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/people"],
  },

  // ---------------------------------------------------------------- payroll and reference data
  allowanceCategory: {
    noun: "allowance category",
    entityType: "AllowanceCategory",
    moduleKey: "administration",
    gate: permission("administration.manage", "administration.manage_reference_data"),
    find: async (organizationId, id) => {
      const row = await prisma.allowanceCategory.findFirst({ where: { id, organizationId }, select: { name: true, code: true } });
      return row ? { name: row.name, snapshot: row } : null;
    },
    blockers: async (_organizationId, id) =>
      usedBy(counted(await prisma.employmentContractAllowance.count({ where: { categoryId: id } }), "contract allowance")).map(
        (m) => `${m} Switch it off instead, or remove it from those contracts first.`,
      ),
    remove: async (tx, organizationId, id) => {
      await tx.allowanceCategory.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/administration/allowances", "/contracts"],
  },
  payeTaxConfig: {
    noun: "PAYE schedule",
    entityType: "PayeTaxConfig",
    moduleKey: "payroll",
    gate: permission("payroll.manage"),
    find: async (organizationId, id) => {
      const row = await prisma.payeTaxConfig.findFirst({
        where: { id, organizationId },
        select: {
          versionLabel: true,
          effectiveFrom: true,
          taxYear: true,
          isActive: true,
          personalAllowanceAnnual: true,
        },
      });
      if (!row) return null;
      const effectiveFrom = row.effectiveFrom.toISOString().slice(0, 10);
      const name =
        row.versionLabel?.trim() ||
        `PAYE ${row.taxYear ?? effectiveFrom.slice(0, 4)} from ${effectiveFrom}`;
      return {
        name,
        snapshot: {
          versionLabel: row.versionLabel,
          effectiveFrom,
          taxYear: row.taxYear,
          isActive: row.isActive,
          personalAllowanceAnnual: row.personalAllowanceAnnual.toString(),
        },
      };
    },
    blockers: async (organizationId, id) => {
      const [payslips, otherActive, row] = await Promise.all([
        prisma.payslip.count({
          where: {
            organizationId,
            snapshot: { path: ["statutory", "payeConfigId"], equals: id },
          },
        }),
        prisma.payeTaxConfig.count({
          where: { organizationId, isActive: true, id: { not: id } },
        }),
        prisma.payeTaxConfig.findFirst({
          where: { id, organizationId },
          select: { isActive: true },
        }),
      ]);
      const messages: string[] = [];
      if (payslips > 0) {
        messages.push(
          `It is recorded on ${payslips} payslip${payslips === 1 ? "" : "s"}. Switch it off instead so those payslips keep the rates they used.`,
        );
      }
      if (row?.isActive && otherActive === 0) {
        messages.push(
          "It is the only active PAYE schedule. Keep another active schedule before deleting this one.",
        );
      }
      return messages;
    },
    removes: async () => ["its tax brackets"],
    remove: async (tx, organizationId, id) => {
      await tx.payeTaxConfig.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/payroll/settings/paye", "/payroll"],
    after: "/payroll/settings/paye",
  },
  payrollComponentDefinition: {
    noun: "pay component",
    entityType: "PayrollComponentDefinition",
    moduleKey: "payroll",
    gate: permission("payroll.manage"),
    find: async (organizationId, id) => {
      const row = await prisma.payrollComponentDefinition.findFirst({ where: { id, organizationId }, select: { name: true, code: true } });
      return row ? { name: row.name, snapshot: row } : null;
    },
    blockers: async (_organizationId, id) =>
      usedBy(counted(await prisma.employeePayrollRecurringItem.count({ where: { definitionId: id } }), "recurring pay item")).map(
        (m) => `${m} Switch it off instead, or delete those items first.`,
      ),
    removes: async () => ["any treatment overrides for it"],
    remove: async (tx, organizationId, id) => {
      await tx.payrollComponentDefinition.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/payroll"],
  },
  employeePayrollRecurringItem: {
    noun: "recurring pay item",
    entityType: "EmployeePayrollRecurringItem",
    moduleKey: "payroll",
    gate: permission("payroll.manage"),
    find: async (organizationId, id) => {
      const row = await prisma.employeePayrollRecurringItem.findFirst({
        where: { id, organizationId },
        select: { employeeId: true, definition: { select: { name: true } } },
      });
      return row ? { name: row.definition.name, snapshot: { employeeId: row.employeeId } } : null;
    },
    remove: async (tx, organizationId, id) => {
      await tx.employeePayrollRecurringItem.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/payroll", "/people"],
  },
  expenseCategory: {
    noun: "expense category",
    entityType: "ExpenseCategory",
    moduleKey: "payroll",
    gate: permission("payroll.manage"),
    find: async (organizationId, id) => {
      const row = await prisma.expenseCategory.findFirst({ where: { id, organizationId }, select: { name: true } });
      return row ? { name: row.name, snapshot: row } : null;
    },
    blockers: async (_organizationId, id) =>
      usedBy(counted(await prisma.expenseClaim.count({ where: { categoryId: id } }), "expense claim")).map((m) => `${m} Switch it off instead.`),
    remove: async (tx, organizationId, id) => {
      await tx.expenseCategory.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/payroll/settings/expense-categories", "/me/expenses"],
  },
  financialInstitution: {
    noun: "bank",
    entityType: "FinancialInstitution",
    moduleKey: "payroll",
    gate: permission("payroll.manage"),
    find: async (_organizationId, id) => {
      const row = await prisma.financialInstitution.findUnique({ where: { id }, select: { displayName: true, legalName: true, catalogKey: true } });
      return row ? { name: row.displayName, snapshot: row } : null;
    },
    removes: async (_organizationId, id) => {
      const [accounts, allocations] = await Promise.all([
        prisma.employeeBankAccount.count({ where: { financialInstitutionId: id } }),
        prisma.payrollPaymentAllocation.count({ where: { financialInstitutionId: id } }),
      ]);
      return [...counted(accounts, "bank account"), ...counted(allocations, "payment allocation")].map((m) => `the bank link on ${m} (the accounts stay)`);
    },
    remove: async (tx, _organizationId, id) => {
      await tx.financialInstitution.deleteMany({ where: { id } });
    },
    paths: ["/payroll", "/settings"],
  },

  // ---------------------------------------------------------------- assets
  location: {
    noun: "location",
    entityType: "Location",
    moduleKey: "assets",
    gate: assetPermission("manage_locations"),
    find: async (organizationId, id) => {
      const row = await prisma.location.findFirst({ where: { id, organizationId }, select: { name: true, code: true } });
      return row ? { name: row.name, snapshot: row } : null;
    },
    blockers: async (_organizationId, id) => {
      const [children, assignments, redirects, stockMoves, orders, counts] = await Promise.all([
        prisma.location.count({ where: { parentId: id } }),
        prisma.assetAssignment.count({ where: { locationId: id } }),
        prisma.locationRedirect.count({ where: { OR: [{ fromLocationId: id }, { toLocationId: id }] } }),
        prisma.consumableMovement.count({ where: { locationId: id } }),
        prisma.consumableOrder.count({ where: { locationId: id } }),
        prisma.consumableCount.count({ where: { locationId: id } }),
      ]);
      return [
        ...(children ? [`It has ${children} location${children === 1 ? "" : "s"} inside it. Delete or move those first.`] : []),
        ...usedBy([
          ...counted(assignments, "custody record"),
          ...counted(redirects, "merge redirect"),
          ...counted(stockMoves, "supplies movement"),
          ...counted(orders, "supplies order"),
          ...counted(counts, "stock count"),
        ]).map((m) => `${m} Switch it off instead.`),
      ];
    },
    removes: async (_organizationId, id) => counted(await prisma.asset.count({ where: { locationId: id } }), "asset").map((m) => `the location on ${m} (the assets stay)`),
    remove: async (tx, organizationId, id) => {
      // A store with no stock history goes with its place; its levels too.
      await tx.consumableStockLevel.deleteMany({ where: { locationId: id, organizationId } });
      await tx.consumableStore.deleteMany({ where: { locationId: id, organizationId } });
      await tx.location.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/assets", "/settings"],
  },
  assetManagementGroup: {
    noun: "asset group",
    entityType: "AssetManagementGroup",
    moduleKey: "assets",
    gate: assetPermission("configure_categories"),
    find: async (organizationId, id) => {
      const row = await prisma.assetManagementGroup.findFirst({ where: { id, organizationId }, select: { name: true, code: true } });
      return row ? { name: row.name, snapshot: row } : null;
    },
    blockers: async (_organizationId, id) =>
      usedBy(counted(await prisma.assetCategoryDefinition.count({ where: { managementGroupId: id } }), "asset category", "asset categories")).map(
        (m) => `${m} Move those categories to another group first.`,
      ),
    removes: async () => ["its members and the access grants given to it"],
    remove: async (tx, organizationId, id) => {
      await tx.assetManagementGroup.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/assets"],
  },
  assetCategory: {
    noun: "asset category",
    entityType: "AssetCategoryDefinition",
    moduleKey: "assets",
    gate: assetPermission("configure_categories"),
    find: async (organizationId, id) => {
      const row = await prisma.assetCategoryDefinition.findFirst({ where: { id, organizationId }, select: { name: true, code: true } });
      return row ? { name: row.name, snapshot: row } : null;
    },
    blockers: async (_organizationId, id) => {
      const [assets, children] = await Promise.all([
        prisma.asset.count({ where: { categoryDefinitionId: id } }),
        prisma.assetCategoryDefinition.count({ where: { parentId: id } }),
      ]);
      return [
        ...(children ? [`It has ${children} sub-categor${children === 1 ? "y" : "ies"}. Delete or move those first.`] : []),
        ...usedBy(counted(assets, "asset")).map((m) => `${m} Switch it off instead, or delete those assets first.`),
      ];
    },
    removes: async () => ["its custom fields"],
    remove: async (tx, organizationId, id) => {
      await tx.assetCategoryDefinition.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/assets"],
  },
  assetField: {
    noun: "asset field",
    entityType: "AssetFieldDefinition",
    moduleKey: "assets",
    gate: assetPermission("configure_categories"),
    find: async (organizationId, id) => {
      const row = await prisma.assetFieldDefinition.findFirst({ where: { id, category: { organizationId } }, select: { label: true, key: true } });
      return row ? { name: row.label, snapshot: row } : null;
    },
    removes: async () => ["the field from every asset form (values already typed on assets are no longer shown)"],
    remove: async (tx, organizationId, id) => {
      await tx.assetFieldDefinition.deleteMany({ where: { id, category: { organizationId } } });
    },
    paths: ["/assets"],
  },
  assetClassification: {
    noun: "classification",
    entityType: "AssetClassification",
    moduleKey: "assets",
    gate: assetPermission("configure_categories"),
    find: async (organizationId, id) => {
      const row = await prisma.assetClassification.findFirst({ where: { id, organizationId }, select: { label: true, code: true } });
      return row ? { name: row.label, snapshot: row } : null;
    },
    blockers: async (_organizationId, id) => {
      const [assets, categories] = await Promise.all([
        prisma.asset.count({ where: { OR: [{ usageClassificationId: id }, { mobilityClassificationId: id }, { ownershipClassificationId: id }] } }),
        prisma.assetCategoryDefinition.count({
          where: { OR: [{ defaultUsageClassificationId: id }, { defaultMobilityClassificationId: id }, { defaultOwnershipClassificationId: id }] },
        }),
      ]);
      return usedBy([...counted(assets, "asset"), ...counted(categories, "category default", "category defaults")]).map((m) => `${m} Switch it off instead.`);
    },
    remove: async (tx, organizationId, id) => {
      await tx.assetClassification.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/assets"],
  },
  assetAccessGrant: {
    noun: "access grant",
    entityType: "AssetAccessGrant",
    moduleKey: "assets",
    gate: assetPermission("manage_permissions"),
    find: async (organizationId, id) => {
      const row = await prisma.assetAccessGrant.findFirst({ where: { id, organizationId }, select: { id: true } });
      return row ? { name: "Access grant", snapshot: row } : null;
    },
    removes: async (organizationId, id) =>
      counted(await prisma.assetAccessGrant.count({ where: { delegatedFromGrantId: id, organizationId } }), "grant delegated from it", "grants delegated from it"),
    remove: async (tx, organizationId, id) => {
      await tx.assetAccessGrant.deleteMany({ where: { delegatedFromGrantId: id, organizationId } });
      await tx.assetAccessGrant.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/assets"],
  },
  departmentAssetRole: {
    noun: "department asset role",
    entityType: "DepartmentAssetRole",
    moduleKey: "assets",
    gate: assetPermission("manage_permissions"),
    find: async (organizationId, id) => {
      const row = await prisma.departmentAssetRole.findFirst({ where: { id, employee: { organizationId } }, select: { role: true, employeeId: true, departmentId: true } });
      return row ? { name: String(row.role), snapshot: row } : null;
    },
    remove: async (tx, organizationId, id) => {
      await tx.departmentAssetRole.deleteMany({ where: { id, employee: { organizationId } } });
    },
    paths: ["/assets"],
  },
  assetVerificationCampaign: {
    noun: "verification campaign",
    entityType: "AssetVerificationCampaign",
    moduleKey: "assets",
    gate: assetPermission("verify"),
    find: async (organizationId, id) => {
      const row = await prisma.assetVerificationCampaign.findFirst({ where: { id, organizationId }, select: { name: true, status: true } });
      return row ? { name: row.name, snapshot: row } : null;
    },
    removes: async (organizationId, id) => counted(await prisma.assetVerificationLine.count({ where: { campaignId: id, organizationId } }), "checked line"),
    remove: async (tx, organizationId, id) => {
      await tx.assetVerificationCampaign.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/assets"],
    after: "/assets/verifications",
  },

  // ---------------------------------------------------------------- consumables
  consumableItem: {
    noun: "supply item",
    entityType: "ConsumableItem",
    moduleKey: "assets",
    gate: consumablesPermission(),
    find: async (organizationId, id) => {
      const row = await prisma.consumableItem.findFirst({ where: { id, organizationId }, select: { name: true, partNumber: true } });
      return row ? { name: row.name, snapshot: row } : null;
    },
    blockers: async (organizationId, id) => {
      const onHand = await prisma.consumableMovement.aggregate({ where: { organizationId, itemId: id }, _sum: { quantity: true } });
      const left = onHand._sum.quantity ?? 0;
      return left > 0 ? [`${left} are still on the shelf. Issue or write them off first, or switch the item off instead.`] : [];
    },
    removes: async (organizationId, id) => {
      const [moves, levels, fits, lines] = await Promise.all([
        prisma.consumableMovement.count({ where: { organizationId, itemId: id } }),
        prisma.consumableStockLevel.count({ where: { organizationId, itemId: id } }),
        prisma.consumableFit.count({ where: { organizationId, itemId: id } }),
        prisma.consumableOrderLine.count({ where: { itemId: id, order: { organizationId } } }),
      ]);
      return [
        ...counted(moves, "movement"),
        ...counted(levels, "store level"),
        ...counted(fits, "machine link"),
        ...counted(lines, "order line"),
      ];
    },
    remove: async (tx, organizationId, id) => {
      await tx.consumableItem.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/assets/consumables"],
    after: "/assets/consumables",
  },
  consumableCategory: {
    noun: "supply category",
    entityType: "ConsumableCategory",
    moduleKey: "assets",
    gate: consumablesPermission(),
    find: async (organizationId, id) => {
      const row = await prisma.consumableCategory.findFirst({ where: { id, organizationId }, select: { name: true } });
      return row ? { name: row.name, snapshot: row } : null;
    },
    blockers: async (organizationId, id) =>
      usedBy(counted(await prisma.consumableItem.count({ where: { organizationId, categoryId: id } }), "item")).map((m) => `${m} Move those items or switch the category off instead.`),
    remove: async (tx, organizationId, id) => {
      await tx.consumableCategory.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/assets/consumables"],
  },
  supplier: {
    noun: "supplier",
    entityType: "Supplier",
    moduleKey: "assets",
    gate: consumablesPermission(),
    find: async (organizationId, id) => {
      const row = await prisma.supplier.findFirst({ where: { id, organizationId }, select: { name: true, phone: true, email: true } });
      return row ? { name: row.name, snapshot: row } : null;
    },
    blockers: async (organizationId, id) =>
      usedBy(counted(await prisma.consumableOrder.count({ where: { organizationId, supplierId: id } }), "order")).map((m) => `${m} Switch the supplier off instead.`),
    removes: async (organizationId, id) => {
      const [links, receipts] = await Promise.all([
        prisma.consumableItemSupplier.count({ where: { supplierId: id } }),
        prisma.consumableMovement.count({ where: { organizationId, supplierId: id } }),
      ]);
      return [...counted(links, "item price"), ...counted(receipts, "delivery").map((m) => `the supplier name on ${m} (the deliveries stay)`)];
    },
    remove: async (tx, organizationId, id) => {
      await tx.supplier.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/assets/consumables"],
  },
  consumableMovement: {
    noun: "stock movement",
    entityType: "ConsumableMovement",
    moduleKey: "assets",
    gate: consumablesPermission(),
    find: async (organizationId, id) => {
      const row = await prisma.consumableMovement.findFirst({
        where: { id, organizationId },
        select: { kind: true, quantity: true, occurredAt: true, itemId: true, locationId: true, transferId: true, item: { select: { name: true } } },
      });
      return row ? { name: `${row.kind.toLowerCase().replace("_", " ")} of ${Math.abs(row.quantity)} × ${row.item.name}`, snapshot: row } : null;
    },
    blockers: async (organizationId, id) => {
      const row = await prisma.consumableMovement.findFirst({ where: { id, organizationId }, select: { transferId: true } });
      if (!row) return [];
      // A transfer goes as a pair; check every store it touched stays at zero or more.
      const going = await prisma.consumableMovement.findMany({
        where: row.transferId ? { organizationId, transferId: row.transferId } : { id, organizationId },
        select: { itemId: true, locationId: true, quantity: true },
      });
      for (const move of going) {
        const onHand = await prisma.consumableMovement.aggregate({
          where: { organizationId, itemId: move.itemId, locationId: move.locationId },
          _sum: { quantity: true },
        });
        if ((onHand._sum.quantity ?? 0) - move.quantity < 0) {
          return ["Deleting it would leave less than nothing on the shelf: that stock has since been issued. Correct the count instead."];
        }
      }
      return [];
    },
    removes: async (organizationId, id) => {
      const row = await prisma.consumableMovement.findFirst({ where: { id, organizationId }, select: { transferId: true } });
      return row?.transferId ? ["the matching move into or out of the other store"] : [];
    },
    remove: async (tx, organizationId, id) => {
      const row = await tx.consumableMovement.findFirst({ where: { id, organizationId }, select: { transferId: true } });
      if (row?.transferId) await tx.consumableMovement.deleteMany({ where: { organizationId, transferId: row.transferId } });
      else await tx.consumableMovement.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/assets/consumables"],
  },
  consumableKit: {
    noun: "kit",
    entityType: "ConsumableKit",
    moduleKey: "assets",
    gate: consumablesPermission(),
    find: async (organizationId, id) => {
      const row = await prisma.consumableKit.findFirst({ where: { id, organizationId }, select: { name: true } });
      return row ? { name: row.name, snapshot: row } : null;
    },
    removes: async (organizationId, id) =>
      counted(await prisma.consumableMovement.count({ where: { organizationId, kitId: id } }), "movement").map((m) => `the kit name on ${m} (the movements stay)`),
    remove: async (tx, organizationId, id) => {
      await tx.consumableKit.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/assets/consumables"],
  },
  consumableOrder: {
    noun: "order",
    entityType: "ConsumableOrder",
    moduleKey: "assets",
    gate: consumablesPermission(),
    find: async (organizationId, id) => {
      const row = await prisma.consumableOrder.findFirst({ where: { id, organizationId }, select: { number: true, status: true } });
      return row ? { name: row.number, snapshot: row } : null;
    },
    blockers: async (organizationId, id) =>
      usedBy(counted(await prisma.consumableMovement.count({ where: { organizationId, orderLine: { orderId: id } } }), "delivery", "deliveries")).map((m) => `${m} Cancel the order instead.`),
    removes: async (organizationId, id) => counted(await prisma.consumableOrderLine.count({ where: { orderId: id, order: { organizationId } } }), "line"),
    remove: async (tx, organizationId, id) => {
      await tx.consumableOrder.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/assets/consumables"],
    after: "/assets/consumables/reorder?tab=orders",
  },
  consumableCount: {
    noun: "stock count",
    entityType: "ConsumableCount",
    moduleKey: "assets",
    gate: consumablesPermission(),
    find: async (organizationId, id) => {
      const row = await prisma.consumableCount.findFirst({ where: { id, organizationId }, select: { status: true, startedAt: true, location: { select: { name: true } } } });
      return row ? { name: `count of ${row.location.name}`, snapshot: row } : null;
    },
    blockers: async (organizationId, id) => {
      const row = await prisma.consumableCount.findFirst({ where: { id, organizationId }, select: { status: true } });
      return row?.status === "APPROVED" ? ["An approved count has changed stock. Its adjustments stay; it can't be deleted."] : [];
    },
    removes: async (organizationId, id) => counted(await prisma.consumableCountLine.count({ where: { countId: id, count: { organizationId } } }), "counted line"),
    remove: async (tx, organizationId, id) => {
      await tx.consumableCount.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/assets/consumables"],
    after: "/assets/consumables/counts",
  },

  // ---------------------------------------------------------------- employment configuration
  employmentModel: {
    noun: "employment model",
    entityType: "EmploymentModel",
    moduleKey: "administration",
    gate: permission("employment_config.manage"),
    find: async (organizationId, id) => {
      const row = await prisma.employmentModel.findFirst({ where: { id, organizationId }, select: { name: true, code: true } });
      return row ? { name: row.name, snapshot: row } : null;
    },
    blockers: async (organizationId, id) => {
      const model = await prisma.employmentModel.findFirst({ where: { id, organizationId }, select: { code: true } });
      const [records, mentioned] = await Promise.all([
        prisma.employmentRecord.count({ where: { employmentModelId: id } }),
        model ? configurationMentions(organizationId, model.code) : Promise.resolve(false),
      ]);
      return [
        ...usedBy(counted(records, "employment record")).map((m) => `${m} Retire it instead.`),
        ...(mentioned ? ["The employment configuration still refers to it (default model or layout). Change that and publish first."] : []),
      ];
    },
    remove: async (tx, organizationId, id) => {
      await tx.employmentModel.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/settings/employment"],
  },
  employmentField: {
    noun: "custom field",
    entityType: "EmploymentFieldDefinition",
    moduleKey: "administration",
    gate: permission("employment_config.manage"),
    find: async (organizationId, id) => {
      const row = await prisma.employmentFieldDefinition.findFirst({ where: { id, organizationId }, select: { label: true, key: true } });
      return row ? { name: row.label, snapshot: row } : null;
    },
    blockers: async (organizationId, id) => {
      const field = await prisma.employmentFieldDefinition.findFirst({ where: { id, organizationId }, select: { key: true } });
      return field && (await configurationMentions(organizationId, field.key))
        ? ["The employment configuration still uses this field. Remove it from the layout and publish first."]
        : [];
    },
    removes: async (_organizationId, id) => counted(await prisma.employmentFieldValue.count({ where: { fieldDefinitionId: id } }), "value entered in it", "values entered in it"),
    remove: async (tx, organizationId, id) => {
      await tx.employmentFieldValue.deleteMany({ where: { fieldDefinitionId: id } });
      await tx.employmentFieldDefinition.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/settings/employment"],
  },

  // ---------------------------------------------------------------- registry and numbering
  registryReferenceType: {
    noun: "reference type",
    entityType: "RegistryReferenceType",
    moduleKey: "registry",
    gate: registryPermission("registry.manage"),
    find: async (organizationId, id) => {
      const row = await prisma.registryReferenceType.findFirst({ where: { id, organizationId }, select: { name: true, code: true } });
      return row ? { name: row.name, snapshot: row } : null;
    },
    blockers: async (_organizationId, id) =>
      usedBy(counted(await prisma.registryRecord.count({ where: { referenceTypeId: id } }), "registry record")).map((m) => `${m} Switch it off instead, or delete those records first.`),
    removes: async (organizationId, id) => {
      const type = await prisma.registryReferenceType.findFirst({ where: { id, organizationId }, select: { sequenceId: true } });
      return type?.sequenceId && (await ownNumbering(prisma, organizationId, id, type.sequenceId)) ? ["its numbering"] : [];
    },
    remove: async (tx, organizationId, id) => {
      const type = await tx.registryReferenceType.findFirst({ where: { id, organizationId }, select: { sequenceId: true } });
      await tx.registryReferenceType.deleteMany({ where: { id, organizationId } });
      // Numbering that only this type used goes with it, unless numbers issued from it remain.
      if (type?.sequenceId && (await ownNumbering(tx, organizationId, id, type.sequenceId))) {
        await tx.numberingCounter.deleteMany({ where: { sequenceId: type.sequenceId, organizationId } });
        await tx.numberingSchemeVersion.deleteMany({ where: { sequenceId: type.sequenceId, organizationId } });
        await tx.numberingSequence.deleteMany({ where: { id: type.sequenceId, organizationId } });
      }
    },
    paths: ["/registry", "/settings/registry"],
  },
  registryDestination: {
    noun: "destination",
    entityType: "RegistryDestination",
    moduleKey: "registry",
    gate: registryPermission("registry.manage"),
    find: async (organizationId, id) => {
      const row = await prisma.registryDestination.findFirst({ where: { id, organizationId }, select: { name: true, code: true } });
      return row ? { name: row.name, snapshot: row } : null;
    },
    blockers: async (_organizationId, id) =>
      usedBy(
        counted(
          await prisma.registryRecord.count({ where: { OR: [{ destinationId: id }, { issuingAuthorityId: id }] } }),
          "registry record",
        ),
      ).map((m) => `${m} Switch it off instead, or delete those records first.`),
    remove: async (tx, organizationId, id) => {
      await tx.registryDestination.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/registry", "/settings/registry"],
  },
  registryCategory: {
    noun: "registry category",
    entityType: "RegistryCategory",
    moduleKey: "registry",
    gate: registryPermission("registry.manage"),
    find: async (organizationId, id) => {
      const row = await prisma.registryCategory.findFirst({ where: { id, organizationId }, select: { name: true } });
      return row ? { name: row.name, snapshot: row } : null;
    },
    blockers: async (_organizationId, id) =>
      usedBy(counted(await prisma.registryRecord.count({ where: { categoryId: id } }), "registry record")).map((m) => `${m} Switch it off instead, or delete those records first.`),
    remove: async (tx, organizationId, id) => {
      await tx.registryCategory.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/registry", "/settings/registry"],
  },
  registryRecord: {
    noun: "registry record",
    entityType: "RegistryRecord",
    moduleKey: "registry",
    // Owner decision D1 (2026-12-09): permanent removal is only for a fresh
    // mistake; everything else goes to the recycle bin and keeps its number.
    gate: registryPermission("registry.delete"),
    blockers: async (organizationId, id) => permanentRemovalBlockers(prisma, organizationId, id),
    find: async (organizationId, id) => {
      const row = await prisma.registryRecord.findFirst({ where: { id, organizationId }, select: { referenceNumber: true, subject: true } });
      return row ? { name: row.referenceNumber ? `${row.referenceNumber}: ${row.subject}` : row.subject, snapshot: row } : null;
    },
    removes: async (organizationId, id) => {
      const issuance = await prisma.numberIssuance.findFirst({
        where: { registryRecordId: id, organizationId },
        select: { reference: true, sequenceId: true, periodKey: true, scopeKey: true, sequenceValue: true },
      });
      if (!issuance) return ["its activity history"];
      const latest = await isLatestNumber(prisma, issuance);
      return [
        `its activity history and its reference ${issuance.reference}${
          latest ? " (the latest number, so the next reference will use it again)" : " (the number becomes free; set the next number on the reference type to reuse it)"
        }`,
      ];
    },
    remove: async (tx, organizationId, id) => {
      // The database refuses to delete issued references except inside this
      // audited removal (migration 20261231090000_registry_allow_delete).
      await tx.$executeRaw`SELECT set_config('app.registry_delete', 'on', true)`;
      const issuance = await tx.numberIssuance.findFirst({
        where: { registryRecordId: id, organizationId },
        select: { sequenceId: true, periodKey: true, scopeKey: true, sequenceValue: true },
      });
      await tx.registryRecordAttachment.deleteMany({ where: { recordId: id, organizationId, removedAt: { not: null } } });
      await tx.registryRecordActivity.deleteMany({ where: { recordId: id, organizationId } });
      await tx.numberIssuance.deleteMany({ where: { registryRecordId: id, organizationId } });
      await tx.registryRecord.deleteMany({ where: { id, organizationId } });
      // Deleting the latest reference hands its number back.
      if (issuance?.sequenceValue != null && issuance.periodKey != null && issuance.scopeKey != null && (await isLatestNumber(tx, issuance))) {
        await tx.numberingCounter.updateMany({
          where: { sequenceId: issuance.sequenceId, periodKey: issuance.periodKey, scopeKey: issuance.scopeKey, lastValue: issuance.sequenceValue },
          data: { lastValue: issuance.sequenceValue - BigInt(1) },
        });
      }
    },
    paths: ["/registry"],
    after: "/registry",
  },
  numberingSequence: {
    noun: "numbering sequence",
    entityType: "NumberingSequence",
    moduleKey: "registry",
    gate: registryPermission("registry.numbering.manage"),
    find: async (organizationId, id) => {
      const row = await prisma.numberingSequence.findFirst({ where: { id, organizationId }, select: { name: true } });
      return row ? { name: row.name ?? "Numbering sequence", snapshot: row } : null;
    },
    blockers: async (organizationId, id) => {
      const [issued, types] = await Promise.all([
        prisma.numberIssuance.count({ where: { sequenceId: id, organizationId } }),
        prisma.registryReferenceType.count({ where: { sequenceId: id, organizationId } }),
      ]);
      return [
        ...(issued ? [`${issued} number${issued === 1 ? " has" : "s have"} been issued from it. Suspend it instead.`] : []),
        ...usedBy(counted(types, "reference type")).map((m) => `${m} Point those at another sequence first.`),
      ];
    },
    removes: async () => ["its scheme versions and counter"],
    remove: async (tx, organizationId, id) => {
      await tx.numberingCounter.deleteMany({ where: { sequenceId: id, organizationId } });
      await tx.numberingSchemeVersion.deleteMany({ where: { sequenceId: id, organizationId } });
      await tx.numberingSequence.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/settings/registry", "/administration/numbering-sequences"],
  },

  // ---------------------------------------------------------------- sign-in accounts
  user: {
    noun: "sign-in account",
    entityType: "User",
    moduleKey: "administration",
    gate: permission("administration.manage"),
    find: async (organizationId, id) => {
      const row = await prisma.user.findFirst({
        where: { id, organizationId },
        select: { email: true, firstName: true, lastName: true, employee: { select: { id: true } } },
      });
      if (!row) return null;
      return { name: `${row.firstName} ${row.lastName}`.trim() || row.email, snapshot: { email: row.email, firstName: row.firstName, lastName: row.lastName } };
    },
    blockers: async (_organizationId, id) => {
      const row = await prisma.user.findUnique({ where: { id }, select: { employee: { select: { id: true } } } });
      const [overrides, adjustments, treatments] = await Promise.all([
        prisma.employeePayrollStatutoryOverride.count({ where: { requestedByUserId: id } }),
        prisma.employeeTaxYearAdjustment.count({ where: { enteredByUserId: id } }),
        prisma.employeeEarningTreatmentOverride.count({ where: { enteredByUserId: id } }),
      ]);
      return [
        ...(row?.employee ? ["This account belongs to a person record. Delete the person instead (People → the person → Delete)."] : []),
        ...(overrides + adjustments + treatments
          ? ["It entered payroll tax overrides or adjustments that must keep who entered them. Disable the account instead."]
          : []),
      ];
    },
    removes: async () => ["its roles, sessions, two-step sign-in and notifications (its name is kept on what it did, as “someone”)"],
    remove: async (tx, organizationId, id) => {
      await tx.user.deleteMany({ where: { id, organizationId } });
    },
    paths: ["/administration/access"],
  },
};

type Db = Pick<Tx, "numberIssuance" | "numberingCounter" | "numberingSequence" | "registryReferenceType">;

/** Whether the issued number is the counter's latest. */
async function isLatestNumber(
  db: Db,
  issuance: { sequenceId: string; periodKey: string | null; scopeKey: string | null; sequenceValue: bigint | null },
): Promise<boolean> {
  if (issuance.sequenceValue == null || issuance.periodKey == null || issuance.scopeKey == null) return false;
  const counter = await db.numberingCounter.findUnique({
    where: { sequenceId_periodKey_scopeKey: { sequenceId: issuance.sequenceId, periodKey: issuance.periodKey, scopeKey: issuance.scopeKey } },
    select: { lastValue: true },
  });
  return counter?.lastValue === issuance.sequenceValue;
}

/** Official numbering used by this type alone, with nothing issued from it. */
async function ownNumbering(db: Db, organizationId: string, typeId: string, sequenceId: string): Promise<boolean> {
  const [sequence, others, issued] = await Promise.all([
    db.numberingSequence.findFirst({ where: { id: sequenceId, organizationId, kind: "OFFICIAL" }, select: { id: true } }),
    db.registryReferenceType.count({ where: { sequenceId, id: { not: typeId } } }),
    db.numberIssuance.count({ where: { sequenceId } }),
  ]);
  return Boolean(sequence) && others === 0 && issued === 0;
}

function registryPermission(code: "registry.manage" | "registry.numbering.manage" | "registry.delete") {
  return async (): Promise<Gate> => {
    let capabilities: UserCapabilities;
    try {
      capabilities = await requireCapability();
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : "Sign in again to continue." };
    }
    if (!capabilities.can(code)) return { ok: false, message: NO_PERMISSION };
    return { ok: true, userId: capabilities.userId, capabilities };
  };
}

/** Does the draft or published employment configuration mention this code/key? */
async function configurationMentions(organizationId: string, token: string): Promise<boolean> {
  const versions = await prisma.employmentConfigVersion.findMany({
    where: { organizationId, status: { in: ["DRAFT", "PUBLISHED", "ACTIVE"] } },
    select: { document: true },
  });
  const needle = JSON.stringify(token);
  return versions.some((v) => JSON.stringify(v.document).includes(needle));
}

/** Files to remove from storage after the delete commits. */
export async function removeFilesAfterCommit(kind: RemovableKind, files: string[] | undefined): Promise<void> {
  if (!files?.length) return;
  if (kind === "employeeCorrespondence") {
    for (const key of files) {
      try {
        await deleteCorrespondenceAttachmentFile(key);
      } catch (error) {
        console.error(`[remove-record] could not remove file ${key}:`, error);
      }
    }
  }
}
