"use server";

import { safeRedirectPath } from "@/src/lib/safe-redirect";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@/generated/prisma/client";
import { assetIdentifierConflictMessage } from "@/src/modules/assets/lib/asset-identifier-conflict";

import { prisma } from "@/lib/prisma";
import {
  CLASSIFICATION_ASSET_FIELD,
  CLASSIFICATION_KINDS,
  type ClassificationKind,
} from "@/src/modules/assets/lib/asset-classification-lists";
import { assignSetAsideRefusal } from "@/src/modules/assets/lib/set-aside";
import { supplierIdFor } from "@/src/modules/inventory/services/supplier-link";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { refreshExits } from "@/src/modules/hr/services/refresh-exits";
import { receiveWhileLeaving } from "@/src/modules/assets/services/exit-assets";
import {
  ConcurrentChangeError,
  STALE_EDIT_MESSAGE,
  assertClaimed,
  lockAdvisoryXact,
  parseExpectedUpdatedAt,
} from "@/src/lib/db-concurrency";
import { formatSequenceReference } from "@/src/modules/admin/lib/numbering-sequence";
import {
  requireAssetActor,
  type AssetAccess,
} from "@/src/modules/assets/authz/get-asset-access";
import type { AssetAction } from "@/src/modules/assets/authz/asset-actions";
import {
  parseAssetAssignmentType,
  parseAssetCategory,
  parseAssetCondition,
  parseAssetStatus,
  parseAssetType,
} from "@/src/modules/assets/lib/asset-enums";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";

import { getDefaultOrganizationId, getAssetAssignEmployees } from "@/src/modules/assets/data/get-assets";
import type { AssetEmployeeOption } from "@/src/modules/assets/data/get-assets";
import {
  CUSTODY_CHANGED_MESSAGE,
  lockAssetCustody,
  pairedChildAssignRefusal,
} from "@/src/modules/assets/lib/asset-custody";
import {
  isAssetDisposalStatus,
  type AssetDisposalStatus,
} from "@/src/modules/assets/lib/asset-loan";
import { listChildAssets } from "@/src/modules/assets/lib/asset-kit";
import { todayIsoDate } from "@/src/lib/today";
import {
  normalizeCost,
  normalizeHistoricalDate,
  type CostCertainty,
  type DatePrecision,
} from "@/src/modules/assets/lib/asset-certainty";
import { loadCategoryCatalogue } from "@/src/modules/assets/data/get-asset-categories";
import {
  effectiveFields,
  legacyCategoryFor,
  mergeAttributes,
  validateAttributes,
} from "@/src/modules/assets/lib/asset-fields";
import { allocateSystemReference } from "@/src/modules/numbering/services/numbering-service";

export type AssetFormState = {
  status: "idle" | "error";
  message: string;
  fieldErrors?: Record<string, string>;
};

export async function loadAssetAssignEmployees(): Promise<AssetEmployeeOption[]> {
  if (!(await isFeatureEnabled("assets"))) {
    return [];
  }
  const actor = await requireAssetActor("assign");
  if (!actor.ok) {
    return [];
  }
  return getAssetAssignEmployees();
}

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function nullableText(formData: FormData, key: string): string | null {
  const value = textValue(formData, key);
  return value.length > 0 ? value : null;
}

function parseOptionalDate(value: string | null): Date | null {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }
  return new Date(`${value}T00:00:00.000Z`);
}

function parseRequiredDate(
  formData: FormData,
  key: string,
): { ok: true; value: Date } | { ok: false; message: string } {
  const raw = nullableText(formData, key);
  const parsed = parseOptionalDate(raw);
  if (!parsed) {
    return { ok: false, message: `Enter a valid ${key} (YYYY-MM-DD).` };
  }
  return { ok: true, value: parsed };
}

/**
 * When custody began (phase C). An exact date is the assignment date, as
 * before. A month, year, estimate or "unknown" is a historical entry: the
 * assignment is recorded today and the approximate start is kept beside it,
 * so days held are never worked out from a guess.
 */
function resolveCustodyStart(formData: FormData):
  | { ok: true; assignedAt: Date; originalAssignedOn: Date | null; originalAssignedPrecision: DatePrecision | null }
  | { ok: false; message: string } {
  const precision = nullableText(formData, "assignedAtPrecision");
  if (!precision || precision === "EXACT") {
    const exact = parseRequiredDate(formData, "assignedAt");
    if (!exact.ok) return { ok: false, message: "Enter the date this asset was assigned." };
    return { ok: true, assignedAt: exact.value, originalAssignedOn: null, originalAssignedPrecision: null };
  }
  if (precision === "NOT_APPLICABLE") return { ok: false, message: "Choose how certain the assignment date is." };
  const normalized = normalizeHistoricalDate("Assigned on", nullableText(formData, "assignedAt"), precision);
  if (!normalized.ok) return normalized;
  const recordedOn = new Date(`${todayIsoDate()}T00:00:00.000Z`);
  const original = normalized.value.date ? new Date(`${normalized.value.date}T00:00:00.000Z`) : null;
  if (original && original > recordedOn) return { ok: false, message: "The assignment date cannot be in the future." };
  return {
    ok: true,
    assignedAt: recordedOn,
    originalAssignedOn: original,
    originalAssignedPrecision: normalized.value.precision,
  };
}

function toDateOnlyIso(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function parseOptionalDecimal(value: string | null): Prisma.Decimal | null {
  if (!value) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(value)) {
    return null;
  }
  return new Prisma.Decimal(value);
}

async function allocateAssetNumber(
  organizationId: string,
  transaction: Prisma.TransactionClient,
): Promise<string> {
  return allocateSystemReference(transaction, {
    organizationId,
    sequenceCode: "ASSET",
    missingError: "ASSET_SEQUENCE_MISSING",
  });
}

async function resolveOrganizationId(): Promise<string | null> {
  return getDefaultOrganizationId();
}

/** Out-of-scope assets look exactly like missing ones. */
const ASSET_NOT_FOUND = "Asset not found.";

/** One asset by id, inside the actor's scope for the action. */
function scopedAssetWhere(
  access: AssetAccess,
  action: AssetAction,
  assetId: string,
  organizationId: string,
): Prisma.AssetWhereInput {
  return { AND: [{ id: assetId, organizationId, archivedAt: null }, access.where(action)] };
}

/**
 * Kit children move with their parent, so the actor needs the action on
 * every child too — otherwise a parent in scope could carry an out-of-scope
 * child along.
 */
async function kitChildrenInScope(
  access: AssetAccess,
  action: AssetAction,
  assetId: string,
  organizationId: string,
): Promise<boolean> {
  if (access.canEverywhere(action)) return true;
  const outside = await prisma.asset.count({
    where: {
      parentAssetId: assetId,
      organizationId,
      archivedAt: null,
      NOT: access.where(action),
    },
  });
  return outside === 0;
}

type ResolvedCategory =
  | {
      ok: true;
      categoryDefinitionId: string | null;
      /** Built-in category kept in step with the configured one. */
      category: ReturnType<typeof parseAssetCategory> & string;
      /** Undefined = leave stored attributes as they are. */
      attributes: Prisma.InputJsonValue | undefined;
    }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

/**
 * The configured category chosen on the form, its built-in category, and its
 * checked field values. Without one (nothing set up, or an old draft) the
 * built-in category on the form stands; an asset that already has a
 * configured category keeps it.
 */
