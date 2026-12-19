"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@/generated/prisma/client";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { resolveActorOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getEmployeeTaxYearPage } from "@/src/modules/payroll/data/get-employee-tax-year-page";
import { projectionToPersistedFields } from "@/src/modules/payroll/data/get-employee-month-payroll-history";
import {
  taxYearFromAsOfKey,
  toStatutoryAsOfKey,
} from "@/src/modules/payroll/lib/statutory-as-of";
import {
  notifyAnnualProjectionApproved,
  notifyAnnualProjectionReviewPending,
} from "@/src/modules/payroll/services/notify-payroll-events";
import { applyApprovedProjectionPayeOverrides } from "@/src/modules/payroll/services/apply-annual-paye-projection-overrides";
import { recalculateAfterTaxChange } from "@/src/modules/payroll/services/recalculate-after-tax-change";

export type ProjectionActionState = {
  status: "idle" | "error" | "success";
  message: string;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function dec(value: number): Prisma.Decimal {
  return new Prisma.Decimal(value.toFixed(2));
}

function revalidateEmployeeTaxPaths(employeeId: string, taxYear: number) {
  revalidatePath(`/payroll/employees/${employeeId}`);
  revalidatePath(`/payroll/employees/${employeeId}/tax-year`);
  revalidatePath(`/payroll/employees/${employeeId}/payroll/${taxYear}`);
}

/** Save a new versioned projection from the live tax-year worksheet. */
export async function saveAnnualPayeProjection(
  _previousState: ProjectionActionState,
  formData: FormData,
): Promise<ProjectionActionState> {
  const actor = await requireActor(
    "payroll.tax_projection.preview",
    "payroll.tax_projection.view",
    "payroll.setup",
    "payroll.manage",
  );
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const employeeId = textValue(formData, "employeeId");
  const taxYearRaw = textValue(formData, "taxYear");
  const taxYear = taxYearRaw
    ? Number(taxYearRaw)
    : taxYearFromAsOfKey(toStatutoryAsOfKey(new Date()));

  if (!employeeId || !Number.isInteger(taxYear)) {
    return { status: "error", message: "Something went wrong opening this employee's tax year. Refresh the page and try again." };
  }

  const page = await getEmployeeTaxYearPage(employeeId, taxYear);
  if (!page?.annualProjection) {
    return {
      status: "error",
      message: "A tax estimate couldn't be worked out for this tax year. Check the person's pay and tax details, then try again.",
    };
  }

  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: { organizationId: true },
  });
  if (!employee) {
    return { status: "error", message: "We couldn't find this employee. Their record may have been deleted — refresh the page." };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const fields = projectionToPersistedFields(page.annualProjection);

  try {
    await prisma.$transaction(async (transaction) => {
      const latest = await transaction.employeeAnnualPayrollProjection.findFirst(
        {
          where: { employeeId, taxYear },
          orderBy: { version: "desc" },
          select: { id: true, version: true, status: true },
        },
      );

      if (latest && latest.status === "APPROVED") {
        await transaction.employeeAnnualPayrollProjection.update({
          where: { id: latest.id },
          data: { status: "SUPERSEDED" },
        });
      }

      const version = (latest?.version ?? 0) + 1;
      const created = await transaction.employeeAnnualPayrollProjection.create({
        data: {
          organizationId: employee.organizationId,
          employeeId,
          taxYear,
          calculationDate: new Date(),
          version,
          status: "CALCULATED",
          previousEmployerTaxableIncome: dec(fields.previousEmployerTaxableIncome),
          currentEmployerActualTaxableIncome: dec(
            fields.currentEmployerActualTaxableIncome,
          ),
          projectedRemainingTaxableIncome: dec(
            fields.projectedRemainingTaxableIncome,
          ),
          projectedAnnualTaxableIncome: dec(fields.projectedAnnualTaxableIncome),
          projectedEmployeeNis: dec(fields.projectedEmployeeNis),
          projectedQualifyingNis: dec(fields.projectedQualifyingNis),
          projectedPension: dec(fields.projectedPension),
          projectedOtherQualifyingContributions: dec(
            fields.projectedOtherQualifyingContributions,
          ),
          personalAllowance: dec(fields.personalAllowance),
          allowableQualifyingDeduction: dec(fields.allowableQualifyingDeduction),
          projectedChargeableIncome: dec(fields.projectedChargeableIncome),
          projectedAnnualTaxLiability: dec(fields.projectedAnnualTaxLiability),
          previousEmployerPaye: dec(fields.previousEmployerPaye),
          currentEmployerPaye: dec(fields.currentEmployerPaye),
          manualTaxAdjustment: dec(fields.manualTaxAdjustment),
          remainingTaxLiability: dec(fields.remainingTaxLiability),
          remainingPayrollPeriods: fields.remainingPayrollPeriods,
          recommendedPayePerPeriod:
            fields.recommendedPayePerPeriod != null
              ? dec(fields.recommendedPayePerPeriod)
              : null,
          payFrequency: fields.payFrequency,
          warnings: fields.warnings,
          calculationSnapshot: fields.calculationSnapshot,
          generatedByUserId: actor.actor.userId,
        },
      });

      await recordAuditEvent(transaction, {
        userId: actor.actor.userId,
        organizationId: employee.organizationId,
        moduleKey: "payroll",
        action: "CREATE",
        entityType: "EmployeeAnnualPayrollProjection",
        entityId: created.id,
        description: `Saved annual PAYE projection v${version} for tax year ${taxYear}.`,
        newValues: {
          taxYear,
          version,
          remainingTaxLiability: fields.remainingTaxLiability,
          recommendedPayePerPeriod: fields.recommendedPayePerPeriod,
        },
        ...metadata,
      });
    });

    revalidateEmployeeTaxPaths(employeeId, taxYear);
    return { status: "success", message: "Projection draft saved." };
  } catch (error) {
    console.error(error);
    return { status: "error", message: "The tax estimate couldn't be saved. Please try again." };
  }
}

