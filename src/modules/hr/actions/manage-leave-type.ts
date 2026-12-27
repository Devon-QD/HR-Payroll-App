"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { LeaveTypeCategory, LeaveUnit, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { isLeaveTypeCategory } from "@/src/modules/hr/lib/infer-leave-type-category";
import { checkLeaveBalanceLink, isLeaveBalanceLink } from "@/src/modules/hr/lib/leave-balance-link";
import { isLeaveYearBasis } from "@/src/modules/hr/lib/leave-year";
import { checkLeavePaySteps, type LeavePaySteps } from "@/src/modules/payroll/lib/leave-pay-steps";
import {
  checkLeaveDocumentRule,
  DOCUMENT_DUE_DAYS_MAX,
  DOCUMENT_REMINDER_DAYS_MAX,
  LEAVE_MISSING_DOCUMENT_MODES,
  type LeaveDocumentRule,
  type LeaveMissingDocumentMode,
} from "@/src/modules/hr/lib/leave-document-rules";

type CheckedDocumentRule = Omit<LeaveDocumentRule, "documentKindName">;

const MAX_DOCUMENT_RULES = 10;

/** The Documents section: rules (JSON from the form), how they combine, and missing-document handling. */
function readDocumentSettings(formData: FormData, fieldErrors: Record<string, string>) {
  let rules: CheckedDocumentRule[] = [];
  try {
    const raw = JSON.parse(String(formData.get("documentRules") ?? "[]")) as unknown;
    const list = Array.isArray(raw) ? raw : [];
    if (list.length > MAX_DOCUMENT_RULES) fieldErrors.documentRules = `Use at most ${MAX_DOCUMENT_RULES} document rules.`;
    for (const item of list.slice(0, MAX_DOCUMENT_RULES)) {
      const checked = checkLeaveDocumentRule((item ?? {}) as Parameters<typeof checkLeaveDocumentRule>[0]);
      if (!checked.ok) {
        fieldErrors.documentRules = checked.message;
        break;
      }
      rules.push(checked.rule);
    }
  } catch {
    fieldErrors.documentRules = "The document rules could not be read. Refresh the page and try again.";
    rules = [];
  }
  const modeRaw = textValue(formData, "missingDocumentMode");
  const missingDocumentMode = (LEAVE_MISSING_DOCUMENT_MODES as readonly string[]).includes(modeRaw)
    ? (modeRaw as LeaveMissingDocumentMode)
    : null;
  const whole = (key: string, max: number, label: string) => {
    const raw = textValue(formData, key);
    if (!raw) return null;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 0 || value > max) {
      fieldErrors[key] = `${label}: enter whole days from 0 to ${max}.`;
      return null;
    }
    return value;
  };
  return {
    rules,
    values: {
      documentRulesMatch: formData.get("documentRulesMatch") === "ALL" ? ("ALL" as const) : ("ANY" as const),
      missingDocumentMode,
      documentDueDays: whole("documentDueDays", DOCUMENT_DUE_DAYS_MAX, "Days to bring the document"),
      documentReminderDays: whole("documentReminderDays", DOCUMENT_REMINDER_DAYS_MAX, "Reminder"),
      allowsDocumentWaiver: formData.get("allowsDocumentWaiver") === "on",
    },
  };
}

/** Document kinds named by the rules must be this organisation's. */
async function documentKindsBelong(organizationId: string, rules: CheckedDocumentRule[]): Promise<boolean> {
  const ids = [...new Set(rules.map((rule) => rule.documentKindId).filter((id): id is string => Boolean(id)))];
  if (ids.length === 0) return true;
  const found = await prisma.leaveDocumentKind.count({ where: { organizationId, id: { in: ids } } });
  return found === ids.length;
}

async function replaceDocumentRules(tx: Prisma.TransactionClient, leaveTypeId: string, rules: CheckedDocumentRule[]) {
  await tx.leaveDocumentRule.deleteMany({ where: { leaveTypeId } });
  if (rules.length === 0) return;
  await tx.leaveDocumentRule.createMany({
    data: rules.map((rule, index) => ({
      leaveTypeId,
      kind: rule.kind,
      days: rule.days == null ? null : new Prisma.Decimal(rule.days),
      count: rule.count,
      dayBasis: rule.dayBasis,
      period: rule.period,
      periodMonths: rule.periodMonths,
      documentKindId: rule.documentKindId,
      sortOrder: index,
    })),
  });
}

/** "YES" / "NO" from the form; anything else follows the default (sick leave only). */
function weekendChoice(value: FormDataEntryValue | null): boolean | null {
  if (value === "YES") return true;
  if (value === "NO") return false;
  return null;
}

