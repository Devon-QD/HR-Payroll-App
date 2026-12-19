"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { Prisma } from "@/generated/prisma/client";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import {
  recalculateAfterTaxChange,
} from "@/src/modules/payroll/services/recalculate-after-tax-change";
import { rateChangeResultQuery } from "@/src/modules/payroll/lib/rate-change-impact";

export type PayeTaxFormState = {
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
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }

  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parsePositiveNumber(
  value: string,
  field: string,
  fieldErrors: Record<string, string>,
  options?: { max?: number },
): number | null {
  const amount = Number(value);

  if (!value || !Number.isFinite(amount) || amount < 0) {
    fieldErrors[field] = "Enter a valid amount.";
    return null;
  }

  if (options?.max != null && amount > options.max) {
    fieldErrors[field] = `Must be at most ${options.max}.`;
    return null;
  }

  return amount;
}

type BracketRow = {
  upToAmount: number | null;
  ratePercent: number;
  sortOrder: number;
};

function parseBracketsJson(raw: string): {
  valid: boolean;
  fieldErrors: Record<string, string>;
  brackets: BracketRow[];
} {
  const fieldErrors: Record<string, string> = {};

  if (!raw) {
    return {
      valid: false,
      fieldErrors: { brackets: "Tax brackets are required." },
      brackets: [],
    };
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      valid: false,
      fieldErrors: { brackets: "Tax bracket data is invalid." },
      brackets: [],
    };
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    return {
      valid: false,
      fieldErrors: { brackets: "Add at least one tax bracket." },
      brackets: [],
    };
  }

  const brackets: BracketRow[] = [];

  for (const [index, row] of parsed.entries()) {
    if (typeof row !== "object" || row == null) {
      fieldErrors[`brackets.${index}`] = "One of the tax bracket rows is incomplete. Fill in or remove that row.";
      continue;
    }

    const record = row as Record<string, unknown>;
    const upToRaw =
      record.upToAmount == null || record.upToAmount === ""
        ? null
        : String(record.upToAmount);
    const upToAmount =
      upToRaw == null
        ? null
        : parsePositiveNumber(upToRaw, `brackets.${index}.upToAmount`, fieldErrors);
    const ratePercent = parsePositiveNumber(
      String(record.ratePercent ?? ""),
      `brackets.${index}.ratePercent`,
      fieldErrors,
      { max: 100 },
    );

    if (ratePercent != null) {
      brackets.push({
        upToAmount,
        ratePercent,
        sortOrder: index,
      });
    }
  }

  return {
    valid: Object.keys(fieldErrors).length === 0,
    fieldErrors,
    brackets,
  };
}

function revalidatePayePaths() {
  revalidatePath("/payroll/settings");
  revalidatePath("/payroll/settings/paye");
}