export async function submitAnnualPayeProjectionForReview(
  _previousState: ProjectionActionState,
  formData: FormData,
): Promise<ProjectionActionState> {
  const actor = await requireActor(
    "payroll.tax_projection.preview",
    "payroll.setup",
    "payroll.manage",
  );
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const projectionId = textValue(formData, "projectionId");
  if (!projectionId) {
    return { status: "error", message: "Something went wrong opening this tax estimate. Refresh the page and try again." };
  }

  const metadata = await getAuditRequestMetadata(formData);

  try {
    const updated = await prisma.$transaction(async (transaction) => {
      const row = await transaction.employeeAnnualPayrollProjection.findUnique({
        where: { id: projectionId },
      });
      if (!row || (row.status !== "CALCULATED" && row.status !== "DRAFT")) {
        throw new Error("This tax estimate has already been sent for review. Refresh the page to see where it is.");
      }

      const next = await transaction.employeeAnnualPayrollProjection.update({
        where: { id: projectionId },
        data: { status: "REVIEW_REQUIRED" },
      });

      await recordAuditEvent(transaction, {
        userId: actor.actor.userId,
        organizationId: row.organizationId,
        moduleKey: "payroll",
        action: "UPDATE",
        entityType: "EmployeeAnnualPayrollProjection",
        entityId: row.id,
        description: `Submitted annual PAYE projection v${row.version} for review.`,
        oldValues: { status: row.status },
        newValues: { status: "REVIEW_REQUIRED" },
        ...metadata,
      });

      return next;
    });

    const emp = await prisma.employee.findUnique({
      where: { id: updated.employeeId },
      select: { firstName: true, lastName: true, employeeNumber: true },
    });
    if (emp) {
      await notifyAnnualProjectionReviewPending({
        organizationId: updated.organizationId,
        employeeId: updated.employeeId,
        projectionId: updated.id,
        employeeLabel: `${emp.employeeNumber} — ${emp.firstName} ${emp.lastName}`,
        taxYear: updated.taxYear,
        version: updated.version,
        actorUserId: actor.actor.userId,
      });
    }

    revalidateEmployeeTaxPaths(updated.employeeId, updated.taxYear);
    return { status: "success", message: "Projection submitted for review." };
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error ? error.message : "The tax estimate couldn't be sent for review. Please try again.",
    };
  }
}

