"use server";
import { coerceRecordKind } from "@/src/modules/registry/lib/registry-rules";

import { coerceNormalization, normalizeReference } from "@/src/modules/numbering/lib/reference-normalize";
import { coerceAuthorityKind } from "@/src/modules/registry/lib/registry-rules";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { isUniqueConstraintError } from "@/src/lib/db-concurrency";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { getRegistryViewer, type RegistryViewer } from "@/src/modules/registry/data/registry-access";
import { NumberingError, coerceFyFormat } from "@/src/modules/numbering/lib/numbering-format";
import { SEPARATORS, YEAR_STYLES, coerceSplitBy, type Separator, type YearStyle } from "@/src/modules/numbering/lib/simple-format";
import { parseImport, parseMapping } from "@/src/modules/registry/lib/import-register";
import { MAX_SPREADSHEET_BYTES, spreadsheetToCsv } from "@/src/modules/registry/lib/import-xlsx";
import { undoImport } from "@/src/modules/registry/services/registry-import";
import { RegistryError } from "@/src/modules/registry/services/registry-service";
import { TypeSetupError, installLibraryTypes, setupReferenceType, type TypeNumbering } from "@/src/modules/registry/services/type-setup-service";
import { STARTER_PROFILE_DETAILS, coerceProfile } from "@/src/modules/registry/lib/type-library";
import {
  CATEGORY_TEMPLATES,
  DESTINATION_TEMPLATES,
  REGISTRY_CAPABILITIES,
  REGISTRY_SETTING_CODE,
  coerceConfidentiality,
  coerceIssuerMode,
  coerceTrackingMode,
  normaliseCode,
  parseRegistrySettings,
} from "@/src/modules/registry/lib/registry-rules";

export type ConfigState = { status: "idle" | "success" | "error"; message: string };
export type ImportState = ConfigState & {
  batchId?: string;
  checked?: boolean;
  rowCount?: number;
  problems?: { line: number; message: string }[];
};

const MODULE_KEY = "registry";

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

async function manager(): Promise<RegistryViewer | null> {
  const viewer = await getRegistryViewer();
  return viewer?.canManage ? viewer : null;
}

const DENIED: ConfigState = { status: "error", message: "You don't have access to change Registry settings. Ask an administrator if you need it." };

function revalidateRegistry() {
  revalidatePath("/settings/registry", "layout");
  revalidatePath("/registry", "layout");
}

export async function saveRegistrySettingsAction(_previous: ConfigState, formData: FormData): Promise<ConfigState> {
  const viewer = await manager();
  if (!viewer) return DENIED;
  const value = parseRegistrySettings({
    enabled: formData.get("enabled") === "on",
    displayName: text(formData, "displayName"),
    // Older forms without the capability boxes keep what was saved.
    off: formData.has("capabilitiesShown")
      ? REGISTRY_CAPABILITIES.filter((key) => formData.get(`capability_${key}`) !== "on")
      : viewer.settings.off,
    ceiling: formData.has("ceiling") ? formData.get("ceiling") : viewer.settings.ceiling,
  });
  await prisma.$transaction(async (tx) => {
    const before = await tx.domainSetting.findUnique({
      where: { organizationId_settingCode: { organizationId: viewer.organizationId, settingCode: REGISTRY_SETTING_CODE } },
    });
    if (before) {
      await tx.domainSetting.update({ where: { id: before.id }, data: { value, status: "ACTIVE" } });
    } else {
      await tx.domainSetting.create({
        data: {
          organizationId: viewer.organizationId,
          settingCode: REGISTRY_SETTING_CODE,
          moduleKey: MODULE_KEY,
          name: "Administrative Registry",
          description: "Official reference numbers and the central register. Off by default.",
          dataType: "JSON",
          value,
        },
      });
    }
    await recordAuditEvent(tx, {
      ...(await getAuditRequestMetadata(formData)),
      userId: viewer.userId,
      organizationId: viewer.organizationId,
      moduleKey: MODULE_KEY,
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: REGISTRY_SETTING_CODE,
      description: `Registry ${value.enabled ? "on" : "off"}, named "${value.displayName}"${value.off.length ? `; switched off: ${value.off.join(", ")}` : ""}`,
      oldValues: before ? (before.value as object) : null,
      newValues: value,
    });
  });
  revalidatePath("/", "layout");
  return { status: "success", message: value.enabled ? `${value.displayName} is on.` : `${value.displayName} is off.` };
}