export async function savePayeTaxConfig(
  _previousState: PayeTaxFormState,
  formData: FormData,
): Promise<PayeTaxFormState> {
  const actor = await requireActor("payroll.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const id = nullableText(formData, "id");
  const sourceId = nullableText(formData, "sourceId");
  const fieldErrors: Record<string, string> = {};

  const effectiveFrom = parseDate(textValue(formData, "effectiveFrom"));
  const effectiveToRaw = nullableText(formData, "effectiveTo");
  const effectiveTo = effectiveToRaw ? parseDate(effectiveToRaw) : null;
  const versionLabel = nullableText(formData, "versionLabel");
  const isActive = formData.get("isActive") === "on";

  const personalAllowanceAnnual = parsePositiveNumber(
    textValue(formData, "personalAllowanceAnnual"),
    "personalAllowanceAnnual",
    fieldErrors,
  );
  const nisDeductiblePortion = parsePositiveNumber(
    textValue(formData, "nisDeductiblePortion"),
    "nisDeductiblePortion",
    fieldErrors,
    { max: 1 },
  );
  const approvedDeductionCapAnnual = parsePositiveNumber(
    textValue(formData, "approvedDeductionCapAnnual"),
    "approvedDeductionCapAnnual",
    fieldErrors,
  );

  const bracketsParsed = parseBracketsJson(textValue(formData, "bracketsJson"));
  Object.assign(fieldErrors, bracketsParsed.fieldErrors);

  if (!effectiveFrom) {
    fieldErrors.effectiveFrom = "Enter a valid effective-from date.";
  }

  if (effectiveToRaw && !effectiveTo) {
    fieldErrors.effectiveTo = "Enter a valid effective-to date.";
  }

  if (effectiveFrom && effectiveTo && effectiveTo < effectiveFrom) {
    fieldErrors.effectiveTo =
      "Effective-to date must be on or after the effective-from date.";
  }

  if (!bracketsParsed.valid || Object.keys(fieldErrors).length > 0) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors,
    };
  }

  const sessionOrganizationId = await getSessionOrganizationId();
  const organization = sessionOrganizationId
    ? { id: sessionOrganizationId }
    : null;

  if (!organization) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const metadata = await getAuditRequestMetadata(formData);
  const effectiveFromKey = effectiveFrom!.toISOString().slice(0, 10);
  const taxYear =
    Number.parseInt(textValue(formData, "taxYear"), 10) ||
    Number(effectiveFromKey.slice(0, 4));
  const sourceReference = nullableText(formData, "sourceReference");
  const countryCode = nullableText(formData, "countryCode") ?? "TT";
  const currencyCode = nullableText(formData, "currencyCode") ?? "TTD";

  try {
    const savedId = await prisma.$transaction(async (tx) => {
      if (sourceId && !id) {
        const source = await tx.payeTaxConfig.findUnique({
          where: { id: sourceId },
          select: { id: true, effectiveFrom: true },
        });

        if (source) {
          const closeDate = new Date(effectiveFrom!);
          closeDate.setUTCDate(closeDate.getUTCDate() - 1);

          await tx.payeTaxConfig.updateMany({
            where: {
              organizationId: organization.id,
              id: source.id,
              OR: [{ effectiveTo: null }, { effectiveTo: { gt: closeDate } }],
            },
            data: { effectiveTo: closeDate },
          });
        }
      }

      if (id) {
        await tx.payeTaxBracket.deleteMany({ where: { payeTaxConfigId: id } });
        await tx.payeTaxConfig.update({
          where: { id },
          data: {
            countryCode,
            taxYear,
            currencyCode,
            sourceReference,
            personalAllowanceAnnual: new Prisma.Decimal(
              personalAllowanceAnnual!.toFixed(2),
            ),
            nisDeductiblePortion: new Prisma.Decimal(
              nisDeductiblePortion!.toFixed(4),
            ),
            approvedDeductionCapAnnual: new Prisma.Decimal(
              approvedDeductionCapAnnual!.toFixed(2),
            ),
            effectiveFrom: effectiveFrom!,
            effectiveTo,
            versionLabel,
            isActive,
            brackets: {
              create: bracketsParsed.brackets.map((bracket) => ({
                upToAmount:
                  bracket.upToAmount == null
                    ? null
                    : new Prisma.Decimal(bracket.upToAmount.toFixed(2)),
                ratePercent: new Prisma.Decimal(bracket.ratePercent.toFixed(4)),
                sortOrder: bracket.sortOrder,
              })),
            },
          },
        });
        return id;
      }

      const created = await tx.payeTaxConfig.create({
        data: {
          organizationId: organization.id,
          countryCode,
          taxYear,
          currencyCode,
          sourceReference,
          personalAllowanceAnnual: new Prisma.Decimal(
            personalAllowanceAnnual!.toFixed(2),
          ),
          nisDeductiblePortion: new Prisma.Decimal(
            nisDeductiblePortion!.toFixed(4),
          ),
          approvedDeductionCapAnnual: new Prisma.Decimal(
            approvedDeductionCapAnnual!.toFixed(2),
          ),
          effectiveFrom: effectiveFrom!,
          effectiveTo,
          versionLabel,
          isActive,
          brackets: {
            create: bracketsParsed.brackets.map((bracket) => ({
              upToAmount:
                bracket.upToAmount == null
                  ? null
                  : new Prisma.Decimal(bracket.upToAmount.toFixed(2)),
              ratePercent: new Prisma.Decimal(bracket.ratePercent.toFixed(4)),
              sortOrder: bracket.sortOrder,
            })),
          },
        },
        select: { id: true },
      });

      return created.id;
    });

    await prisma.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        moduleKey: "payroll",
        action: id ? "UPDATE" : "CREATE",
        entityType: "PayeTaxConfig",
        entityId: savedId,
        description: `Saved PAYE tax config effective ${effectiveFromKey}.`,
        newValues: {
          effectiveFrom: effectiveFromKey,
          taxYear,
          countryCode,
          personalAllowanceAnnual,
          nisDeductiblePortion,
          approvedDeductionCapAnnual,
          bracketCount: bracketsParsed.brackets.length,
        },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });
  } catch (error) {
    console.error("Unable to save PAYE config:", error);

    return {
      status: "error",
      message: "The PAYE settings couldn't be saved. Please try again.",
    };
  }

  revalidatePayePaths();
  const cascade = await recalculateAfterTaxChange({
    organizationId: organization.id,
    taxYear,
    actorUserId: actor.actor.userId,
    reason: `PAYE tax config effective ${effectiveFromKey}`,
    effectiveFrom: effectiveFrom!,
    metadata,
  });
  redirect(`/payroll/settings/paye?${rateChangeResultQuery(cascade)}`);
}