export type LeaveTypeFormState = {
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

function parseOptionalDecimal(value: string | null): Prisma.Decimal | null {
  if (!value) {
    return null;
  }

  try {
    const decimal = new Prisma.Decimal(value);

    if (decimal.isNeg()) {
      return null;
    }

    return decimal;
  } catch {
    return null;
  }
}

function validateLeaveType(formData: FormData) {
  const code = textValue(formData, "code").toUpperCase();
  const name = textValue(formData, "name");
  const description = nullableText(formData, "description");
  const categoryRaw = textValue(formData, "category") || LeaveTypeCategory.OTHER;
  const maximumConsecutiveDaysRaw = nullableText(
    formData,
    "maximumConsecutiveDays",
  );
  const carryForwardLimitRaw = nullableText(formData, "carryForwardLimit");
  const carryForwardExpiryDaysRaw = nullableText(
    formData,
    "carryForwardExpiryDays",
  );
  const leaveYearBasisRaw = nullableText(formData, "leaveYearBasis");
  const minimumNoticeDays = Number.parseInt(
    textValue(formData, "minimumNoticeDays") || "0",
    10,
  );
  const sortOrder = Number.parseInt(
    textValue(formData, "sortOrder") || "0",
    10,
  );
  const waitBeforeUseMonthsRaw = nullableText(formData, "waitBeforeUseMonths");
  const waitBeforeUseMonths =
    waitBeforeUseMonthsRaw == null ? 0 : Number(waitBeforeUseMonthsRaw);

  const fieldErrors: Record<string, string> = {};

  if (!/^[A-Z0-9_]{2,20}$/.test(code)) {
    fieldErrors.code = "Code must be 2–20 characters (A–Z, 0–9, underscore).";
  }

  if (name.length < 2) {
    fieldErrors.name = "Name must contain at least two characters.";
  }

  if (!isLeaveTypeCategory(categoryRaw)) {
    fieldErrors.category = "Select a valid leave category.";
  }

  if (!Number.isInteger(minimumNoticeDays) || minimumNoticeDays < 0) {
    fieldErrors.minimumNoticeDays =
      "Minimum notice days must be zero or greater.";
  }

  if (
    !Number.isInteger(waitBeforeUseMonths) ||
    waitBeforeUseMonths < 0 ||
    waitBeforeUseMonths > 120
  ) {
    fieldErrors.waitBeforeUseMonths =
      "Enter whole months from 0 to 120 (0 or blank: no wait).";
  }

  if (!Number.isInteger(sortOrder)) {
    fieldErrors.sortOrder = "Sort order must be an integer.";
  }

  const documents = readDocumentSettings(formData, fieldErrors);

  const maximumConsecutiveDays = parseOptionalDecimal(
    maximumConsecutiveDaysRaw,
  );
  if (maximumConsecutiveDaysRaw && !maximumConsecutiveDays) {
    fieldErrors.maximumConsecutiveDays =
      "Enter a valid non-negative number of days.";
  }

  const carryForwardLimit = parseOptionalDecimal(carryForwardLimitRaw);
  if (carryForwardLimitRaw && !carryForwardLimit) {
    fieldErrors.carryForwardLimit =
      "Enter a valid non-negative carry-forward limit.";
  }

  const carryForwardExpiryDays =
    carryForwardExpiryDaysRaw == null
      ? null
      : Number(carryForwardExpiryDaysRaw);
  if (
    carryForwardExpiryDays != null &&
    (!Number.isInteger(carryForwardExpiryDays) || carryForwardExpiryDays < 1)
  ) {
    fieldErrors.carryForwardExpiryDays =
      "Enter a whole number of days (1 or more), or leave it blank.";
  }

  if (leaveYearBasisRaw != null && !isLeaveYearBasis(leaveYearBasisRaw)) {
    fieldErrors.leaveYearBasis = "Choose a valid leave year.";
  }
  const leaveYearBasis = isLeaveYearBasis(leaveYearBasisRaw)
    ? leaveYearBasisRaw
    : null;

  // Pay while on this leave: full pay (as before), or in steps.
  let paySteps: LeavePaySteps | null = null;
  if (formData.get("payStepsMode") === "STEPS") {
    const checked = checkLeavePaySteps({
      steps: [1, 2, 3].map((index) => ({
        days: formData.get(`payStepDays${index}`),
        percent: formData.get(`payStepPercent${index}`),
      })),
      after: formData.get("payStepsAfter"),
      count: formData.get("payStepsCount"),
      dayUnit: formData.get("payStepsDayUnit"),
    });
    if (checked.ok) paySteps = checked.value;
    else fieldErrors.paySteps = checked.message;
  }
  const offsetsNisBenefit = formData.get("offsetsNisBenefit") === "on";
  const nisBenefitTopsUp = offsetsNisBenefit && formData.get("nisBenefitRule") === "TOP_UP";
  if (nisBenefitTopsUp && !fieldErrors.paySteps && paySteps?.count !== "EACH_LEAVE") {
    fieldErrors.paySteps = "To make pay up to full pay, pay the leave in steps counted for each leave on its own.";
  }

  const category = isLeaveTypeCategory(categoryRaw)
    ? categoryRaw
    : LeaveTypeCategory.OTHER;

  const linkRaw = formData.get("balanceLink");
  const balanceLink = category !== LeaveTypeCategory.PERSONAL && isLeaveBalanceLink(linkRaw) ? linkRaw : null;

  return {
    valid: Object.keys(fieldErrors).length === 0,
    fieldErrors,
    documentRules: documents.rules,
    values: {
      code,
      name,
      description,
      category,
      isPaid: formData.get("isPaid") === "on",
      requiresBalance: formData.get("requiresBalance") === "on",
      ...documents.values,
      minimumNoticeDays,
      waitBeforeUseMonths: waitBeforeUseMonths > 0 ? waitBeforeUseMonths : null,
      waitCountsEachYear: waitBeforeUseMonths > 0 && formData.get("waitCountsEachYear") === "on",
      maximumConsecutiveDays,
      allowsHalfDay: formData.get("allowsHalfDay") === "on",
      allowsNegativeBalance: formData.get("allowsNegativeBalance") === "on",
      carryForwardAllowed: formData.get("carryForwardAllowed") === "on",
      carryForwardLimit,
      carryForwardExpiryDays:
        carryForwardExpiryDays != null &&
        Number.isInteger(carryForwardExpiryDays) &&
        carryForwardExpiryDays >= 1
          ? carryForwardExpiryDays
          : null,
      payOutAtContractEnd: formData.get("payOutAtContractEnd") === "on",
      carryIntoRenewal: formData.get("carryIntoRenewal") === "on",
      paySteps,
      offsetsNisBenefit,
      nisBenefitTopsUp,
      countsFullyForGratuity: formData.get("countsFullyForGratuity") === "on",
      chargesWeekendBetween: weekendChoice(formData.get("chargesWeekendBetween")),
      countsCalendarDays: formData.get("dayCount") === "CALENDAR",
      balanceLink,
      linkedLeaveTypeId: balanceLink ? nullableText(formData, "linkedLeaveTypeId") : null,
      leaveYearBasis,
      colour: nullableText(formData, "colour"),
      sortOrder: Number.isInteger(sortOrder) ? sortOrder : 0,
      isActive: formData.get("isActive") === "on",
    },
  };
}

/** Whether its days can come from the other leave, and whether leave that takes days from it still can. */
async function linkProblem(organizationId: string, id: string | null, values: ReturnType<typeof validateLeaveType>["values"], unit: LeaveUnit): Promise<string | null> {
  const [to, from] = await Promise.all([
    values.linkedLeaveTypeId ? prisma.leaveType.findFirst({ where: { id: values.linkedLeaveTypeId, organizationId }, select: { id: true, name: true, category: true, unit: true, requiresBalance: true, isActive: true, balanceLink: true } }) : null,
    id ? prisma.leaveType.findMany({ where: { organizationId, linkedLeaveTypeId: id }, select: { name: true } }) : [],
  ]);
  const names = from.map((type) => type.name);
  if (values.balanceLink) return checkLeaveBalanceLink({ id, category: values.category, unit, requiresBalance: values.requiresBalance }, values.balanceLink, to, names);
  if (names.length > 0 && (!values.isActive || !values.requiresBalance || values.category === LeaveTypeCategory.PERSONAL)) return `${names.join(", ")} takes days from this leave. Change that first, so it still has days to take.`;
  return null;
}

async function resolveOrganizationId() {
  const sessionOrganizationId = await getSessionOrganizationId();
  const organization = sessionOrganizationId
    ? { id: sessionOrganizationId }
    : null;

  return organization?.id ?? null;
}

export async function createLeaveType(
  _previousState: LeaveTypeFormState,
  formData: FormData,
): Promise<LeaveTypeFormState> {
  const actor = await requireActor("leave.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const validation = validateLeaveType(formData);

  if (!validation.valid) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors: validation.fieldErrors,
    };
  }

  const organizationId = await resolveOrganizationId();

  if (!organizationId) {
    return {
      status: "error",
      message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account.",
    };
  }

  const duplicate = await prisma.leaveType.findFirst({
    where: {
      organizationId,
      OR: [
        { code: validation.values.code },
        {
          name: {
            equals: validation.values.name,
            mode: "insensitive",
          },
        },
      ],
    },
    select: { id: true },
  });

  if (duplicate) {
    return {
      status: "error",
      message: "A leave type with this code or name already exists.",
    };
  }

  const link = await linkProblem(organizationId, null, validation.values, LeaveUnit.DAYS);
  if (link) return { status: "error", message: link, fieldErrors: { balanceLink: link } };

  if (!(await documentKindsBelong(organizationId, validation.documentRules))) {
    return { status: "error", message: "A document rule names a document kind that no longer exists. Choose it again.", fieldErrors: { documentRules: "Choose the document again." } };
  }

  const metadata = await getAuditRequestMetadata(formData);

  try {
    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.leaveType.create({
        data: {
          organizationId,
          ...validation.values,
          paySteps: validation.values.paySteps ?? Prisma.DbNull,
        },
      });
      await replaceDocumentRules(tx, row.id, validation.documentRules);
      return row;
    });

    await prisma.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        moduleKey: "hr",
        action: "CREATE",
        entityType: "LeaveType",
        entityId: created.id,
        description: `Created leave type ${created.code}.`,
        newValues: { ...validation.values, documentRules: validation.documentRules },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });

    revalidatePath("/people/leave/types");
    redirect(`/people/leave/types/${created.id}`);
  } catch (error) {
    if (error instanceof Error && error.message === "NEXT_REDIRECT") {
      throw error;
    }

    console.error("Unable to create leave type:", error);

    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "The leave type could not be created.",
    };
  }
}