async function resolveAssetCategory(
  organizationId: string,
  formData: FormData,
  formCategory: ReturnType<typeof parseAssetCategory> & string,
  existing: { categoryDefinitionId: string | null; attributes: unknown } | null,
): Promise<ResolvedCategory> {
  const chosen = textValue(formData, "categoryDefinitionId") || null;
  const categoryId = chosen ?? existing?.categoryDefinitionId ?? null;
  if (!categoryId) {
    return { ok: true, categoryDefinitionId: null, category: formCategory, attributes: undefined };
  }
  const catalogue = await loadCategoryCatalogue(organizationId);
  const node = catalogue.nodes.find((n) => n.id === categoryId);
  // A retired category may stay on the asset that has it, but is not offered.
  if (!node || (!node.isActive && categoryId !== existing?.categoryDefinitionId)) {
    return { ok: false, message: "Choose a category from the list." };
  }
  const category = legacyCategoryFor(categoryId, catalogue.nodes);
  if (!chosen) {
    // Form without the category picker: keep the category and its values.
    return { ok: true, categoryDefinitionId: categoryId, category, attributes: undefined };
  }
  const previous =
    existing?.attributes && typeof existing.attributes === "object" && !Array.isArray(existing.attributes)
      ? (existing.attributes as Record<string, unknown>)
      : null;
  const fields = effectiveFields(categoryId, catalogue.nodes, catalogue.fields);
  const checked = validateAttributes(fields, (name) => textValue(formData, name), previous);
  if (!checked.ok) {
    return {
      ok: false,
      message: Object.values(checked.errors)[0] ?? "Review the category details.",
      fieldErrors: checked.errors,
    };
  }
  return {
    ok: true,
    categoryDefinitionId: categoryId,
    category,
    attributes: mergeAttributes(previous, fields, checked.values) as Prisma.InputJsonValue,
  };
}

/**
 * The responsible department on the form. A form without the field (an old
 * draft) keeps what the asset has; an inactive department may stay on the
 * asset that has it but is not offered for new choices.
 */
async function resolveResponsibleDepartment(
  organizationId: string,
  formData: FormData,
  existingId: string | null,
): Promise<{ ok: true; departmentId: string | null } | { ok: false; message: string }> {
  if (!formData.has("responsibleDepartmentId")) return { ok: true, departmentId: existingId };
  const chosen = textValue(formData, "responsibleDepartmentId") || null;
  if (!chosen || chosen === existingId) return { ok: true, departmentId: chosen };
  const found = await prisma.department.count({ where: { id: chosen, organizationId, isActive: true } });
  return found > 0
    ? { ok: true, departmentId: chosen }
    : { ok: false, message: "Choose a responsible department from the list." };
}

type ClassificationColumns = Partial<
  Record<"usageClassificationId" | "mobilityClassificationId" | "ownershipClassificationId", string | null>
>;

/**
 * Usage, mobility and ownership from the form (phase C). A field missing from
 * the form (lists not set up, an old draft) leaves the asset as it is. A
 * chosen value must belong to the organisation, be of the right kind and be
 * active, or already be on the asset (a retired value may stay).
 */
async function resolveClassifications(
  organizationId: string,
  formData: FormData,
  existing: ClassificationColumns | null,
): Promise<{ ok: true; values: ClassificationColumns } | { ok: false; message: string }> {
  const values: ClassificationColumns = {};
  const wanted: Array<{ id: string; kind: ClassificationKind }> = [];
  for (const kind of CLASSIFICATION_KINDS) {
    const field = CLASSIFICATION_ASSET_FIELD[kind];
    if (!formData.has(field)) continue;
    const chosen = textValue(formData, field) || null;
    values[field] = chosen;
    if (chosen && chosen !== existing?.[field]) wanted.push({ id: chosen, kind });
  }
  if (wanted.length === 0) return { ok: true, values };
  const found = await prisma.assetClassification.findMany({
    where: { organizationId, isActive: true, id: { in: wanted.map((row) => row.id) } },
    select: { id: true, kind: true },
  });
  const ok = wanted.every((row) => found.some((match) => match.id === row.id && match.kind === row.kind));
  return ok
    ? { ok: true, values }
    : { ok: false, message: "Choose usage, mobility and ownership from the lists." };
}

const KIT_OUT_OF_SCOPE_MESSAGE =
  "An item paired with this asset is outside your asset access. Ask an asset administrator.";

function validateAssetFields(formData: FormData) {
  const fieldErrors: Record<string, string> = {};

  const category = parseAssetCategory(textValue(formData, "category"));
  const assetType = parseAssetType(textValue(formData, "assetType"));
  const condition = parseAssetCondition(textValue(formData, "condition"));
  const status = parseAssetStatus(textValue(formData, "status"));

  if (!category) fieldErrors.category = "Select a category.";
  if (!assetType) fieldErrors.assetType = "Select an asset type.";
  if (!condition) fieldErrors.condition = "Select a condition.";
  if (!status) fieldErrors.status = "Select a status.";
  if (status && isAssetDisposalStatus(status)) {
    fieldErrors.status =
      "Use Dispose / lost / stolen on the asset page — free status edit cannot set disposal statuses.";
  }

  // Cost with its certainty (phase B). A form without the certainty input
  // (an older draft) is read the old way: any valid amount, stored as before.
  const purchaseCostRaw = nullableText(formData, "purchaseCost");
  let purchaseCost: Prisma.Decimal | null = null;
  let purchaseCostCertainty: CostCertainty | null | undefined = undefined;
  if (formData.has("purchaseCostCertainty")) {
    // "Known" or "Estimated" with no amount typed is simply not recorded.
    const chosen = nullableText(formData, "purchaseCostCertainty");
    const certainty = !purchaseCostRaw && (chosen === "KNOWN" || chosen === "ESTIMATED") ? null : chosen;
    const cost = normalizeCost(purchaseCostRaw, certainty);
    if (!cost.ok) fieldErrors.purchaseCost = cost.message;
    else {
      purchaseCost = cost.value.cost === null ? null : new Prisma.Decimal(cost.value.cost);
      purchaseCostCertainty = cost.value.certainty;
    }
  } else {
    purchaseCost = parseOptionalDecimal(purchaseCostRaw);
    if (purchaseCostRaw && !purchaseCost) {
      fieldErrors.purchaseCost = "Enter a valid amount (e.g. 4500.00).";
    }
  }

  // Historical dates with how certain they are. Without a precision input the
  // date is read as an exact date, as before.
  const dates = {
    purchaseDate: historicalDate(formData, "purchaseDate", "Purchase date"),
    receivedDate: historicalDate(formData, "receivedDate", "Received date"),
    warrantyEndsOn: historicalDate(formData, "warrantyEndsOn", "Warranty end"),
  };
  for (const [key, result] of Object.entries(dates)) {
    if (!result.ok) fieldErrors[key] = result.message;
  }
  const dateValue = (key: keyof typeof dates) => {
    const result = dates[key];
    return result.ok ? result : { date: null, precision: undefined };
  };

  // Recorded from an older register (Advanced Add); absent on older forms.
  const historicalShown = formData.has("historicalRecordShown");

  return {
    valid: Object.keys(fieldErrors).length === 0,
    fieldErrors,
    values: {
      category: category!,
      assetType: assetType!,
      condition: condition!,
      status: status!,
      assetTag: nullableText(formData, "assetTag"),
      manufacturer: nullableText(formData, "manufacturer"),
      modelName: nullableText(formData, "modelName"),
      computerName: nullableText(formData, "computerName"),
      serialNumber: nullableText(formData, "serialNumber"),
      description: nullableText(formData, "description"),
      notes: nullableText(formData, "notes"),
      supplierName: nullableText(formData, "supplierName"),
      supplierRef: nullableText(formData, "supplierRef"),
      locationId: nullableText(formData, "locationId"),
      currencyCode: nullableText(formData, "currencyCode") ?? "TTD",
      purchaseCost,
      purchaseCostCertainty,
      purchaseDate: dateValue("purchaseDate").date,
      purchaseDatePrecision: dateValue("purchaseDate").precision,
      receivedDate: dateValue("receivedDate").date,
      receivedDatePrecision: dateValue("receivedDate").precision,
      warrantyEndsOn: dateValue("warrantyEndsOn").date,
      warrantyEndsOnPrecision: dateValue("warrantyEndsOn").precision,
      isHistoricalRecord: historicalShown ? textValue(formData, "isHistoricalRecord") === "on" : undefined,
      informationSource: historicalShown ? (nullableText(formData, "informationSource")?.slice(0, 300) ?? null) : undefined,
    },
  };
}