export async function approveAnnualPayeProjection(
  _previousState: ProjectionActionState,
  formData: FormData,
): Promise<ProjectionActionState> {
  const actor = await requireActor(
    "payroll.tax_projection.approve",
    "payroll.manage",
  );
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const projectionId = textValue(formData, "projectionId");
  if (!projectionId) {
    return { status: "error", message: "Something went wrong opening this tax estimate. Refresh the page and try again." };
  }

  const metadata = await getAuditRequestMetadata(formData);

  try {
    const updated = await prisma.$transaction(async (transaction) => {
      const row = await transaction.employeeAnnualPayrollProjection.findUnique({
        where: { id: projectionId },
      });
      if (!row || row.status !== "REVIEW_REQUIRED") {
        throw new Error("Only a tax estimate that is waiting for review can be approved. Refresh the page to see where it is.");
      }
      if (row.generatedByUserId === actor.actor.userId) {
        throw new Error("Someone else must approve this tax estimate — you can't approve one you made yourself.");
      }

      await transaction.employeeAnnualPayrollProjection.updateMany({
        where: {
          employeeId: row.employeeId,
          taxYear: row.taxYear,
          status: "APPROVED",
          id: { not: row.id },
        },
        data: { status: "SUPERSEDED" },
      });

      const next = await transaction.employeeAnnualPayrollProjection.update({
        where: { id: projectionId },
        data: {
          status: "APPROVED",
          approvedByUserId: actor.actor.userId,
          approvedAt: new Date(),
        },
      });

      await recordAuditEvent(transaction, {
        userId: actor.actor.userId,
        organizationId: row.organizationId,
        moduleKey: "payroll",
        action: "UPDATE",
        entityType: "EmployeeAnnualPayrollProjection",
        entityId: row.id,
        description: `Approved annual PAYE projection v${row.version}.`,
        oldValues: { status: row.status },
        newValues: { status: "APPROVED" },
        ...metadata,
      });

      return { next, row };
    });

    let applySummary:
      | Awaited<ReturnType<typeof applyApprovedProjectionPayeOverrides>>
      | null = null;

    if (updated.next.recommendedPayePerPeriod != null) {
      applySummary = await applyApprovedProjectionPayeOverrides({
        projectionId: updated.next.id,
        actorUserId: actor.actor.userId,
        metadata,
      });

      await recalculateAfterTaxChange({
        organizationId: updated.next.organizationId,
        employeeId: updated.next.employeeId,
        taxYear: updated.next.taxYear,
        actorUserId: actor.actor.userId,
        reason: "annual PAYE projection approved — overrides auto-applied",
        skipProjectionRefresh: true,
        metadata,
      });
    }

    const emp = await prisma.employee.findUnique({
      where: { id: updated.next.employeeId },
      select: { firstName: true, lastName: true, employeeNumber: true },
    });
    if (emp) {
      await notifyAnnualProjectionApproved({
        employeeId: updated.next.employeeId,
        projectionId: updated.next.id,
        employeeLabel: `${emp.employeeNumber} — ${emp.firstName} ${emp.lastName}`,
        taxYear: updated.next.taxYear,
        version: updated.next.version,
        generatedByUserId: updated.row.generatedByUserId,
        actorUserId: actor.actor.userId,
        appliedPeriodCount: applySummary?.appliedPeriodEnds.length ?? 0,
        skippedPostedPeriodCount:
          applySummary?.skippedPostedPeriodEnds.length ?? 0,
        recommendedPayePerPeriod: applySummary?.recommendedPayePerPeriod ?? null,
      });
    }

    revalidateEmployeeTaxPaths(updated.next.employeeId, updated.next.taxYear);

    const applied = applySummary?.appliedPeriodEnds.length ?? 0;
    const skipped = applySummary?.skippedPostedPeriodEnds.length ?? 0;
    const applyNote =
      applied > 0
        ? ` Auto-applied approved PAYE overrides to ${applied} open period(s)${
            skipped > 0 ? ` (${skipped} posted period(s) skipped)` : ""
          } and recalculated draft pay runs.`
        : skipped > 0
          ? ` No open periods to override (${skipped} posted period(s) skipped).`
          : updated.next.recommendedPayePerPeriod == null
            ? " No recommended PAYE per period to apply."
            : "";

    return {
      status: "success",
      message: `Projection approved.${applyNote}`,
    };
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error ? error.message : "The tax estimate couldn't be approved. Please try again.",
    };
  }
}

/**
 * Re-apply an approved projection’s recommended PAYE to all remaining open
 * periods (APPROVED overrides) and recalculate mutable pay runs.
 */