export async function updateLeaveType(
  _previousState: LeaveTypeFormState,
  formData: FormData,
): Promise<LeaveTypeFormState> {
  const actor = await requireActor("leave.manage");

  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const id = textValue(formData, "id");

  if (!id) {
    return {
      status: "error",
      message: "We couldn't find this leave type. It may have been deleted — refresh the page.",
    };
  }

  const existing = await prisma.leaveType.findUnique({
    where: { id },
  });

  if (!existing) {
    return {
      status: "error",
      message: "We couldn't find this leave type. It may have been deleted — refresh the page.",
    };
  }

  const validation = validateLeaveType(formData);

  if (!validation.valid) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors: validation.fieldErrors,
    };
  }

  if (existing.isSystem && validation.values.code !== existing.code) {
    return {
      status: "error",
      message: "System leave type codes cannot be changed.",
    };
  }

  const duplicate = await prisma.leaveType.findFirst({
    where: {
      organizationId: existing.organizationId,
      id: { not: id },
      OR: [
        { code: validation.values.code },
        {
          name: {
            equals: validation.values.name,
            mode: "insensitive",
          },
        },
      ],
    },
    select: { id: true },
  });

  if (duplicate) {
    return {
      status: "error",
      message: "A leave type with this code or name already exists.",
    };
  }

  const link = await linkProblem(existing.organizationId, id, validation.values, existing.unit);
  if (link) return { status: "error", message: link, fieldErrors: { balanceLink: link } };

  if (!(await documentKindsBelong(existing.organizationId, validation.documentRules))) {
    return { status: "error", message: "A document rule names a document kind that no longer exists. Choose it again.", fieldErrors: { documentRules: "Choose the document again." } };
  }

  const metadata = await getAuditRequestMetadata(formData);

  try {
    await prisma.$transaction(async (tx) => {
      await tx.leaveType.update({
        where: { id },
        data: { ...validation.values, paySteps: validation.values.paySteps ?? Prisma.DbNull },
      });
      await replaceDocumentRules(tx, id, validation.documentRules);
    });

    await prisma.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        moduleKey: "hr",
        action: "UPDATE",
        entityType: "LeaveType",
        entityId: id,
        description: `Updated leave type ${validation.values.code}.`,
        newValues: { ...validation.values, documentRules: validation.documentRules },
        ipAddress: metadata.ipAddress,
        userAgent: metadata.userAgent,
        clientHostName: metadata.clientHostName,
      },
    });

    revalidatePath("/people/leave/types");
    revalidatePath(`/people/leave/types/${id}`);
    redirect(`/people/leave/types/${id}`);
  } catch (error) {
    if (error instanceof Error && error.message === "NEXT_REDIRECT") {
      throw error;
    }

    console.error("Unable to update leave type:", error);

    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "The leave type could not be updated.",
    };
  }
}