/**
 * A date and its precision from the form. With a precision input the value
 * is normalised (a year-only date is stored as 1 January, unknown has no
 * date); without one, a date is read as exact and the precision is left as
 * stored (undefined).
 */
function historicalDate(
  formData: FormData,
  key: "purchaseDate" | "receivedDate" | "warrantyEndsOn",
  label: string,
): { ok: true; date: Date | null; precision: DatePrecision | null | undefined } | { ok: false; message: string } {
  const raw = nullableText(formData, key);
  const precisionKey = `${key}Precision`;
  if (!formData.has(precisionKey)) {
    if (raw && !parseOptionalDate(raw)) return { ok: false, message: `${label}: use YYYY-MM-DD.` };
    return { ok: true, date: parseOptionalDate(raw), precision: undefined };
  }
  // A date precision with no date typed (the form's default) is simply not recorded.
  const chosen = nullableText(formData, precisionKey);
  if (!raw && chosen !== "UNKNOWN" && chosen !== "NOT_APPLICABLE") return { ok: true, date: null, precision: null };
  const result = normalizeHistoricalDate(label, raw, chosen);
  if (!result.ok) return result;
  return { ok: true, date: parseOptionalDate(result.value.date), precision: result.value.precision };
}

function revalidateAssetPaths(assetId?: string, employeeId?: string | null) {
  revalidatePath("/assets");
  if (assetId) {
    revalidatePath(`/assets/${assetId}`);
    revalidatePath(`/assets/${assetId}/edit`);
  }
  if (employeeId) {
    revalidatePath(`/people/employees/${employeeId}`);
    revalidatePath(`/people/employees/${employeeId}/assets`);
    revalidatePath(`/people/employees/${employeeId}/lifecycle`);
    // Board members' assets live on their Board record.
    revalidatePath(`/payroll/board/${employeeId}`);
    revalidatePath(`/payroll/board/${employeeId}/assets`);
  }
}

type AssetReturnNextStatus = "AVAILABLE" | "AWAITING_CHECK" | "IN_REPAIR" | "RETIRED";

type ExecuteAssetReturnInput = {
  organizationId: string;
  assetId: string;
  actorUserId: string;
  returnedAt: Date;
  conditionAtReturn?: ReturnType<typeof parseAssetCondition>;
  nextStatus: AssetReturnNextStatus;
  notes: string | null;
  audit: Awaited<ReturnType<typeof getAuditRequestMetadata>>;
  /** When set, asset must currently be assigned to this employee. */
  expectedEmployeeId?: string | null;
  access: AssetAccess;
};

type ExecuteAssetReturnResult =
  | {
      ok: true;
      previousEmployeeId: string | null;
      assetNumber: string;
    }
  | { ok: false; message: string };

/**
 * Shared custody return / check-in used by Assets UI and offboarding modal.
 * Closes open assignment(s), clears assignee, updates register status/condition,
 * writes ASSET_RETURNED audit (paired children return with parent).
 */
async function executeAssetReturn(
  input: ExecuteAssetReturnInput,
): Promise<ExecuteAssetReturnResult> {
  const {
    organizationId,
    assetId,
    actorUserId,
    returnedAt,
    conditionAtReturn,
    nextStatus,
    notes,
    audit,
    expectedEmployeeId,
    access,
  } = input;

  const asset = await prisma.asset.findFirst({
    where: scopedAssetWhere(access, "assign", assetId, organizationId),
  });

  if (!asset) {
    return { ok: false, message: ASSET_NOT_FOUND };
  }

  if (!(await kitChildrenInScope(access, "assign", assetId, organizationId))) {
    return { ok: false, message: KIT_OUT_OF_SCOPE_MESSAGE };
  }

  if (
    expectedEmployeeId &&
    asset.assignedEmployeeId !== expectedEmployeeId
  ) {
    return {
      ok: false,
      message: "This asset is not currently assigned to that employee.",
    };
  }

  const isAssigned =
    Boolean(asset.assignedEmployeeId) || asset.status === "ASSIGNED";

  if (!isAssigned) {
    return { ok: false, message: "This asset is not currently assigned." };
  }

  const openAssignment = await prisma.assetAssignment.findFirst({
    where: {
      assetId,
      organizationId,
      returnedAt: null,
    },
    select: {
      id: true,
      assignedAt: true,
      employeeId: true,
      locationId: true,
    },
  });

  if (!openAssignment) {
    return {
      ok: false,
      message: "No open assignment was found to return.",
    };
  }

  if (
    expectedEmployeeId &&
    openAssignment.employeeId !== expectedEmployeeId
  ) {
    return {
      ok: false,
      message: "This asset is not currently assigned to that employee.",
    };
  }

  if (returnedAt < openAssignment.assignedAt) {
    return {
      ok: false,
      message: "The return date cannot be before the assignment date.",
    };
  }

  const previousEmployeeId = asset.assignedEmployeeId;
  const wasOfficeAssignment =
    Boolean(openAssignment.locationId) && !openAssignment.employeeId;

  try {
    await prisma.$transaction(async (tx) => {
      await lockAssetCustody(tx, asset);
      const children = asset.parentAssetId
        ? []
        : await listChildAssets(tx, assetId, organizationId);
      const targets = [
        {
          id: asset.id,
          assetNumber: asset.assetNumber,
          condition: asset.condition,
        },
        ...children.map((child) => ({
          id: child.id,
          assetNumber: child.assetNumber,
          condition: child.condition,
        })),
      ];

      for (const target of targets) {
        const open = await tx.assetAssignment.findFirst({
          where: {
            assetId: target.id,
            organizationId,
            returnedAt: null,
          },
          select: {
            id: true,
            assignedAt: true,
            employeeId: true,
            locationId: true,
          },
        });

        if (!open) {
          if (target.id === assetId) {
            throw new Error("NO_OPEN_ASSIGNMENT");
          }
          continue;
        }

        if (returnedAt < open.assignedAt) {
          throw new Error("RETURN_BEFORE_ASSIGN");
        }

        const targetWasOffice =
          Boolean(open.locationId) && !open.employeeId;

        await tx.assetAssignment.update({
          where: { id: open.id },
          data: {
            returnedAt,
            conditionAtReturn,
            notes:
              target.id === assetId
                ? (notes ?? undefined)
                : notes
                  ? `${notes} (returned with parent ${asset.assetNumber})`
                  : `Returned with parent ${asset.assetNumber}`,
          },
        });

        await tx.asset.update({
          where: { id: target.id },
          data: {
            assignedEmployeeId: null,
            ...(targetWasOffice ||
            (target.id === assetId && wasOfficeAssignment)
              ? { locationId: null }
              : {}),
            status: nextStatus,
            condition: conditionAtReturn ?? target.condition,
          },
        });
      }

      await tx.auditEvent.create({
        data: {
          userId: actorUserId,
          organizationId,
          moduleKey: "assets",
          action: "ASSET_RETURNED",
          entityType: "Asset",
          entityId: assetId,
          description: `Returned ${asset.assetNumber} on ${toDateOnlyIso(returnedAt)}; status ${nextStatus}${
            children.length
              ? ` (with ${children.length} paired item${children.length === 1 ? "" : "s"})`
              : ""
          }.`,
          newValues: {
            nextStatus,
            returnedAt: toDateOnlyIso(returnedAt),
            childAssetIds: children.map((child) => child.id),
          },
          ...audit,
        },
      });
    });
  } catch (error) {
    if (error instanceof ConcurrentChangeError) {
      return { ok: false, message: error.message };
    }
    if (error instanceof Error) {
      if (error.message === "RETURN_BEFORE_ASSIGN") {
        return {
          ok: false,
          message:
            "The return date cannot be before an assignment started (including a paired item).",
        };
      }
      if (error.message === "NO_OPEN_ASSIGNMENT") {
        return {
          ok: false,
          message: "No open assignment was found to return.",
        };
      }
    }
    throw error;
  }

  return {
    ok: true,
    previousEmployeeId,
    assetNumber: asset.assetNumber,
  };
}