export async function applyAnnualPayeProjectionToPayroll(
  _previousState: ProjectionActionState,
  formData: FormData,
): Promise<ProjectionActionState> {
  const actor = await requireActor(
    "payroll.tax_projection.apply",
    "payroll.manage",
  );
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const projectionId = textValue(formData, "projectionId");

  if (!projectionId) {
    return {
      status: "error",
      message: "Something went wrong opening this tax estimate. Refresh the page and try again.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);

  try {
    const row = await prisma.employeeAnnualPayrollProjection.findUnique({
      where: { id: projectionId },
      select: {
        id: true,
        status: true,
        organizationId: true,
        employeeId: true,
        taxYear: true,
        recommendedPayePerPeriod: true,
      },
    });

    if (!row || row.status !== "APPROVED") {
      throw new Error("Approve the tax estimate first, then apply it to payroll.");
    }
    if (row.recommendedPayePerPeriod == null) {
      throw new Error("This tax estimate has no PAYE amount per pay period to apply. Work it out again, then try once more.");
    }

    const applySummary = await applyApprovedProjectionPayeOverrides({
      projectionId: row.id,
      actorUserId: actor.actor.userId,
      metadata,
    });

    await recalculateAfterTaxChange({
      organizationId: row.organizationId,
      employeeId: row.employeeId,
      taxYear: row.taxYear,
      actorUserId: actor.actor.userId,
      reason: "annual PAYE projection re-applied to open periods",
      skipProjectionRefresh: true,
      metadata,
    });

    revalidateEmployeeTaxPaths(row.employeeId, row.taxYear);

    const applied = applySummary.appliedPeriodEnds.length;
    const skipped = applySummary.skippedPostedPeriodEnds.length;

    return {
      status: "success",
      message:
        applied > 0
          ? `Applied approved PAYE overrides to ${applied} open period(s)${
              skipped > 0 ? ` (${skipped} posted skipped)` : ""
            } and recalculated draft pay runs.`
          : skipped > 0
            ? `No open periods to override (${skipped} posted period(s) skipped).`
            : "No remaining open periods to override.",
    };
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error ? error.message : "The tax estimate couldn't be applied to payroll. Please try again.",
    };
  }
}

/** Statuses a saved projection can be discarded from (never approved or history). */
const DISCARDABLE_PROJECTION_STATUSES = [
  "DRAFT",
  "CALCULATED",
  "REVIEW_REQUIRED",
] as const;

/**
 * Discard a saved projection that was never approved (draft, calculated or
 * waiting for review). It changed nothing in pay, so it is removed; the audit
 * log keeps its figures. Approved and superseded versions stay as history.
 */
export async function discardAnnualPayeProjection(
  _previousState: ProjectionActionState,
  formData: FormData,
): Promise<ProjectionActionState> {
  // Same people who can save a projection version can discard one.
  const actor = await requireActor(
    "payroll.tax_projection.preview",
    "payroll.tax_projection.view",
    "payroll.setup",
    "payroll.manage",
  );
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const projectionId = textValue(formData, "projectionId");
  if (!projectionId) {
    return { status: "error", message: "Something went wrong opening this tax estimate. Refresh the page and try again." };
  }

  const organizationId = await resolveActorOrganizationId({
    actorUserId: actor.actor.userId,
  });
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const row = await prisma.employeeAnnualPayrollProjection.findFirst({
    where: { id: projectionId, organizationId },
    select: {
      id: true,
      organizationId: true,
      employeeId: true,
      taxYear: true,
      version: true,
      status: true,
      remainingTaxLiability: true,
      recommendedPayePerPeriod: true,
      generatedByUserId: true,
    },
  });
  if (!row) {
    return { status: "error", message: "That projection is not on the list any more." };
  }
  if (
    !(DISCARDABLE_PROJECTION_STATUSES as readonly string[]).includes(row.status)
  ) {
    return {
      status: "error",
      message:
        "Only a projection that has not been approved can be discarded. Approved ones stay as history.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);

  const removed = await prisma.$transaction(async (transaction) => {
    const result = await transaction.employeeAnnualPayrollProjection.deleteMany({
      where: { id: row.id, status: { in: [...DISCARDABLE_PROJECTION_STATUSES] } },
    });
    if (result.count === 1) {
      await recordAuditEvent(transaction, {
        userId: actor.actor.userId,
        organizationId: row.organizationId,
        moduleKey: "payroll",
        action: "DELETE",
        entityType: "EmployeeAnnualPayrollProjection",
        entityId: row.id,
        description: `Discarded annual PAYE projection v${row.version} for tax year ${row.taxYear}.`,
        oldValues: {
          employeeId: row.employeeId,
          taxYear: row.taxYear,
          version: row.version,
          status: row.status,
          remainingTaxLiability: row.remainingTaxLiability.toString(),
          recommendedPayePerPeriod:
            row.recommendedPayePerPeriod?.toString() ?? null,
          generatedByUserId: row.generatedByUserId,
        },
        ...metadata,
      });
    }
    return result.count;
  });

  if (removed !== 1) {
    return {
      status: "error",
      message: "This projection was approved in the meantime, so it stays.",
    };
  }

  revalidateEmployeeTaxPaths(row.employeeId, row.taxYear);
  return { status: "success", message: `Projection v${row.version} discarded.` };
}
