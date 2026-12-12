import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import type {
  AllowanceTaxClassification,
  AllowanceTd4Category,
} from "@/src/modules/payroll/lib/allowance-classification";

export type AllowanceTaxRevisionRecord = {
  id: string;
  reason: string;
  createdAt: string;
  previousClassification: string;
  newClassification: string;
};

export type AllowanceCategoryAdminRecord = {
  id: string;
  code: string | null;
  name: string;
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
  td1Treatment: string;
  td4Category: AllowanceTd4Category;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  approvedExemptLimitMonthly: string | null;
  birApprovalReference: string | null;
  exemptionRequiresApproval: boolean;
  subjectToTravellingDispensationCeiling: boolean;
  contractAllowanceCount: number;
  taxRevisions: AllowanceTaxRevisionRecord[];
  createdAt: string;
  updatedAt: string;
};

const categorySelect = {
  id: true,
  code: true,
  name: true,
  description: true,
  isTaxableDefault: true,
  includedInGratuityDefault: true,
  isActive: true,
  taxClassification: true,
  amountBasis: true,
  paymentPattern: true,
  payeApplicable: true,
  nisApplicable: true,
  healthApplicable: true,
  td1Treatment: true,
  td4Category: true,
  effectiveFrom: true,
  effectiveTo: true,
  approvedExemptLimitMonthly: true,
  birApprovalReference: true,
  exemptionRequiresApproval: true,
  subjectToTravellingDispensationCeiling: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { contractAllowances: true } },
  taxRevisions: {
    orderBy: { createdAt: "desc" as const },
    take: 8,
    select: {
      id: true,
      reason: true,
      createdAt: true,
      previousValues: true,
      newValues: true,
    },
  },
};

function dateKey(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

function classificationOf(value: unknown): string {
  return value && typeof value === "object" && "taxClassification" in value
    ? String((value as { taxClassification?: unknown }).taxClassification ?? "")
    : "";
}

function mapCategory(
  category: {
    id: string;
    code: string | null;
    name: string;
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
    td1Treatment: string;
    td4Category: AllowanceTd4Category;
    effectiveFrom: Date | null;
    effectiveTo: Date | null;
    approvedExemptLimitMonthly: { toString(): string } | null;
    birApprovalReference: string | null;
    exemptionRequiresApproval: boolean;
    subjectToTravellingDispensationCeiling: boolean;
    createdAt: Date;
    updatedAt: Date;
    _count: { contractAllowances: number };
    taxRevisions: Array<{
      id: string;
      reason: string;
      createdAt: Date;
      previousValues: unknown;
      newValues: unknown;
    }>;
  },
): AllowanceCategoryAdminRecord {
  return {
    id: category.id,
    code: category.code,
    name: category.name,
    description: category.description,
    isTaxableDefault: category.isTaxableDefault,
    includedInGratuityDefault: category.includedInGratuityDefault,
    isActive: category.isActive,
    taxClassification: category.taxClassification,
    amountBasis: category.amountBasis,
    paymentPattern: category.paymentPattern,
    payeApplicable: category.payeApplicable,
    nisApplicable: category.nisApplicable,
    healthApplicable: category.healthApplicable,
    td1Treatment: category.td1Treatment,
    td4Category: category.td4Category,
    effectiveFrom: dateKey(category.effectiveFrom),
    effectiveTo: dateKey(category.effectiveTo),
    approvedExemptLimitMonthly:
      category.approvedExemptLimitMonthly?.toString() ?? null,
    birApprovalReference: category.birApprovalReference,
    exemptionRequiresApproval: category.exemptionRequiresApproval,
    subjectToTravellingDispensationCeiling:
      category.subjectToTravellingDispensationCeiling,
    contractAllowanceCount: category._count.contractAllowances,
    taxRevisions: category.taxRevisions.map((revision) => ({
      id: revision.id,
      reason: revision.reason,
      createdAt: revision.createdAt.toISOString(),
      previousClassification: classificationOf(revision.previousValues),
      newClassification: classificationOf(revision.newValues),
    })),
    createdAt: category.createdAt.toISOString(),
    updatedAt: category.updatedAt.toISOString(),
  };
}

export async function getAllowanceCategoryList(): Promise<
  AllowanceCategoryAdminRecord[]
> {
  const sessionOrganizationId = await getSessionOrganizationId();
  if (!sessionOrganizationId) return [];

  const categories = await prisma.allowanceCategory.findMany({
    where: { organizationId: sessionOrganizationId },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    select: categorySelect,
  });

  return categories.map(mapCategory);
}

export async function getAllowanceCategoryById(
  id: string,
): Promise<AllowanceCategoryAdminRecord | null> {
  const category = await prisma.allowanceCategory.findUnique({
    where: { id },
    select: categorySelect,
  });
  return category ? mapCategory(category) : null;
}