export async function createAsset(
  _previousState: AssetFormState,
  formData: FormData,
): Promise<AssetFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "Assets are not enabled." };
  }

  const actor = await requireAssetActor("register");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const validation = validateAssetFields(formData);
  if (!validation.valid) {
    return {
      status: "error",
      message: "Review the asset details.",
      fieldErrors: validation.fieldErrors,
    };
  }

  const organizationId = await resolveOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "No organization is configured." };
  }
  const resolved = await resolveAssetCategory(
    organizationId,
    formData,
    validation.values.category,
    null,
  );
  if (!resolved.ok) {
    return { status: "error", message: resolved.message, fieldErrors: resolved.fieldErrors };
  }
  validation.values.category = resolved.category;
  const department = await resolveResponsibleDepartment(organizationId, formData, null);
  if (!department.ok) return { status: "error", message: department.message };
  const classification = await resolveClassifications(organizationId, formData, null);
  if (!classification.ok) return { status: "error", message: classification.message };
  const facts = {
    category: resolved.category,
    locationId: validation.values.locationId ?? null,
    categoryDefinitionId: resolved.categoryDefinitionId,
    responsibleDepartmentId: department.departmentId,
  };
  if (!actor.access.canOn("register", facts)) {
    return {
      status: "error",
      message: "Your asset access does not cover that category, location and department.",
    };
  }
  // Cost needs edit_financial for where the asset will sit.
  if (!actor.access.canOn("edit_financial", facts)) {
    validation.values.purchaseCost = null;
    validation.values.purchaseCostCertainty = null;
  }
  const audit = await getAuditRequestMetadata(formData);

  try {
    const created = await prisma.$transaction(async (tx) => {
      const assetNumber = await allocateAssetNumber(organizationId, tx);
      const asset = await tx.asset.create({
        data: {
          organizationId,
          assetNumber,
          ...validation.values,
          supplierId: await supplierIdFor(tx, organizationId, validation.values.supplierName),
          categoryDefinitionId: resolved.categoryDefinitionId,
          responsibleDepartmentId: department.departmentId,
          ...classification.values,
          ...(resolved.attributes !== undefined ? { attributes: resolved.attributes } : {}),
          // Create as stock unless status already ASSIGNED — assignment is a separate action.
          assignedEmployeeId: null,
          status:
            validation.values.status === "ASSIGNED"
              ? "AVAILABLE"
              : validation.values.status,
        },
      });

      await tx.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          organizationId,
          moduleKey: "assets",
          action: "ASSET_CREATED",
          entityType: "Asset",
          entityId: asset.id,
          description: `Created asset ${asset.assetNumber}.`,
          newValues: {
            assetNumber: asset.assetNumber,
            assetType: asset.assetType,
            serialNumber: asset.serialNumber,
            categoryDefinitionId: asset.categoryDefinitionId,
            responsibleDepartmentId: asset.responsibleDepartmentId,
          },
          ...audit,
        },
      });

      return asset;
    });

    revalidateAssetPaths(created.id);
    redirect(`/assets/${created.id}`);
  } catch (error) {
    const identifierConflict = assetIdentifierConflictMessage(error);
    if (identifierConflict) {
      return { status: "error", message: identifierConflict };
    }

    if (error instanceof Error && error.message === "ASSET_SEQUENCE_MISSING") {
      return {
        status: "error",
        message:
          "The ASSET numbering sequence is not configured. Set it up under Settings → Reference numbers.",
      };
    }

    throw error;
  }
}