export async function saveDestinationAction(_previous: ConfigState, formData: FormData): Promise<ConfigState> {
  const viewer = await manager();
  if (!viewer) return DENIED;
  const id = text(formData, "id");
  const name = text(formData, "name");
  const code = normaliseCode(text(formData, "code"));
  if (!name || name.length > 80) return { status: "error", message: "Enter a name (up to 80 characters)." };
  if (!code) return { status: "error", message: "The code must be 1–20 capital letters, digits, _ or -." };
  const data = {
    name,
    code,
    description: text(formData, "description") || null,
    isActive: formData.get("isActive") === "on",
    kind: coerceAuthorityKind(text(formData, "kind")),
    normalization: coerceNormalization(text(formData, "normalization")),
  };
  try {
    await prisma.$transaction(async (tx) => {
      const before = id ? await tx.registryDestination.findFirst({ where: { id, organizationId: viewer.organizationId } }) : null;
      if (id && !before) throw new Error("NOT_FOUND");
      const saved = before
        ? await tx.registryDestination.update({ where: { id: before.id }, data })
        : await tx.registryDestination.create({ data: { ...data, organizationId: viewer.organizationId } });
      // A new matching rule re-keys this authority's references; if two of
      // them would then be the same reference the unique key refuses it.
      if (before && before.normalization !== data.normalization) {
        const rows = await tx.registryRecord.findMany({
          where: { organizationId: viewer.organizationId, namespaceKey: `AUTH:${before.id}`, referenceNumber: { not: null } },
          select: { id: true, referenceNumber: true },
        });
        for (const row of rows) {
          await tx.registryRecord.update({
            where: { id: row.id },
            data: { normalizedReference: normalizeReference(row.referenceNumber!, data.normalization) },
          });
        }
      }
      await recordAuditEvent(tx, {
        ...(await getAuditRequestMetadata(formData)),
        userId: viewer.userId,
        organizationId: viewer.organizationId,
        moduleKey: MODULE_KEY,
        action: before ? "UPDATE" : "CREATE",
        entityType: "RegistryDestination",
        entityId: saved.id,
        description: `${before ? "Updated" : "Added"} authority ${name}`,
      });
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return {
        status: "error",
        message: `The code ${code} is already used, or two of this authority's references would match under the new rule.`,
      };
    }
    if (error instanceof Error && error.message === "NOT_FOUND") return { status: "error", message: "Not found." };
    throw error;
  }
  revalidateRegistry();
  return { status: "success", message: `${name} saved.` };
}

export async function saveCategoryAction(_previous: ConfigState, formData: FormData): Promise<ConfigState> {
  const viewer = await manager();
  if (!viewer) return DENIED;
  const id = text(formData, "id");
  const name = text(formData, "name");
  if (!name || name.length > 60) return { status: "error", message: "Enter a category name (up to 60 characters)." };
  const data = { name, isActive: formData.get("isActive") === "on" };
  try {
    await prisma.$transaction(async (tx) => {
      const before = id ? await tx.registryCategory.findFirst({ where: { id, organizationId: viewer.organizationId } }) : null;
      if (id && !before) throw new Error("NOT_FOUND");
      const saved = before
        ? await tx.registryCategory.update({ where: { id: before.id }, data })
        : await tx.registryCategory.create({ data: { ...data, organizationId: viewer.organizationId } });
      await recordAuditEvent(tx, {
        ...(await getAuditRequestMetadata(formData)),
        userId: viewer.userId,
        organizationId: viewer.organizationId,
        moduleKey: MODULE_KEY,
        action: before ? "UPDATE" : "CREATE",
        entityType: "RegistryCategory",
        entityId: saved.id,
        description: `${before ? "Updated" : "Added"} category ${name}`,
      });
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) return { status: "error", message: `${name} already exists.` };
    if (error instanceof Error && error.message === "NOT_FOUND") return { status: "error", message: "Not found." };
    throw error;
  }
  revalidateRegistry();
  return { status: "success", message: `${name} saved.` };
}

/** Adds the suggested authorities or categories that are not there yet. */
export async function addSuggestedListsAction(_previous: ConfigState, formData: FormData): Promise<ConfigState> {
  const viewer = await manager();
  if (!viewer) return DENIED;
  const list = text(formData, "list");
  let added = 0;
  await prisma.$transaction(async (tx) => {
    if (list === "destinations") {
      const existing = new Set(
        (await tx.registryDestination.findMany({ where: { organizationId: viewer.organizationId }, select: { code: true } })).map((row) => row.code),
      );
      for (const [index, template] of DESTINATION_TEMPLATES.entries()) {
        if (existing.has(template.code)) continue;
        await tx.registryDestination.create({ data: { organizationId: viewer.organizationId, ...template, sortOrder: index } });
        added += 1;
      }
    } else {
      const existing = new Set(
        (await tx.registryCategory.findMany({ where: { organizationId: viewer.organizationId }, select: { name: true } })).map((row) => row.name),
      );
      for (const [index, name] of CATEGORY_TEMPLATES.entries()) {
        if (existing.has(name)) continue;
        await tx.registryCategory.create({ data: { organizationId: viewer.organizationId, name, sortOrder: index } });
        added += 1;
      }
    }
    await recordAuditEvent(tx, {
      ...(await getAuditRequestMetadata(formData)),
      userId: viewer.userId,
      organizationId: viewer.organizationId,
      moduleKey: MODULE_KEY,
      action: "CREATE",
      entityType: list === "destinations" ? "RegistryDestination" : "RegistryCategory",
      description: `Added ${added} suggested ${list === "destinations" ? "authorities" : "categories"}`,
    });
  });
  revalidateRegistry();
  return { status: "success", message: added === 0 ? "Everything suggested is already there." : `Added ${added}.` };
}

/**
 * Imports an earlier register. "check" validates only; "import" writes every
 * row or none. Imported references are stored as given (origin IMPORTED):
 * no counter moves and no new number is issued. Duplicates — within the
 * file or against the register — are refused.
 */
export async function importRegisterAction(_previous: ImportState, formData: FormData): Promise<ImportState> {
  const viewer = await manager();
  if (!viewer) return DENIED;
  const mode = text(formData, "mode") === "import" ? "import" : "check";
  const parsed = parseImport(typeof formData.get("csv") === "string" ? (formData.get("csv") as string) : "", parseMapping(text(formData, "mapping")));
  const fileName = text(formData, "fileName").slice(0, 200) || null;
  const problems = [...parsed.errors];

  const organizationId = viewer.organizationId;
  const [types, departments, destinations, categories, existing] = await Promise.all([
    prisma.registryReferenceType.findMany({ where: { organizationId }, select: { id: true, code: true, sequenceId: true } }),
    prisma.department.findMany({ where: { organizationId }, select: { id: true, code: true, name: true } }),
    prisma.registryDestination.findMany({ where: { organizationId }, select: { id: true, code: true, name: true } }),
    prisma.registryCategory.findMany({ where: { organizationId }, select: { id: true, name: true } }),
    parsed.rows.length > 0
      ? Promise.all([
          prisma.numberIssuance.findMany({
            where: { organizationId, reference: { in: parsed.rows.map((row) => row.reference) } },
            select: { reference: true },
          }),
          // Also the same reference written differently (spaces, dashes, case).
          prisma.registryRecord.findMany({
            where: { organizationId, namespaceKey: "INTERNAL", normalizedReference: { in: parsed.rows.map((row) => normalizeReference(row.reference)) } },
            select: { referenceNumber: true, normalizedReference: true },
          }),
        ])
      : [[], []],
  ]);
  const [issuedRows, normalisedRows] = existing as [{ reference: string }[], { referenceNumber: string | null; normalizedReference: string | null }[]];
  const takenNormalised = new Map(normalisedRows.map((row) => [row.normalizedReference!, row.referenceNumber]));
  const byCode = <T extends { code: string | null }>(rows: T[], value: string | null) =>
    value ? rows.find((row) => row.code?.toUpperCase() === value.toUpperCase()) : undefined;
  const byName = <T extends { name: string }>(rows: T[], value: string | null) =>
    value ? rows.find((row) => row.name.toLowerCase() === value.toLowerCase()) : undefined;
  const taken = new Set(issuedRows.map((row) => row.reference));

  const resolved = parsed.rows.map((row) => {
    const type = byCode(types, row.type);
    if (!type) problems.push({ line: row.line, message: `No reference type has the code ${row.type}.` });
    else if (!type.sequenceId) problems.push({ line: row.line, message: `Assign a numbering sequence to ${row.type} first.` });
    const sameAs = takenNormalised.get(normalizeReference(row.reference));
    if (taken.has(row.reference)) problems.push({ line: row.line, message: `${row.reference} is already in the register.` });
    else if (sameAs !== undefined) problems.push({ line: row.line, message: `${row.reference} is already in the register as ${sameAs ?? "a reference"}.` });
    const department = row.department ? byCode(departments, row.department) ?? byName(departments, row.department) : undefined;
    if (row.department && !department) problems.push({ line: row.line, message: `Department "${row.department}" was not found.` });
    const destination = row.destination ? byCode(destinations, row.destination) ?? byName(destinations, row.destination) : undefined;
    if (row.destination && !destination) problems.push({ line: row.line, message: `Destination "${row.destination}" was not found.` });
    const category = row.category ? byName(categories, row.category) : undefined;
    if (row.category && !category) problems.push({ line: row.line, message: `Category "${row.category}" was not found.` });
    return { row, type, department, destination, category };
  });
  problems.sort((a, b) => a.line - b.line);

  if (problems.length > 0) {
    return {
      status: "error",
      message: `${problems.length} problem${problems.length === 1 ? "" : "s"} to fix before importing.`,
      checked: true,
      rowCount: parsed.rows.length,
      problems: problems.slice(0, 200),
    };
  }
  if (mode === "check") {
    return {
      status: "success",
      message: `${parsed.rows.length} reference${parsed.rows.length === 1 ? "" : "s"} ready to import. Nothing has been saved yet.`,
      checked: true,
      rowCount: parsed.rows.length,
      problems: [],
    };
  }

  let batchId = "";
  try {
    await prisma.$transaction(
      async (tx) => {
        const batch = await tx.registryImportBatch.create({
          data: { organizationId, fileName, rowCount: resolved.length, createdByUserId: viewer.userId },
          select: { id: true },
        });
        batchId = batch.id;
        for (const { row, type, department, destination, category } of resolved) {
          const issuedAt = row.date ? new Date(`${row.date}T12:00:00Z`) : new Date();
          const record = await tx.registryRecord.create({
            data: {
              organizationId,
              referenceTypeId: type!.id,
              referenceNumber: row.reference,
              normalizedReference: normalizeReference(row.reference),
              importBatchId: batch.id,
              subject: row.subject,
              description: row.description,
              departmentId: department?.id ?? null,
              destinationId: destination?.id ?? null,
              categoryId: category?.id ?? null,
              responsibleOfficer: row.officer,
              recordDate: row.date ? new Date(`${row.date}T00:00:00Z`) : null,
              decisionReference: row.decision,
              notes: [row.status ? `Status in earlier register: ${row.status}` : null, row.notes].filter(Boolean).join("\n") || null,
              issuanceStatus: "IMPORTED",
              adminStatus: "ISSUED",
              createdByUserId: viewer.userId,
              createdAt: issuedAt,
            },
            select: { id: true },
          });
          await tx.numberIssuance.create({
            data: {
              organizationId,
              sequenceId: type!.sequenceId!,
              reference: row.reference,
              status: "IMPORTED",
              origin: "IMPORTED",
              registryRecordId: record.id,
              issuedByUserId: null,
              issuedAt,
            },
          });
          await tx.registryRecordActivity.create({
            data: {
              organizationId,
              recordId: record.id,
              kind: "IMPORTED",
              message: `Imported from an earlier register by an administrator.`,
              newValue: row.reference,
              userId: viewer.userId,
            },
          });
        }
        await recordAuditEvent(tx, {
          ...(await getAuditRequestMetadata(formData)),
          userId: viewer.userId,
          organizationId,
          moduleKey: MODULE_KEY,
          action: "IMPORT",
          entityType: "RegistryRecord",
          description: `Imported ${resolved.length} historical references${fileName ? ` from ${fileName}` : ""}`,
          entityId: batch.id,
          newValues: { references: resolved.slice(0, 50).map(({ row }) => row.reference), count: resolved.length, batchId: batch.id },
        });
      },
      { timeout: 120_000 },
    );
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return { status: "error", message: "A reference was added to the register while importing. Check again." };
    }
    throw error;
  }
  revalidateRegistry();
  return {
    status: "success",
    message: `Imported ${resolved.length} references. No new numbers were issued. You can undo this import from the list below while nothing has been added to them.`,
    checked: false,
    problems: [],
    batchId,
  };
}

export type TypeSetupState = ConfigState & {
  field?: string;
  needsConfirm?: boolean;
  typeId?: string;
  nextReference?: string | null;
};

function wholeNumber(value: string): bigint | null | "invalid" {
  if (!value) return null;
  if (!/^\d{1,15}$/.test(value)) return "invalid";
  return BigInt(value);
}

/**
 * Saves a reference type and its numbering in one step (Settings → Registry
 * → Add a reference type). See type-setup-service.ts.
 */
export async function setupReferenceTypeAction(_previous: TypeSetupState, formData: FormData): Promise<TypeSetupState> {
  const viewer = await manager();
  if (!viewer) return DENIED;
  const name = text(formData, "name");
  if (!name || name.length > 80) return { status: "error", message: "Enter what you number, e.g. Board Note.", field: "name" };
  const code = normaliseCode(text(formData, "code"));
  if (!code) return { status: "error", message: "Enter a short code of 1–20 capital letters or digits, e.g. BN.", field: "code" };
  // A new type takes the last number issued by hand; an existing one takes
  // the next number to issue (e.g. 1 to start again).
  let lastIssued = wholeNumber(text(formData, "lastIssued"));
  if (lastIssued === "invalid") {
    return { status: "error", message: "Enter the last number as a whole number, e.g. 48.", field: "lastIssued" };
  }
  const nextNumber = wholeNumber(text(formData, "nextNumber"));
  if (nextNumber === "invalid" || nextNumber === BigInt(0)) {
    return { status: "error", message: "Enter the next number as a whole number from 1, e.g. 1 to start again.", field: "lastIssued" };
  }
  if (nextNumber != null) lastIssued = nextNumber - BigInt(1);

  const mode = text(formData, "numberingMode");
  const year = text(formData, "year");
  const separator = text(formData, "separator");
  const numbering: TypeNumbering =
    mode === "shared"
      ? { mode: "shared", sequenceId: text(formData, "sharedSequenceId") }
      : mode === "keep"
        ? { mode: "keep", lastIssued }
        : {
            mode: "own",
            lastIssued,
            confirmChange: formData.get("confirmChange") === "on",
            format: {
              startsWith: text(formData, "startsWith") || code,
              year: (YEAR_STYLES as readonly string[]).includes(year) ? (year as YearStyle) : "CALENDAR",
              digits: Math.min(Math.max(Number.parseInt(text(formData, "digits") || "3", 10) || 3, 1), 8),
              separator: (SEPARATORS as readonly string[]).includes(separator) ? (separator as Separator) : "/",
              splitBy: coerceSplitBy(text(formData, "splitBy")),
              fyStartMonth: Math.min(Math.max(Number.parseInt(text(formData, "fyStartMonth") || "10", 10) || 10, 1), 12),
              fyFormat: coerceFyFormat(text(formData, "fyFormat")),
              custom: formData.get("useCustom") === "on" ? text(formData, "customPattern") || null : null,
            },
          };

  try {
    const result = await setupReferenceType(
      { userId: viewer.userId, organizationId: viewer.organizationId, timeZone: viewer.timeZone },
      {
        typeId: text(formData, "id") || null,
        name,
        code,
        description: text(formData, "description") || null,
        numbering,
        trackingMode: coerceTrackingMode(text(formData, "trackingMode")),
        recordKind: coerceRecordKind(text(formData, "recordKind")),
        issuerMode: coerceIssuerMode(text(formData, "issuerMode")),
        descriptionRequired: formData.get("descriptionRequired") === "on",
        defaultConfidentiality: coerceConfidentiality(text(formData, "defaultConfidentiality")),
        defaultDestinationId: text(formData, "defaultDestinationId") || null,
        defaultCategoryId: text(formData, "defaultCategoryId") || null,
        issuingDepartmentIds: formData
          .getAll("issuingDepartmentIds")
          .filter((value): value is string => typeof value === "string" && value.length > 0),
        issuingUserIds: formData
          .getAll("issuingUserIds")
          .filter((value): value is string => typeof value === "string" && value.length > 0),
        isActive: formData.get("isActive") === "on",
        sortOrder: Number.parseInt(text(formData, "sortOrder") || "0", 10) || 0,
      },
      await getAuditRequestMetadata(formData),
    );
    revalidateRegistry();
    return {
      status: "success",
      message: result.nextReference ? `${name} saved. The next reference will be ${result.nextReference}.` : `${name} saved.`,
      typeId: result.typeId,
      nextReference: result.nextReference,
    };
  } catch (error) {
    if (error instanceof TypeSetupError) {
      return { status: "error", message: error.message, field: error.field, needsConfirm: error.needsConfirm };
    }
    if (error instanceof NumberingError) return { status: "error", message: error.message, field: "format" };
    throw error;
  }
}

export type LibraryState = ConfigState & { added?: string[] };

/** Settings → Registry → Type library: add a profile's types, or the ones ticked. */
export async function installLibraryTypesAction(_previous: LibraryState, formData: FormData): Promise<LibraryState> {
  const viewer = await manager();
  if (!viewer) return DENIED;
  const profile = coerceProfile(text(formData, "profile"));
  const codes = profile ? STARTER_PROFILE_DETAILS[profile].codes : formData.getAll("code").map(String);
  if (codes.length === 0) {
    return { status: "error", message: profile ? "This profile adds nothing: pick types from the library below." : "Tick the types to add." };
  }
  const result = await installLibraryTypes(
    { userId: viewer.userId, organizationId: viewer.organizationId, timeZone: viewer.timeZone },
    codes,
    await getAuditRequestMetadata(formData),
  );
  revalidateRegistry();
  const count = (n: number) => `${n} type${n === 1 ? "" : "s"}`;
  if (result.added.length === 0) {
    return { status: "success", message: `Nothing new to add: ${count(result.skipped.length)} already set up.`, added: [] };
  }
  return {
    status: "success",
    message: `Added ${count(result.added.length)}, switched off for you to review${result.skipped.length ? ` (${result.skipped.length} already set up)` : ""}.`,
    added: result.added,
  };
}

export type SpreadsheetState = { status: "idle" | "success" | "error"; message: string; csv?: string; fileName?: string };

/** Reads an .xlsx file for the import screen; nothing is saved. */
export async function readSpreadsheetAction(_previous: SpreadsheetState, formData: FormData): Promise<SpreadsheetState> {
  const viewer = await manager();
  if (!viewer) return DENIED;
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { status: "error", message: "Choose an Excel file." };
  if (file.size > MAX_SPREADSHEET_BYTES) return { status: "error", message: "The file is larger than 5 MB. Split it into smaller files." };
  if (!/\.xlsx$/i.test(file.name)) return { status: "error", message: "Choose an .xlsx file, or save the sheet as CSV." };
  try {
    const { csv, sheet } = await spreadsheetToCsv(await file.arrayBuffer());
    if (!csv) return { status: "error", message: `The sheet "${sheet}" is empty.` };
    return { status: "success", message: `Read the sheet "${sheet}". Match the columns, then check the file.`, csv, fileName: file.name };
  } catch {
    return { status: "error", message: "This file could not be read as an Excel workbook." };
  }
}

/** Settings → Registry → Import: undo a whole import. */
export async function undoImportAction(_previous: ConfigState, formData: FormData): Promise<ConfigState> {
  const viewer = await manager();
  if (!viewer) return DENIED;
  try {
    const count = await undoImport(viewer, text(formData, "batchId"), text(formData, "reason"), await getAuditRequestMetadata(formData));
    revalidateRegistry();
    return { status: "success", message: `Import undone: ${count} reference${count === 1 ? "" : "s"} removed from the register.` };
  } catch (error) {
    if (error instanceof RegistryError) return { status: "error", message: error.message };
    throw error;
  }
}
