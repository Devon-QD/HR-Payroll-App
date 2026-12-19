"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import {
  ALLOWANCE_TAX_CLASSIFICATIONS,
  ALLOWANCE_TD4_CATEGORIES,
  type AllowanceTaxClassification,
  type AllowanceTd4Category,
} from "@/src/modules/payroll/lib/allowance-classification";

export type AllowanceCategoryFormState = {
  status: "idle" | "error" | "conflict";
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

function checked(formData: FormData, key: string): boolean {
  return formData.get(key) === "on";
}

function isoDateOrNull(value: string): string | null {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

export type AllowanceCategoryWriteValues = {
  name: string;
  code: string | null;
  description: string | null;
  isTaxableDefault: boolean;
  includedInGratuityDefault: boolean;
  isActive: boolean;
  taxClassification: AllowanceTaxClassification;
  amountBasis: "FIXED" | "VARIABLE";
  paymentPattern: "RECURRING" | "ONE_TIME";
  payeApplicable: boolean;
  nisApplicable: boolean;
  healthApplicable: boolean;
  td1Treatment:
    | "INCLUDE_IN_TAXABLE_EMOLUMENTS"
    | "EXCLUDE_FROM_TAXABLE_INCOME"
    | "NOT_EMPLOYMENT_INCOME";
  td4Category: AllowanceTd4Category;
  effectiveFrom: Date | null;
  effectiveTo: Date | null;
  approvedExemptLimitMonthly: string | null;
  birApprovalReference: string | null;
  exemptionRequiresApproval: boolean;
  subjectToTravellingDispensationCeiling: boolean;
  changeReason: string;
};

function taxSnapshot(values: AllowanceCategoryWriteValues) {
  return {
    taxClassification: values.taxClassification,
    payeApplicable: values.payeApplicable,
    nisApplicable: values.nisApplicable,
    healthApplicable: values.healthApplicable,
    td1Treatment: values.td1Treatment,
    td4Category: values.td4Category,
    effectiveFrom: values.effectiveFrom?.toISOString().slice(0, 10) ?? null,
    effectiveTo: values.effectiveTo?.toISOString().slice(0, 10) ?? null,
    approvedExemptLimitMonthly:
      values.approvedExemptLimitMonthly == null
        ? null
        : Number(values.approvedExemptLimitMonthly).toFixed(2),
    birApprovalReference: values.birApprovalReference,
    exemptionRequiresApproval: values.exemptionRequiresApproval,
    subjectToTravellingDispensationCeiling:
      values.subjectToTravellingDispensationCeiling,
    isTaxableDefault: values.isTaxableDefault,
  };
}

function validateCategory(formData: FormData) {
  const name = textValue(formData, "name");
  const code = nullableText(formData, "code");
  const description = nullableText(formData, "description");
  const classificationRaw = textValue(formData, "taxClassification");
  const fieldErrors: Record<string, string> = {};

  if (name.length < 2) {
    fieldErrors.name = "Allowance category name must contain at least two characters.";
  }
  if (code && code.length > 20) {
    fieldErrors.code = "Allowance code cannot exceed 20 characters.";
  }

  const taxClassification = (
    ALLOWANCE_TAX_CLASSIFICATIONS as readonly string[]
  ).includes(classificationRaw)
    ? (classificationRaw as AllowanceTaxClassification)
    : null;
  if (!taxClassification) {
    fieldErrors.taxClassification = "Choose a tax classification.";
  }

  const td4Raw = textValue(formData, "td4Category") || "OTHER_ALLOWANCE";
  const td4Category = (ALLOWANCE_TD4_CATEGORIES as readonly string[]).includes(td4Raw)
    ? (td4Raw as AllowanceTd4Category)
    : null;
  if (!td4Category) {
    fieldErrors.td4Category = "Choose a TD4 reporting category.";
  }

  const limitRaw = textValue(formData, "approvedExemptLimitMonthly");
  let approvedExemptLimitMonthly: string | null = null;
  if (limitRaw) {
    const parsed = Number(limitRaw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      fieldErrors.approvedExemptLimitMonthly = "Enter a zero or positive monthly limit.";
    } else {
      approvedExemptLimitMonthly = parsed.toFixed(2);
    }
  }

  const effectiveFrom = isoDateOrNull(textValue(formData, "effectiveFrom"));
  const effectiveTo = isoDateOrNull(textValue(formData, "effectiveTo"));
  if (textValue(formData, "effectiveFrom") && !effectiveFrom) {
    fieldErrors.effectiveFrom = "Enter a valid effective date.";
  }
  if (textValue(formData, "effectiveTo") && !effectiveTo) {
    fieldErrors.effectiveTo = "Enter a valid expiry date.";
  }
  if (effectiveFrom && effectiveTo && effectiveTo < effectiveFrom) {
    fieldErrors.effectiveTo = "Expiry must be on or after the effective date.";
  }

  const td1Raw = textValue(formData, "td1Treatment") || "INCLUDE_IN_TAXABLE_EMOLUMENTS";
  const td1Treatment =
    td1Raw === "EXCLUDE_FROM_TAXABLE_INCOME" || td1Raw === "NOT_EMPLOYMENT_INCOME"
      ? td1Raw
      : "INCLUDE_IN_TAXABLE_EMOLUMENTS";

  const classification = taxClassification ?? "TAXABLE";
  const values: AllowanceCategoryWriteValues = {
    name,
    code: code?.toUpperCase() ?? null,
    description,
    isTaxableDefault: classification === "TAXABLE",
    includedInGratuityDefault: false,
    isActive: checked(formData, "isActive"),
    taxClassification: classification,
    amountBasis: textValue(formData, "amountBasis") === "VARIABLE" ? "VARIABLE" : "FIXED",
    paymentPattern:
      textValue(formData, "paymentPattern") === "ONE_TIME" ? "ONE_TIME" : "RECURRING",
    payeApplicable: checked(formData, "payeApplicable"),
    nisApplicable: checked(formData, "nisApplicable"),
    healthApplicable: checked(formData, "healthApplicable"),
    td1Treatment,
    td4Category: td4Category ?? "OTHER_ALLOWANCE",
    effectiveFrom: effectiveFrom ? new Date(`${effectiveFrom}T00:00:00.000Z`) : null,
    effectiveTo: effectiveTo ? new Date(`${effectiveTo}T00:00:00.000Z`) : null,
    approvedExemptLimitMonthly,
    birApprovalReference: nullableText(formData, "birApprovalReference"),
    exemptionRequiresApproval: checked(formData, "exemptionRequiresApproval"),
    subjectToTravellingDispensationCeiling: checked(
      formData,
      "subjectToTravellingDispensationCeiling",
    ),
    changeReason: textValue(formData, "changeReason"),
  };

  return {
    valid: Object.keys(fieldErrors).length === 0,
    fieldErrors,
    values,
  };
}

function persistedValues(values: AllowanceCategoryWriteValues) {
  const { changeReason: _reason, ...data } = values;
  return data;
}

export async function createAllowanceCategory(
  _previousState: AllowanceCategoryFormState,
  formData: FormData,
): Promise<AllowanceCategoryFormState> {
  const actor = await requireActor(
    "administration.manage",
    "administration.manage_reference_data",
  );
  if (!actor.ok) return { status: "error", message: actor.message };

  const validation = validateCategory(formData);
  if (!validation.valid) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors: validation.fieldErrors,
    };
  }

  const sessionOrganizationId = await getSessionOrganizationId();
  if (!sessionOrganizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const duplicate = await prisma.allowanceCategory.findFirst({
    where: {
      organizationId: sessionOrganizationId,
      OR: [
        { name: { equals: validation.values.name, mode: "insensitive" } },
        ...(validation.values.code ? [{ code: validation.values.code }] : []),
      ],
    },
    select: { id: true, name: true, code: true },
  });
  if (duplicate) {
    return {
      status: "error",
      message: "An allowance category with this name or code already exists.",
    };
  }

  const metadata = await getAuditRequestMetadata(formData);
  try {
    const category = await prisma.$transaction(async (transaction) => {
      const created = await transaction.allowanceCategory.create({
        data: {
          organizationId: sessionOrganizationId,
          ...persistedValues(validation.values),
        },
      });
      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "hr",
          action: "CREATE",
          entityType: "AllowanceCategory",
          entityId: created.id,
          description: `Created allowance category ${created.name}.`,
          newValues: taxSnapshot(validation.values),
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });
      return created;
    });

    revalidatePath("/administration/allowances");
    redirect(`/administration/allowances/${category.id}`);
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "NEXT_REDIRECT") throw error;
    console.error("Unable to create allowance category:", error);
    return { status: "error", message: "The allowance category could not be created." };
  }
}