export async function updateAsset(
  _previousState: AssetFormState,
  formData: FormData,
): Promise<AssetFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "Assets are not enabled." };
  }

  const actor = await requireAssetActor("edit");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const id = textValue(formData, "id");
  if (!id) {
    return { status: "error", message: "Asset id is required." };
  }

  const validation = validateAssetFields(formData);
  if (!validation.valid) {
    return {
      status: "error",
      message: "Review the asset details.",
      fieldErrors: validation.fieldErrors,
    };
  }

  const organizationId = await resolveOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "No organization is configured." };
  }

  const existing = await prisma.asset.findFirst({
    where: scopedAssetWhere(actor.access, "edit", id, organizationId),
    select: {
      id: true,
      assetNumber: true,
      assignedEmployeeId: true,
      status: true,
      organizationId: true,
      category: true,
      locationId: true,
      categoryDefinitionId: true,
      attributes: true,
      responsibleDepartmentId: true,
      usageClassificationId: true,
      mobilityClassificationId: true,
      ownershipClassificationId: true,
    },
  });

  if (!existing) {
    return { status: "error", message: ASSET_NOT_FOUND };
  }

  const resolved = await resolveAssetCategory(
    organizationId,
    formData,
    validation.values.category,
    existing,
  );
  if (!resolved.ok) {
    return { status: "error", message: resolved.message, fieldErrors: resolved.fieldErrors };
  }
  validation.values.category = resolved.category;
  const department = await resolveResponsibleDepartment(
    organizationId,
    formData,
    existing.responsibleDepartmentId,
  );
  if (!department.ok) return { status: "error", message: department.message };
  const classification = await resolveClassifications(organizationId, formData, existing);
  if (!classification.ok) return { status: "error", message: classification.message };

  // Rule 5: moving an asset to another category, location or department
  // needs edit on both sides, so nobody can move an asset into (or out of)
  // their reach.
  const nextFacts = {
    category: resolved.category,
    locationId: validation.values.locationId ?? null,
    categoryDefinitionId: resolved.categoryDefinitionId,
    responsibleDepartmentId: department.departmentId,
  };
  if (!actor.access.canMove("edit", existing, nextFacts)) {
    return {
      status: "error",
      message: "Your asset access does not cover the new category, group, location or department.",
    };
  }
  // Without edit_financial the cost field is hidden; keep the stored value.
  const keepCost = !actor.access.canOn("edit_financial", existing);

  // Keep custody status in sync: employee or office assignment stays ASSIGNED.
  const isInCustody =
    Boolean(existing.assignedEmployeeId) || existing.status === "ASSIGNED";
  const nextStatus: typeof validation.values.status = isInCustody
    ? "ASSIGNED"
    : validation.values.status === "ASSIGNED"
      ? "AVAILABLE"
      : validation.values.status;

  const expectedUpdatedAt = parseExpectedUpdatedAt(
    nullableText(formData, "expectedUpdatedAt"),
  );
  const audit = await getAuditRequestMetadata(formData);
  const { purchaseCost, currencyCode, purchaseCostCertainty, ...nonFinancial } = validation.values;
  const updateData = {
    ...nonFinancial,
    ...(keepCost ? {} : { purchaseCost, currencyCode, purchaseCostCertainty }),
    categoryDefinitionId: resolved.categoryDefinitionId,
    responsibleDepartmentId: department.departmentId,
    ...classification.values,
    ...(resolved.attributes !== undefined ? { attributes: resolved.attributes } : {}),
    status: nextStatus,
    assignedEmployeeId: existing.assignedEmployeeId,
  };

  try {
    await prisma.$transaction(async (tx) => {
      const supplierId = await supplierIdFor(tx, existing.organizationId, validation.values.supplierName);
      if (expectedUpdatedAt) {
        const claimed = await tx.asset.updateMany({
          where: {
            id,
            updatedAt: expectedUpdatedAt,
          },
          data: { ...updateData, supplierId },
        });
        assertClaimed(claimed, STALE_EDIT_MESSAGE);
      } else {
        await tx.asset.update({
          where: { id },
          data: { ...updateData, supplierId },
        });
      }

      await tx.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          organizationId: existing.organizationId,
          moduleKey: "assets",
          action: "ASSET_UPDATED",
          entityType: "Asset",
          entityId: id,
          description: `Updated asset ${existing.assetNumber}.`,
          ...(existing.categoryDefinitionId !== resolved.categoryDefinitionId ||
          existing.responsibleDepartmentId !== department.departmentId
            ? {
                oldValues: {
                  categoryDefinitionId: existing.categoryDefinitionId,
                  responsibleDepartmentId: existing.responsibleDepartmentId,
                },
                newValues: {
                  categoryDefinitionId: resolved.categoryDefinitionId,
                  responsibleDepartmentId: department.departmentId,
                },
              }
            : {}),
          ...audit,
        },
      });
    });
  } catch (error) {
    if (error instanceof ConcurrentChangeError) {
      return { status: "error", message: error.message };
    }
    const identifierConflict = assetIdentifierConflictMessage(error);
    if (identifierConflict) {
      return { status: "error", message: identifierConflict };
    }
    throw error;
  }

  await refreshExits(organizationId, { assetId: id, employeeIds: [existing.assignedEmployeeId] });
  revalidateAssetPaths(id, existing.assignedEmployeeId);
  redirect(`/assets/${id}`);
}

