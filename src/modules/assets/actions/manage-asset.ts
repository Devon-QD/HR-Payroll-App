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
import { supplierIdFor } from "@/src/modules/inventory/services/supplier-link";
import { settleModelNames } from "@/src/modules/assets/data/get-model-names";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { refreshExits } from "@/src/modules/hr/services/refresh-exits";
import { receiveWhileLeaving } from "@/src/modules/assets/services/exit-assets";
import {
  ASSET_NOT_FOUND,
  KIT_OUT_OF_SCOPE_MESSAGE,
  assignAssetCustody,
  kitChildrenInScope,
  scopedAssetWhere,
} from "@/src/modules/assets/services/assign-asset";
import { openRepair } from "@/src/modules/assets/services/repairs";
import { executeAssetReturn, leaverEquipmentNeedsCheck, type AssetReturnNextStatus } from "@/src/modules/assets/services/return-asset";
import {
  ConcurrentChangeError,
  STALE_EDIT_MESSAGE,
  assertClaimed,
  isUniqueConstraintError,
  lockAdvisoryXact,
  parseExpectedUpdatedAt,
} from "@/src/lib/db-concurrency";
import { formatSequenceReference } from "@/src/modules/admin/lib/numbering-sequence";
import { requireAssetActor } from "@/src/modules/assets/authz/get-asset-access";
import {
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
  heldStatus,
  lockAssetCustody,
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
import { noteAssetMove } from "@/src/modules/assets/lib/asset-place";
import { DISPOSAL_OUTCOME_LABELS, DISPOSAL_REASON_LABELS, readDisposal, statusForReason } from "@/src/modules/assets/lib/asset-lifetime";
import { endDisposal, recordDisposal } from "@/src/modules/assets/services/asset-disposal";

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

/** One open assignment per asset (also kept by the database). */
const ANOTHER_OPEN_ASSIGNMENT_MESSAGE =
  "Another open assignment already exists. Return or close it before reopening this one.";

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
      message: Object.values(checked.errors)[0] ?? "Some details need attention. Check the highlighted boxes and try again.",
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
      "Use No longer used on the asset page — free status edit cannot set disposal statuses.";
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

export async function createAsset(
  _previousState: AssetFormState,
  formData: FormData,
): Promise<AssetFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }

  const actor = await requireAssetActor("register");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const validation = validateAssetFields(formData);
  if (!validation.valid) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors: validation.fieldErrors,
    };
  }

  const organizationId = await resolveOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }
  // One spelling per make and model: "hp laserjet  m404" is saved as the register's "HP" "LaserJet M404".
  Object.assign(validation.values, await settleModelNames(organizationId, validation.values));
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
      await noteAssetMove(tx, actor.actor.userId, "NEW");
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
    return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }

  const actor = await requireAssetActor("edit");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const id = textValue(formData, "id");
  if (!id) {
    return { status: "error", message: "Something went wrong opening this asset. Refresh the page and try again." };
  }

  const validation = validateAssetFields(formData);
  if (!validation.valid) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors: validation.fieldErrors,
    };
  }

  const organizationId = await resolveOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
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
      manufacturer: true,
      modelName: true,
      _count: { select: { assignments: { where: { returnedAt: null } } } },
    },
  });

  if (!existing) {
    return { status: "error", message: ASSET_NOT_FOUND };
  }
  // A make or model changed here is saved in the register's spelling; one left as it was stays untouched.
  if (validation.values.manufacturer !== existing.manufacturer || validation.values.modelName !== existing.modelName) {
    const settled = await settleModelNames(organizationId, validation.values);
    if (validation.values.manufacturer !== existing.manufacturer) validation.values.manufacturer = settled.manufacturer;
    if (validation.values.modelName !== existing.modelName) validation.values.modelName = settled.modelName;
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

  // While someone has it, it is either with them or in repair. Saving other
  // details never takes it out of repair; only choosing so does.
  const isInCustody =
    Boolean(existing.assignedEmployeeId) || existing.status === "ASSIGNED" || existing._count.assignments > 0;
  const nextStatus: typeof validation.values.status = isInCustody
    ? heldStatus(existing.status, textValue(formData, "status"))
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
      await noteAssetMove(tx, actor.actor.userId, "EDIT");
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
    return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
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
      message: "Enter the expected return date as day/month/year, or pick it from the calendar.",
    };
  }

  const previousReturnedAtRaw = nullableText(formData, "previousReturnedAt");

  if (!assetId) {
    return { status: "error", message: "Something went wrong opening this asset. Refresh the page and try again." };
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
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const result = await assignAssetCustody({
    organizationId,
    access: actor.access,
    actorUserId: actor.actor.userId,
    assetId,
    assigneeKind,
    employeeId,
    locationId,
    notes,
    conditionAtIssue,
    assignedAt,
    originalAssignedOn,
    originalAssignedPrecision,
    expectedReturnAt,
    previousReturnedAt: parseOptionalDate(previousReturnedAtRaw),
    assignmentType: textValue(formData, "assignmentType"),
    audit: await getAuditRequestMetadata(formData),
  });
  if (!result.ok) {
    return { status: "error", message: result.message };
  }
  const previousEmployeeId = result.previousEmployeeId;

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
      toLocationId: string | null;
    }
  | { ok: false; message: string } {
  const assetId = textValue(formData, "assetId");
  if (!assetId) {
    return { ok: false, message: "Something went wrong opening this asset. Refresh the page and try again." };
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
    toLocationId: nullableText(formData, "toLocationId"),
  };
}