export async function updateAllowanceCategory(
  _previousState: AllowanceCategoryFormState,
  formData: FormData,
): Promise<AllowanceCategoryFormState> {
  const actor = await requireActor(
    "administration.manage",
    "administration.manage_reference_data",
  );
  if (!actor.ok) return { status: "error", message: actor.message };

  const id = textValue(formData, "id");
  const submittedUpdatedAt = textValue(formData, "updatedAt");
  const validation = validateCategory(formData);
  if (!id || !submittedUpdatedAt) {
    return { status: "error", message: "The allowance category record is incomplete." };
  }
  if (!validation.valid) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors: validation.fieldErrors,
    };
  }

  const current = await prisma.allowanceCategory.findUnique({ where: { id } });
  if (!current) {
    return { status: "error", message: "The allowance category no longer exists." };
  }
  if (current.updatedAt.toISOString() !== submittedUpdatedAt) {
    return {
      status: "conflict",
      message: "This allowance category was updated elsewhere. Refresh before saving.",
    };
  }

  const duplicate = await prisma.allowanceCategory.findFirst({
    where: {
      organizationId: current.organizationId,
      id: { not: id },
      OR: [
        { name: { equals: validation.values.name, mode: "insensitive" } },
        ...(validation.values.code ? [{ code: validation.values.code }] : []),
      ],
    },
    select: { id: true },
  });
  if (duplicate) {
    return {
      status: "error",
      message: "An allowance category with this name or code already exists.",
    };
  }

  const previous = taxSnapshot({
    ...validation.values,
    taxClassification: current.taxClassification,
    payeApplicable: current.payeApplicable,
    nisApplicable: current.nisApplicable,
    healthApplicable: current.healthApplicable,
    td1Treatment: current.td1Treatment,
    td4Category: current.td4Category,
    effectiveFrom: current.effectiveFrom,
    effectiveTo: current.effectiveTo,
    approvedExemptLimitMonthly: current.approvedExemptLimitMonthly?.toString() ?? null,
    birApprovalReference: current.birApprovalReference,
    exemptionRequiresApproval: current.exemptionRequiresApproval,
    subjectToTravellingDispensationCeiling:
      current.subjectToTravellingDispensationCeiling,
    isTaxableDefault: current.isTaxableDefault,
  });
  const next = taxSnapshot(validation.values);
  const taxChanged = JSON.stringify(previous) !== JSON.stringify(next);
  if (taxChanged && validation.values.changeReason.length < 8) {
    return {
      status: "error",
      message: "A tax treatment change needs a reason of at least eight characters.",
      fieldErrors: {
        changeReason: "Record why the tax treatment is changing.",
      },
    };
  }

  const metadata = await getAuditRequestMetadata(formData);
  try {
    const result = await prisma.$transaction(async (transaction) => {
      const updateResult = await transaction.allowanceCategory.updateMany({
        where: { id, updatedAt: current.updatedAt },
        data: persistedValues(validation.values),
      });
      if (updateResult.count !== 1) return false;

      if (taxChanged) {
        await transaction.allowanceCategoryTaxRevision.create({
          data: {
            organizationId: current.organizationId,
            categoryId: id,
            previousValues: previous,
            newValues: next,
            reason: validation.values.changeReason,
            changedByUserId: actor.actor.userId,
          },
        });
      }

      await transaction.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          moduleKey: "hr",
          action: "UPDATE",
          entityType: "AllowanceCategory",
          entityId: id,
          description: taxChanged
            ? `Changed tax treatment for allowance category ${validation.values.name}.`
            : `Updated allowance category ${validation.values.name}.`,
          oldValues: previous,
          newValues: next,
          ipAddress: metadata.ipAddress,
          userAgent: metadata.userAgent,
          clientHostName: metadata.clientHostName,
        },
      });
      return true;
    });

    if (!result) {
      return { status: "conflict", message: "The allowance category changed while being saved." };
    }

    revalidatePath("/administration/allowances");
    revalidatePath(`/administration/allowances/${id}`);
    revalidatePath(`/administration/allowances/${id}/edit`);
    redirect(`/administration/allowances/${id}`);
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "NEXT_REDIRECT") throw error;
    console.error("Unable to update allowance category:", error);
    return { status: "error", message: "The allowance category could not be updated." };
  }
}