export async function assignAsset(
  _previousState: AssetFormState,
  formData: FormData,
): Promise<AssetFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "Assets are not enabled." };
  }

  const actor = await requireAssetActor("assign");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const assetId = textValue(formData, "assetId");
  const assigneeKind = textValue(formData, "assigneeKind") || "employee";
  const employeeId = nullableText(formData, "employeeId");
  const locationId = nullableText(formData, "locationId");
  const notes = nullableText(formData, "notes");
  const conditionAtIssue =
    parseAssetCondition(textValue(formData, "conditionAtIssue")) ?? undefined;
  const start = resolveCustodyStart(formData);
  if (!start.ok) return { status: "error", message: start.message };
  const { assignedAt, originalAssignedOn, originalAssignedPrecision } = start;

  const expectedReturnAtRaw = nullableText(formData, "expectedReturnAt");
  const expectedReturnAt = parseOptionalDate(expectedReturnAtRaw);
  if (expectedReturnAtRaw && !expectedReturnAt) {
    return {
      status: "error",
      message: "Enter a valid expected return date (YYYY-MM-DD).",
    };
  }

  const previousReturnedAtRaw = nullableText(formData, "previousReturnedAt");
  const previousReturnedAt =
    parseOptionalDate(previousReturnedAtRaw) ?? assignedAt;

  if (!assetId) {
    return { status: "error", message: "Asset id is required." };
  }

  if (assigneeKind !== "employee" && assigneeKind !== "location") {
    return {
      status: "error",
      message: "Choose whether to assign to an employee or a location.",
    };
  }

  if (assigneeKind === "employee" && !employeeId) {
    return {
      status: "error",
      message: "Select an employee to assign this asset to.",
    };
  }

  if (assigneeKind === "location" && !locationId) {
    return {
      status: "error",
      message: "Select a location / office to assign this asset to.",
    };
  }

  const organizationId = await resolveOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "No organization is configured." };
  }

  const asset = await prisma.asset.findFirst({
    where: scopedAssetWhere(actor.access, "assign", assetId, organizationId),
  });

  if (!asset) {
    return { status: "error", message: ASSET_NOT_FOUND };
  }

  // Assigning to an office moves the asset there: needs assign on both sides.
  if (
    assigneeKind === "location" &&
    !actor.access.canMove("assign", asset, {
      category: asset.category,
      locationId,
      categoryDefinitionId: asset.categoryDefinitionId,
      responsibleDepartmentId: asset.responsibleDepartmentId,
    })
  ) {
    return {
      status: "error",
      message: "Your asset access does not cover that location.",
    };
  }

  if (!(await kitChildrenInScope(actor.access, "assign", assetId, organizationId))) {
    return { status: "error", message: KIT_OUT_OF_SCOPE_MESSAGE };
  }

  const pairedRefusal = pairedChildAssignRefusal(asset);
  if (pairedRefusal) {
    return { status: "error", message: pairedRefusal };
  }

  const keptFor = asset.setAsideForEmployeeId
    ? await prisma.employee.findUnique({ where: { id: asset.setAsideForEmployeeId }, select: { firstName: true, lastName: true, preferredName: true } })
    : null;
  const keptRefusal = assignSetAsideRefusal(asset, { kind: assigneeKind, employeeId }, keptFor ? `${keptFor.preferredName?.trim() || keptFor.firstName} ${keptFor.lastName}` : null);
  if (keptRefusal) {
    return { status: "error", message: keptRefusal };
  }

  if (
    asset.status === "RETIRED" ||
    asset.status === "LOST" ||
    asset.status === "STOLEN"
  ) {
    return {
      status: "error",
      message: `This asset is ${asset.status.toLowerCase()} and cannot be assigned.`,
    };
  }

  if (asset.status === "AWAITING_CHECK") {
    return {
      status: "error",
      message:
        "This asset is waiting to be checked. Edit it and set it to Available once it is ready to issue.",
    };
  }

  if (assigneeKind === "employee") {
    const employee = await prisma.employee.findFirst({
      where: {
        id: employeeId!,
        organizationId,
        isArchived: false,
      },
      select: { id: true },
    });
    if (!employee) {
      return { status: "error", message: "Employee not found." };
    }
  } else {
    const location = await prisma.location.findFirst({
      where: {
        id: locationId!,
        organizationId,
        status: "ACTIVE",
      },
      select: { id: true },
    });
    if (!location) {
      return { status: "error", message: "Location not found." };
    }
  }

  const openAssignment = await prisma.assetAssignment.findFirst({
    where: {
      assetId,
      organizationId,
      returnedAt: null,
    },
    select: {
      id: true,
      assignedAt: true,
      employeeId: true,
      locationId: true,
    },
  });

  if (openAssignment && previousReturnedAt < openAssignment.assignedAt) {
    return {
      status: "error",
      message:
        "The previous return date cannot be before that assignment started.",
    };
  }

  if (openAssignment && assignedAt < previousReturnedAt) {
    return {
      status: "error",
      message:
        "The new assignment date cannot be before the previous custody ended.",
    };
  }

  const wasAssigned =
    Boolean(asset.assignedEmployeeId) || asset.status === "ASSIGNED";
  const changingCustodian =
    assigneeKind === "employee"
      ? asset.assignedEmployeeId !== employeeId
      : asset.locationId !== locationId || Boolean(asset.assignedEmployeeId);

  const assignmentTypeParsed = parseAssetAssignmentType(
    textValue(formData, "assignmentType"),
  );
  const effectiveType =
    wasAssigned && changingCustodian
      ? ("TRANSFER" as const)
      : assigneeKind === "location"
        ? (assignmentTypeParsed ?? "OFFICE")
        : (assignmentTypeParsed ?? "ISSUE");

  if (effectiveType === "TRANSFER" && !actor.access.canOn("transfer", asset)) {
    return {
      status: "error",
      message: "This asset is already assigned. Transferring it needs transfer access.",
    };
  }

  // expectedReturnAt: required for LOAN; optional otherwise. Metrics/jobs read open rows.
  if (effectiveType === "LOAN" && !expectedReturnAt) {
    return {
      status: "error",
      message: "Enter the expected return date for a loan.",
    };
  }
  if (expectedReturnAt && expectedReturnAt < assignedAt) {
    return {
      status: "error",
      message: "Expected return cannot be before the assignment date.",
    };
  }

  const previousEmployeeId = asset.assignedEmployeeId;
  const audit = await getAuditRequestMetadata(formData);

  try {
    await prisma.$transaction(async (tx) => {
      await lockAssetCustody(tx, asset);
      const children = await listChildAssets(tx, assetId, organizationId);
      const targets = [
        {
          id: asset.id,
          assetNumber: asset.assetNumber,
          condition: asset.condition,
          locationId: asset.locationId,
        },
        ...children.map((child) => ({
          id: child.id,
          assetNumber: child.assetNumber,
          condition: child.condition,
          locationId: child.locationId,
        })),
      ];

      for (const target of targets) {
        const open = await tx.assetAssignment.findFirst({
          where: {
            assetId: target.id,
            organizationId,
            returnedAt: null,
          },
          select: { id: true, assignedAt: true },
        });

        if (open) {
          if (previousReturnedAt < open.assignedAt) {
            throw new Error("PREVIOUS_RETURN_BEFORE_ASSIGN");
          }
          if (assignedAt < previousReturnedAt) {
            throw new Error("ASSIGN_BEFORE_PREVIOUS_RETURN");
          }
          await tx.assetAssignment.update({
            where: { id: open.id },
            data: { returnedAt: previousReturnedAt },
          });
        }

        await tx.assetAssignment.create({
          data: {
            organizationId,
            assetId: target.id,
            employeeId: assigneeKind === "employee" ? employeeId : null,
            locationId: assigneeKind === "location" ? locationId : null,
            assignmentType: effectiveType,
            assignedAt,
            originalAssignedOn,
            originalAssignedPrecision,
            expectedReturnAt,
            notes:
              target.id === assetId
                ? notes
                : notes
                  ? `${notes} (moved with parent ${asset.assetNumber})`
                  : `Moved with parent ${asset.assetNumber}`,
            conditionAtIssue,
            assignedByUserId: actor.actor.userId,
          },
        });

        await tx.asset.update({
          where: { id: target.id },
          data: {
            assignedEmployeeId: assigneeKind === "employee" ? employeeId : null,
            locationId:
              assigneeKind === "location" ? locationId : target.locationId,
            status: "ASSIGNED",
            condition: conditionAtIssue ?? target.condition,
            // Given to the person it was kept for: it is no longer set aside.
            setAsideForEmployeeId: null,
            setAsideAt: null,
            setAsideByUserId: null,
          },
        });
      }
      if (assigneeKind === "employee" && employeeId) {
        await receiveWhileLeaving(tx, organizationId, employeeId);
      }

      await tx.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          organizationId,
          moduleKey: "assets",
          action: "ASSET_ASSIGNED",
          entityType: "Asset",
          entityId: assetId,
          description:
            assigneeKind === "employee"
              ? `Assigned ${asset.assetNumber} to employee ${employeeId} on ${toDateOnlyIso(assignedAt)}${
                  children.length
                    ? ` (with ${children.length} paired item${children.length === 1 ? "" : "s"})`
                    : ""
                }.`
              : `Assigned ${asset.assetNumber} to location ${locationId} on ${toDateOnlyIso(assignedAt)}${
                  children.length
                    ? ` (with ${children.length} paired item${children.length === 1 ? "" : "s"})`
                    : ""
                }.`,
          newValues: {
            assigneeKind,
            employeeId: assigneeKind === "employee" ? employeeId : null,
            locationId: assigneeKind === "location" ? locationId : null,
            assignmentType: effectiveType,
            assignedAt: toDateOnlyIso(assignedAt),
            expectedReturnAt: expectedReturnAt
              ? toDateOnlyIso(expectedReturnAt)
              : null,
            childAssetIds: children.map((child) => child.id),
          },
          ...audit,
        },
      });
    });
  } catch (error) {
    if (error instanceof ConcurrentChangeError) {
      return { status: "error", message: error.message };
    }
    if (error instanceof Error) {
      if (error.message === "PREVIOUS_RETURN_BEFORE_ASSIGN") {
        return {
          status: "error",
          message:
            "The previous return date cannot be before an open assignment started (including a paired item).",
        };
      }
      if (error.message === "ASSIGN_BEFORE_PREVIOUS_RETURN") {
        return {
          status: "error",
          message:
            "The new assignment date cannot be before previous custody ended (including a paired item).",
        };
      }
    }
    throw error;
  }

  await refreshExits(organizationId, { assetId, employeeIds: [previousEmployeeId, employeeId] });
  revalidateAssetPaths(assetId, previousEmployeeId);
  if (employeeId) {
    revalidateAssetPaths(assetId, employeeId);
  }
  const redirectTo = nullableText(formData, "redirectTo");
  const safeRedirectTo = safeRedirectPath(redirectTo, "");
  if (safeRedirectTo) {
    redirect(safeRedirectTo);
  }
  redirect(`/assets/${assetId}`);
}

function parseAssetReturnForm(formData: FormData):
  | {
      ok: true;
      assetId: string;
      notes: string | null;
      conditionAtReturn: ReturnType<typeof parseAssetCondition> | undefined;
      nextStatus: AssetReturnNextStatus;
      returnedAt: Date;
    }
  | { ok: false; message: string } {
  const assetId = textValue(formData, "assetId");
  if (!assetId) {
    return { ok: false, message: "Asset id is required." };
  }

  const returnedAtResult = parseRequiredDate(formData, "returnedAt");
  if (!returnedAtResult.ok) {
    return { ok: false, message: "Enter the date this asset was returned." };
  }

  const nextStatusRaw =
    parseAssetStatus(textValue(formData, "nextStatus")) ?? "AVAILABLE";
  if (
    nextStatusRaw !== "AVAILABLE" &&
    nextStatusRaw !== "AWAITING_CHECK" &&
    nextStatusRaw !== "IN_REPAIR" &&
    nextStatusRaw !== "RETIRED"
  ) {
    return {
      ok: false,
      message: "After return, status must be Available, Awaiting check, In repair, or Retired.",
    };
  }

  return {
    ok: true,
    assetId,
    notes: nullableText(formData, "notes"),
    conditionAtReturn:
      parseAssetCondition(textValue(formData, "conditionAtReturn")) ??
      undefined,
    nextStatus: nextStatusRaw,
    returnedAt: returnedAtResult.value,
  };
}