/** Assets detail/register return — redirects to the asset page on success. */
export async function returnAsset(
  _previousState: AssetFormState,
  formData: FormData,
): Promise<AssetFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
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
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const result = await executeAssetReturn({
    organizationId,
    assetId: parsed.assetId,
    actorUserId: actor.actor.userId,
    returnedAt: parsed.returnedAt,
    conditionAtReturn: parsed.conditionAtReturn,
    nextStatus: parsed.nextStatus,
    notes: parsed.notes,
    toLocationId: parsed.toLocationId,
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
    return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }

  const actor = await requireAssetActor("assign");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const employeeId = textValue(formData, "employeeId");
  if (!employeeId) {
    return { status: "error", message: "Something went wrong opening this employee's record. Refresh the page and try again." };
  }

  const parsed = parseAssetReturnForm(formData);
  if (!parsed.ok) {
    return { status: "error", message: parsed.message };
  }

  const organizationId = await resolveOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const unchecked =
    parsed.nextStatus === "AVAILABLE" && textValue(formData, "checked") !== "yes" && (await leaverEquipmentNeedsCheck(organizationId, parsed.assetId));
  const result = await executeAssetReturn({
    organizationId,
    assetId: parsed.assetId,
    actorUserId: actor.actor.userId,
    returnedAt: parsed.returnedAt,
    conditionAtReturn: parsed.conditionAtReturn,
    nextStatus: unchecked ? "AWAITING_CHECK" : parsed.nextStatus,
    notes: parsed.notes,
    toLocationId: parsed.toLocationId,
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
    return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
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
      message: "Enter the return date as day/month/year, or pick it from the calendar.",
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
      message: "Enter the expected return date as day/month/year, or pick it from the calendar.",
    };
  }
  if (expectedReturnAt && expectedReturnAt < assignedAt) {
    return {
      status: "error",
      message: "Expected return cannot be before the assignment date.",
    };
  }

  if (!assignmentId || !assetId) {
    return { status: "error", message: "Something went wrong opening this assignment. Refresh the page and try again." };
  }

  const organizationId = await resolveOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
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
    return { status: "error", message: "We couldn't find this assignment. It may have been deleted — refresh the page." };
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
        message: ANOTHER_OPEN_ASSIGNMENT_MESSAGE,
      };
    }
  }

  const audit = await getAuditRequestMetadata(formData);

  try {
    await prisma.$transaction(async (tx) => {
      await noteAssetMove(tx, actor.actor.userId, "CUSTODY");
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
          // Correcting the date of a hand-over that was already closed does not change who took it back.
          ...(wasOpen && !willBeOpen ? { returnedByUserId: actor.actor.userId } : {}),
          ...(!wasOpen && willBeOpen ? { returnedByUserId: null } : {}),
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
            // What a repairer still has is not ready to give out.
            status: (await openRepair(tx, assetId)) ? "IN_REPAIR" : "AVAILABLE",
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
    // The database also keeps one open assignment per asset.
    if (isUniqueConstraintError(error)) {
      return { status: "error", message: ANOTHER_OPEN_ASSIGNMENT_MESSAGE };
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
 * Assign refuses RETIRED/LOST/STOLEN; reinstateAsset (below) brings one back.
 */
export async function disposeAsset(
  _previousState: AssetFormState,
  formData: FormData,
): Promise<AssetFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }

  const actor = await requireAssetActor("approve_disposal");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const assetId = textValue(formData, "assetId");
  const confirmed = textValue(formData, "confirmDispose") === "yes";
  const read = readDisposal({
    reason: nullableText(formData, "reason"),
    outcome: nullableText(formData, "outcome"),
    proceeds: nullableText(formData, "proceeds"),
    note: nullableText(formData, "notes"),
  });
  const disposedAtResult = parseRequiredDate(formData, "disposedAt");
  if (!disposedAtResult.ok) {
    return {
      status: "error",
      message: "Enter the date it stopped being used, or was found to be missing.",
    };
  }
  const disposedAt = disposedAtResult.value;

  if (!assetId) {
    return { status: "error", message: "Something went wrong opening this asset. Refresh the page and try again." };
  }

  if (!confirmed) {
    return { status: "error", message: "Tick the box to confirm." };
  }
  if (!read.ok) {
    return { status: "error", message: read.message };
  }
  const { reason, outcome, proceeds, note } = read.value;
  const disposalStatus: AssetDisposalStatus = statusForReason(reason);
  const why = [DISPOSAL_REASON_LABELS[reason], outcome ? DISPOSAL_OUTCOME_LABELS[outcome] : null, note].filter(Boolean).join(" · ");
  if (toDateOnlyIso(disposedAt)! > todayIsoDate()) {
    return { status: "error", message: "The date cannot be in the future." };
  }

  const organizationId = await resolveOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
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

      await recordDisposal(tx, {
        organizationId,
        assetIds: targets.map((target) => target.id),
        status: disposalStatus,
        on: disposedAt,
        userId: actor.actor.userId,
        details: read.value,
      });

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
              returnedByUserId: actor.actor.userId,
              returnNotes: `Closed on disposal: ${why}`,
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
            reason,
            outcome,
            proceeds,
            notes: note,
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


const REINSTATE_STATUSES = ["AVAILABLE", "AWAITING_CHECK"] as const;
type ReinstateStatus = (typeof REINSTATE_STATUSES)[number];

/**
 * Undo a disposal: a lost or stolen asset that was found, or one retired by
 * mistake, goes back into stock (available, or waiting for a check). Same
 * permission as marking it disposed. Nothing is deleted: custody history and
 * the disposal stay on the record, and an ASSET_REINSTATED event is added.
 * Paired items that went with it come back with it.
 */
export async function reinstateAsset(
  _previousState: AssetFormState,
  formData: FormData,
): Promise<AssetFormState> {
  if (!(await isFeatureEnabled("assets"))) {
    return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }

  const actor = await requireAssetActor("approve_disposal");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const assetId = textValue(formData, "assetId");
  const reason = nullableText(formData, "reason");
  const nextStatusRaw = textValue(formData, "nextStatus") || "AVAILABLE";
  if (!assetId) {
    return { status: "error", message: "Something went wrong opening this asset. Refresh the page and try again." };
  }
  if (!reason || reason.length < 3) {
    return {
      status: "error",
      message: "Say why the asset is back, for example “Found in the store room”.",
    };
  }
  if (!(REINSTATE_STATUSES as readonly string[]).includes(nextStatusRaw)) {
    return { status: "error", message: "Choose Available or Waiting for a check." };
  }
  const nextStatus = nextStatusRaw as ReinstateStatus;

  const organizationId = await resolveOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  }

  const asset = await prisma.asset.findFirst({
    where: scopedAssetWhere(actor.access, "approve_disposal", assetId, organizationId),
  });
  if (!asset) {
    return { status: "error", message: ASSET_NOT_FOUND };
  }
  if (!isAssetDisposalStatus(asset.status)) {
    return { status: "error", message: "This asset is not retired, lost or stolen, so there is nothing to reinstate." };
  }
  if (asset.parentAssetId) {
    return {
      status: "error",
      message: "This asset is paired under another one. Reinstate that one and this comes back with it.",
    };
  }
  if (!(await kitChildrenInScope(actor.access, "approve_disposal", assetId, organizationId))) {
    return { status: "error", message: KIT_OUT_OF_SCOPE_MESSAGE };
  }

  const previousStatus = asset.status;
  const audit = await getAuditRequestMetadata(formData);

  try {
    await prisma.$transaction(async (tx) => {
      await lockAssetCustody(tx, asset);
      const children = (await listChildAssets(tx, assetId, organizationId)).filter(
        (child) => child.status === previousStatus,
      );

      await endDisposal(tx, { organizationId, assetIds: [asset.id, ...children.map((child) => child.id)], userId: actor.actor.userId });
      for (const target of [asset.id, ...children.map((child) => child.id)]) {
        await tx.asset.update({
          where: { id: target },
          data: { status: nextStatus, assignedEmployeeId: null },
        });
      }

      await tx.auditEvent.create({
        data: {
          userId: actor.actor.userId,
          organizationId,
          moduleKey: "assets",
          action: "ASSET_REINSTATED",
          entityType: "Asset",
          entityId: assetId,
          description: `Reinstated ${asset.assetNumber} (was ${previousStatus.toLowerCase()}, now ${
            nextStatus === "AVAILABLE" ? "available" : "waiting for a check"
          })${
            children.length
              ? ` with ${children.length} paired item${children.length === 1 ? "" : "s"}`
              : ""
          }: ${reason}`,
          oldValues: { status: previousStatus },
          newValues: {
            status: nextStatus,
            reason,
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

  revalidateAssetPaths(assetId, null);
  redirect(`/assets/${assetId}`);
}