/** Assets detail/register return — redirects to the asset page on success. */
export async function returnAsset(
  _previousState: AssetFormState,
  formData: FormData,
): Promise<AssetFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "Assets are not enabled." };
  }

  const actor = await requireAssetActor("assign");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const parsed = parseAssetReturnForm(formData);
  if (!parsed.ok) {
    return { status: "error", message: parsed.message };
  }

  const organizationId = await resolveOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "No organization is configured." };
  }

  const result = await executeAssetReturn({
    organizationId,
    assetId: parsed.assetId,
    actorUserId: actor.actor.userId,
    returnedAt: parsed.returnedAt,
    conditionAtReturn: parsed.conditionAtReturn,
    nextStatus: parsed.nextStatus,
    notes: parsed.notes,
    audit: await getAuditRequestMetadata(formData),
    access: actor.access,
  });

  if (!result.ok) {
    return { status: "error", message: result.message };
  }

  await refreshExits(organizationId, { assetId: parsed.assetId, employeeIds: [result.previousEmployeeId] });
  revalidateAssetPaths(parsed.assetId, result.previousEmployeeId);
  // The register's side panel sends people back to the list they were on.
  const safeRedirectTo = safeRedirectPath(nullableText(formData, "redirectTo"), "");
  redirect(safeRedirectTo || `/assets/${parsed.assetId}`);
}

export type ReturnEmployeeAssetState = {
  status: "idle" | "error" | "success";
  message: string;
};

/**
 * Modal-friendly employee check-in / return.
 * Same custody + register + audit effects as `returnAsset`, but:
 * - requires `employeeId` and verifies the asset is assigned to that employee
 * - returns success/error (no redirect) for offboarding / people surfaces
 *
 * FormData: assetId, employeeId, returnedAt (YYYY-MM-DD),
 * optional conditionAtReturn, nextStatus, notes.
 * Authz: assign on this asset (and any paired children).
 */
export async function returnEmployeeAsset(
  _previousState: ReturnEmployeeAssetState,
  formData: FormData,
): Promise<ReturnEmployeeAssetState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "Assets are not enabled." };
  }

  const actor = await requireAssetActor("assign");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const employeeId = textValue(formData, "employeeId");
  if (!employeeId) {
    return { status: "error", message: "Employee id is required." };
  }

  const parsed = parseAssetReturnForm(formData);
  if (!parsed.ok) {
    return { status: "error", message: parsed.message };
  }

  const organizationId = await resolveOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "No organization is configured." };
  }

  // A leaver's computer or phone holds their work, so it is not ready to issue
  // again until somebody says it was checked.
  const unchecked =
    parsed.nextStatus === "AVAILABLE" &&
    textValue(formData, "checked") !== "yes" &&
    (await prisma.asset.count({
      where: {
        id: parsed.assetId,
        organizationId,
        category: { in: ["COMPUTER_EQUIPMENT", "MOBILE_DEVICES"] },
        assignedEmployee: { offboardingCases: { some: { status: { in: ["OPEN", "CLEARED"] } } } },
      },
    })) > 0;
  const result = await executeAssetReturn({
    organizationId,
    assetId: parsed.assetId,
    actorUserId: actor.actor.userId,
    returnedAt: parsed.returnedAt,
    conditionAtReturn: parsed.conditionAtReturn,
    nextStatus: unchecked ? "AWAITING_CHECK" : parsed.nextStatus,
    notes: parsed.notes,
    audit: await getAuditRequestMetadata(formData),
    access: actor.access,
    expectedEmployeeId: employeeId,
  });

  if (!result.ok) {
    return { status: "error", message: result.message };
  }

  await refreshExits(organizationId, { assetId: parsed.assetId, employeeIds: [employeeId] });
  revalidateAssetPaths(parsed.assetId, employeeId);
  return {
    status: "success",
    message: unchecked
      ? `Returned ${result.assetNumber}. It has to be checked before it is issued again.`
      : `Returned ${result.assetNumber}.`,
  };
}

/**
 * Correct custody dates on an existing movement without creating a new assignment.
 */
export async function updateAssetAssignment(
  _previousState: AssetFormState,
  formData: FormData,
): Promise<AssetFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "Assets are not enabled." };
  }

  const actor = await requireAssetActor("assign");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const assignmentId = textValue(formData, "assignmentId");
  const assetId = textValue(formData, "assetId");
  const assignedAtResult = parseRequiredDate(formData, "assignedAt");
  if (!assignedAtResult.ok) {
    return {
      status: "error",
      message: "Enter the date this asset was assigned.",
    };
  }
  const assignedAt = assignedAtResult.value;

  const returnedAtRaw = nullableText(formData, "returnedAt");
  const returnedAt = parseOptionalDate(returnedAtRaw);

  if (returnedAtRaw && !returnedAt) {
    return {
      status: "error",
      message: "Enter a valid return date (YYYY-MM-DD).",
    };
  }

  if (returnedAt && returnedAt < assignedAt) {
    return {
      status: "error",
      message: "The return date cannot be before the assignment date.",
    };
  }

  const expectedReturnAtRaw = nullableText(formData, "expectedReturnAt");
  const expectedReturnAt = parseOptionalDate(expectedReturnAtRaw);
  if (expectedReturnAtRaw && !expectedReturnAt) {
    return {
      status: "error",
      message: "Enter a valid expected return date (YYYY-MM-DD).",
    };
  }
  if (expectedReturnAt && expectedReturnAt < assignedAt) {
    return {
      status: "error",
      message: "Expected return cannot be before the assignment date.",
    };
  }

  if (!assignmentId || !assetId) {
    return { status: "error", message: "Assignment is required." };
  }

  const organizationId = await resolveOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "No organization is configured." };
  }

  const assignment = await prisma.assetAssignment.findFirst({
    where: {
      id: assignmentId,
      assetId,
      organizationId,
      asset: actor.access.where("assign"),
    },
    select: {
      id: true,
      assignedAt: true,
      expectedReturnAt: true,
      returnedAt: true,
      employeeId: true,
      locationId: true,
      asset: { select: { assetNumber: true, assignedEmployeeId: true } },
    },
  });

  if (!assignment) {
    return { status: "error", message: "Assignment not found." };
  }

  const wasOpen = assignment.returnedAt === null;
  const willBeOpen = returnedAt === null;

  // Only one open assignment per asset.
  if (willBeOpen && !wasOpen) {
    const otherOpen = await prisma.assetAssignment.findFirst({
      where: {
        assetId,
        organizationId,
        returnedAt: null,
        id: { not: assignmentId },
      },
      select: { id: true },
    });
    if (otherOpen) {
      return {
        status: "error",
        message:
          "Another open assignment already exists. Return or close it before reopening this one.",
      };
    }
  }

  const audit = await getAuditRequestMetadata(formData);

  try {
    await prisma.$transaction(async (tx) => {
      await lockAdvisoryXact(tx, "asset-custody", assetId);
      const current = await tx.assetAssignment.findUnique({
        where: { id: assignmentId },
        select: { returnedAt: true },
      });
      if (!current || (current.returnedAt === null) !== wasOpen) {
        throw new ConcurrentChangeError(CUSTODY_CHANGED_MESSAGE);
      }
      if (willBeOpen && !wasOpen) {
        const otherOpen = await tx.assetAssignment.count({
          where: {
            assetId,
            organizationId,
            returnedAt: null,
            id: { not: assignmentId },
          },
        });
        if (otherOpen > 0) {
          throw new ConcurrentChangeError(CUSTODY_CHANGED_MESSAGE);
        }
      }

      await tx.assetAssignment.update({
        where: { id: assignmentId },
        data: {
          assignedAt,
          expectedReturnAt,
          returnedAt,
        },
      });

      if (wasOpen && !willBeOpen) {
        const wasOfficeAssignment =
          Boolean(assignment.locationId) && !assignment.employeeId;
        await tx.asset.update({
          where: { id: assetId },
          data: {
            assignedEmployeeId: null,
            ...(wasOfficeAssignment ? { locationId: null } : {}),
            status: "AVAILABLE",
          },
        });
      }

      if (!wasOpen && willBeOpen) {
        await tx.asset.update({
          where: { id: assetId },
          data: {
            assignedEmployeeId: assignment.employeeId,
            locationId: assignment.locationId ?? undefined,
            status: "ASSIGNED",
          },
        });
        if (assignment.employeeId) {
          await receiveWhileLeaving(tx, organizationId, assignment.employeeId);
        }
      }

      await tx.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          organizationId,
          moduleKey: "assets",
          action: "ASSET_ASSIGNMENT_UPDATED",
          entityType: "AssetAssignment",
          entityId: assignmentId,
          description: `Updated custody dates for ${assignment.asset.assetNumber}.`,
          oldValues: {
            assignedAt: toDateOnlyIso(assignment.assignedAt),
            expectedReturnAt: assignment.expectedReturnAt
              ? toDateOnlyIso(assignment.expectedReturnAt)
              : null,
            returnedAt: assignment.returnedAt
              ? toDateOnlyIso(assignment.returnedAt)
              : null,
          },
          newValues: {
            assignedAt: toDateOnlyIso(assignedAt),
            expectedReturnAt: expectedReturnAt
              ? toDateOnlyIso(expectedReturnAt)
              : null,
            returnedAt: returnedAt ? toDateOnlyIso(returnedAt) : null,
          },
          ...audit,
        },
      });
    });
  } catch (error) {
    if (error instanceof ConcurrentChangeError) {
      return { status: "error", message: error.message };
    }
    throw error;
  }

  await refreshExits(organizationId, { assetId, employeeIds: [assignment.employeeId] });
  revalidateAssetPaths(assetId, assignment.employeeId);
  redirect(`/assets/${assetId}`);
}

/**
 * Guided disposal / lost / stolen — closes open custody, sets terminal status,
 * writes ASSET_DISPOSED audit. Assignment history is preserved (returnedAt set).
 * Assign already refuses RETIRED/LOST/STOLEN without a reactivation path.
 */
export async function disposeAsset(
  _previousState: AssetFormState,
  formData: FormData,
): Promise<AssetFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "Assets are not enabled." };
  }

  const actor = await requireAssetActor("approve_disposal");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const assetId = textValue(formData, "assetId");
  const confirmed = textValue(formData, "confirmDispose") === "yes";
  const disposalStatusRaw = textValue(formData, "disposalStatus");
  const notes = nullableText(formData, "notes");
  const disposedAtResult = parseRequiredDate(formData, "disposedAt");
  if (!disposedAtResult.ok) {
    return {
      status: "error",
      message: "Enter the date this asset was disposed / reported.",
    };
  }
  const disposedAt = disposedAtResult.value;

  if (!assetId) {
    return { status: "error", message: "Asset id is required." };
  }

  if (!confirmed) {
    return {
      status: "error",
      message: "Confirm disposal before continuing.",
    };
  }

  if (!isAssetDisposalStatus(disposalStatusRaw)) {
    return {
      status: "error",
      message: "Choose Retired, Lost, or Stolen.",
    };
  }
  const disposalStatus: AssetDisposalStatus = disposalStatusRaw;

  if (!notes || notes.length < 3) {
    return {
      status: "error",
      message: "Add a short reason / notes for the audit trail.",
    };
  }

  const organizationId = await resolveOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "No organization is configured." };
  }

  const asset = await prisma.asset.findFirst({
    where: scopedAssetWhere(actor.access, "approve_disposal", assetId, organizationId),
  });

  if (!asset) {
    return { status: "error", message: ASSET_NOT_FOUND };
  }

  if (!(await kitChildrenInScope(actor.access, "approve_disposal", assetId, organizationId))) {
    return { status: "error", message: KIT_OUT_OF_SCOPE_MESSAGE };
  }

  if (asset.parentAssetId) {
    return {
      status: "error",
      message:
        "This asset is paired under a parent. Dispose the parent (or unpair first).",
    };
  }

  if (isAssetDisposalStatus(asset.status)) {
    return {
      status: "error",
      message: `This asset is already ${asset.status.toLowerCase()}.`,
    };
  }

  const previousEmployeeId = asset.assignedEmployeeId;
  const audit = await getAuditRequestMetadata(formData);

  try {
    await prisma.$transaction(async (tx) => {
      await lockAssetCustody(tx, asset);
      const children = await listChildAssets(tx, assetId, organizationId);
      const targets = [
        {
          id: asset.id,
          assetNumber: asset.assetNumber,
          condition: asset.condition,
        },
        ...children.map((child) => ({
          id: child.id,
          assetNumber: child.assetNumber,
          condition: child.condition,
        })),
      ];

      for (const target of targets) {
        const open = await tx.assetAssignment.findFirst({
          where: {
            assetId: target.id,
            organizationId,
            returnedAt: null,
          },
          select: { id: true, assignedAt: true },
        });

        if (open) {
          const returnAt =
            disposedAt < open.assignedAt ? open.assignedAt : disposedAt;
          await tx.assetAssignment.update({
            where: { id: open.id },
            data: {
              returnedAt: returnAt,
              conditionAtReturn: target.condition,
              notes: notes
                ? `Closed on disposal: ${notes}`
                : "Closed on disposal",
            },
          });
        }

        await tx.asset.update({
          where: { id: target.id },
          data: {
            assignedEmployeeId: null,
            status: disposalStatus,
          },
        });
      }

      await tx.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          organizationId,
          moduleKey: "assets",
          action: "ASSET_DISPOSED",
          entityType: "Asset",
          entityId: assetId,
          description: `Marked ${asset.assetNumber} as ${disposalStatus.toLowerCase()} on ${toDateOnlyIso(disposedAt)}${
            children.length
              ? ` (with ${children.length} paired item${children.length === 1 ? "" : "s"})`
              : ""
          }.`,
          oldValues: {
            status: asset.status,
            assignedEmployeeId: asset.assignedEmployeeId,
          },
          newValues: {
            status: disposalStatus,
            disposedAt: toDateOnlyIso(disposedAt),
            notes,
            childAssetIds: children.map((child) => child.id),
          },
          ...audit,
        },
      });
    });
  } catch (error) {
    if (error instanceof ConcurrentChangeError) {
      return { status: "error", message: error.message };
    }
    throw error;
  }

  await refreshExits(organizationId, { assetId, employeeIds: [previousEmployeeId] });
  revalidateAssetPaths(assetId, previousEmployeeId);
  redirect(`/assets/${assetId}`);
}

