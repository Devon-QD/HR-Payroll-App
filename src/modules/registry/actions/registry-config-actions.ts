"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { isUniqueConstraintError } from "@/src/lib/db-concurrency";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { getRegistryViewer, type RegistryViewer } from "@/src/modules/registry/data/registry-access";
import { parseImport } from "@/src/modules/registry/lib/import-register";
import {
  CATEGORY_TEMPLATES,
  DESTINATION_TEMPLATES,
  REFERENCE_TYPE_TEMPLATES,
  REGISTRY_SETTING_CODE,
  coerceConfidentiality,
  coerceTrackingMode,
  normaliseCode,
  parseRegistrySettings,
} from "@/src/modules/registry/lib/registry-rules";

export type ConfigState = { status: "idle" | "success" | "error"; message: string };
export type ImportState = ConfigState & {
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

const DENIED: ConfigState = { status: "error", message: "You are not authorised to change Registry settings." };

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
      description: `Registry ${value.enabled ? "on" : "off"}, named "${value.displayName}"`,
      oldValues: before ? (before.value as object) : null,
      newValues: value,
    });
  });
  revalidatePath("/", "layout");
  return { status: "success", message: value.enabled ? `${value.displayName} is on.` : `${value.displayName} is off.` };
}

/** Create or edit a reference type. */
export async function saveReferenceTypeAction(_previous: ConfigState, formData: FormData): Promise<ConfigState> {
  const viewer = await manager();
  if (!viewer) return DENIED;
  const id = text(formData, "id");
  const name = text(formData, "name");
  const code = normaliseCode(text(formData, "code"));
  if (!name || name.length > 80) return { status: "error", message: "Enter a name (up to 80 characters)." };
  if (!code) return { status: "error", message: "The short code must be 1–20 capital letters, digits, _ or -." };
  const sequenceId = text(formData, "sequenceId") || null;
  const defaultDestinationId = text(formData, "defaultDestinationId") || null;
  const defaultCategoryId = text(formData, "defaultCategoryId") || null;
  const issuingDepartmentIds = formData
    .getAll("issuingDepartmentIds")
    .filter((value): value is string => typeof value === "string" && value.length > 0);

  // Every linked row must belong to this organisation.
  const [sequence, destination, category, departments] = await Promise.all([
    sequenceId
      ? prisma.numberingSequence.findFirst({
          where: { id: sequenceId, organizationId: viewer.organizationId, kind: "OFFICIAL" },
          select: { id: true },
        })
      : null,
    defaultDestinationId
      ? prisma.registryDestination.findFirst({ where: { id: defaultDestinationId, organizationId: viewer.organizationId }, select: { id: true } })
      : null,
    defaultCategoryId
      ? prisma.registryCategory.findFirst({ where: { id: defaultCategoryId, organizationId: viewer.organizationId }, select: { id: true } })
      : null,
    issuingDepartmentIds.length > 0
      ? prisma.department.count({ where: { id: { in: issuingDepartmentIds }, organizationId: viewer.organizationId } })
      : 0,
  ]);
  if (sequenceId && !sequence) return { status: "error", message: "The numbering sequence was not found." };
  if (defaultDestinationId && !destination) return { status: "error", message: "The destination was not found." };
  if (defaultCategoryId && !category) return { status: "error", message: "The category was not found." };
  if (departments !== issuingDepartmentIds.length) return { status: "error", message: "A department was not found." };
  if (formData.get("isActive") === "on" && !sequenceId) {
    return { status: "error", message: "Assign a numbering sequence before switching the type on." };
  }

  const data = {
    name,
    code,
    description: text(formData, "description") || null,
    sequenceId,
    defaultDestinationId,
    defaultCategoryId,
    trackingMode: coerceTrackingMode(text(formData, "trackingMode")),
    descriptionRequired: formData.get("descriptionRequired") === "on",
    defaultConfidentiality: coerceConfidentiality(text(formData, "defaultConfidentiality")),
    issuingDepartmentIds,
    isActive: formData.get("isActive") === "on",
    sortOrder: Number.parseInt(text(formData, "sortOrder") || "0", 10) || 0,
  };
  try {
    await prisma.$transaction(async (tx) => {
      const before = id
        ? await tx.registryReferenceType.findFirst({ where: { id, organizationId: viewer.organizationId } })
        : null;
      if (id && !before) throw new Error("NOT_FOUND");
      const saved = before
        ? await tx.registryReferenceType.update({ where: { id: before.id }, data })
        : await tx.registryReferenceType.create({ data: { ...data, organizationId: viewer.organizationId } });
      await recordAuditEvent(tx, {
        ...(await getAuditRequestMetadata(formData)),
        userId: viewer.userId,
        organizationId: viewer.organizationId,
        moduleKey: MODULE_KEY,
        action: before ? "UPDATE" : "CREATE",
        entityType: "RegistryReferenceType",
        entityId: saved.id,
        description: `${before ? "Updated" : "Created"} reference type ${name} (${code})`,
        oldValues: before ? JSON.parse(JSON.stringify(before)) : null,
        newValues: JSON.parse(JSON.stringify(data)),
      });
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) return { status: "error", message: `Another reference type already uses the code ${code}.` };
    if (error instanceof Error && error.message === "NOT_FOUND") return { status: "error", message: "The reference type was not found." };
    throw error;
  }
  revalidateRegistry();
  return { status: "success", message: `${name} saved.` };
}

/** Adds chosen starting templates (skips codes already present). */
export async function addTypeTemplatesAction(_previous: ConfigState, formData: FormData): Promise<ConfigState> {
  const viewer = await manager();
  if (!viewer) return DENIED;
  const codes = new Set(formData.getAll("template").filter((value): value is string => typeof value === "string"));
  const chosen = REFERENCE_TYPE_TEMPLATES.filter((template) => codes.has(template.code));
  if (chosen.length === 0) return { status: "error", message: "Choose at least one template." };
  const existing = await prisma.registryReferenceType.findMany({
    where: { organizationId: viewer.organizationId, code: { in: chosen.map((template) => template.code) } },
    select: { code: true },
  });
  const taken = new Set(existing.map((row) => row.code));
  const toCreate = chosen.filter((template) => !taken.has(template.code));
  await prisma.$transaction(async (tx) => {
    for (const [index, template] of toCreate.entries()) {
      await tx.registryReferenceType.create({
        data: {
          organizationId: viewer.organizationId,
          code: template.code,
          name: template.name,
          description: template.description,
          trackingMode: template.trackingMode,
          sortOrder: index,
          // Inactive until a numbering sequence is assigned.
          isActive: false,
        },
      });
    }
    await recordAuditEvent(tx, {
      ...(await getAuditRequestMetadata(formData)),
      userId: viewer.userId,
      organizationId: viewer.organizationId,
      moduleKey: MODULE_KEY,
      action: "CREATE",
      entityType: "RegistryReferenceType",
      description: `Added reference types from templates: ${toCreate.map((template) => template.name).join(", ") || "none"}`,
    });
  });
  revalidateRegistry();
  return {
    status: "success",
    message:
      toCreate.length === 0
        ? "Those types already exist."
        : `Added ${toCreate.length} type${toCreate.length === 1 ? "" : "s"}. Assign each a numbering sequence and switch it on.`,
  };
}

export async function saveDestinationAction(_previous: ConfigState, formData: FormData): Promise<ConfigState> {
  const viewer = await manager();
  if (!viewer) return DENIED;
  const id = text(formData, "id");
  const name = text(formData, "name");
  const code = normaliseCode(text(formData, "code"));
  if (!name || name.length > 80) return { status: "error", message: "Enter a name (up to 80 characters)." };
  if (!code) return { status: "error", message: "The code must be 1–20 capital letters, digits, _ or -." };
  const data = { name, code, description: text(formData, "description") || null, isActive: formData.get("isActive") === "on" };
  try {
    await prisma.$transaction(async (tx) => {
      const before = id ? await tx.registryDestination.findFirst({ where: { id, organizationId: viewer.organizationId } }) : null;
      if (id && !before) throw new Error("NOT_FOUND");
      const saved = before
        ? await tx.registryDestination.update({ where: { id: before.id }, data })
        : await tx.registryDestination.create({ data: { ...data, organizationId: viewer.organizationId } });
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
    if (isUniqueConstraintError(error)) return { status: "error", message: `The code ${code} is already used.` };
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
  const parsed = parseImport(typeof formData.get("csv") === "string" ? (formData.get("csv") as string) : "");
  const problems = [...parsed.errors];

  const organizationId = viewer.organizationId;
  const [types, departments, destinations, categories, existing] = await Promise.all([
    prisma.registryReferenceType.findMany({ where: { organizationId }, select: { id: true, code: true, sequenceId: true } }),
    prisma.department.findMany({ where: { organizationId }, select: { id: true, code: true, name: true } }),
    prisma.registryDestination.findMany({ where: { organizationId }, select: { id: true, code: true, name: true } }),
    prisma.registryCategory.findMany({ where: { organizationId }, select: { id: true, name: true } }),
    parsed.rows.length > 0
      ? prisma.numberIssuance.findMany({
          where: { organizationId, reference: { in: parsed.rows.map((row) => row.reference) } },
          select: { reference: true },
        })
      : [],
  ]);
  const byCode = <T extends { code: string | null }>(rows: T[], value: string | null) =>
    value ? rows.find((row) => row.code?.toUpperCase() === value.toUpperCase()) : undefined;
  const byName = <T extends { name: string }>(rows: T[], value: string | null) =>
    value ? rows.find((row) => row.name.toLowerCase() === value.toLowerCase()) : undefined;
  const taken = new Set(existing.map((row) => row.reference));

  const resolved = parsed.rows.map((row) => {
    const type = byCode(types, row.type);
    if (!type) problems.push({ line: row.line, message: `No reference type has the code ${row.type}.` });
    else if (!type.sequenceId) problems.push({ line: row.line, message: `Assign a numbering sequence to ${row.type} first.` });
    if (taken.has(row.reference)) problems.push({ line: row.line, message: `${row.reference} is already in the register.` });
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

  try {
    await prisma.$transaction(
      async (tx) => {
        for (const { row, type, department, destination, category } of resolved) {
          const issuedAt = row.date ? new Date(`${row.date}T12:00:00Z`) : new Date();
          const record = await tx.registryRecord.create({
            data: {
              organizationId,
              referenceTypeId: type!.id,
              referenceNumber: row.reference,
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
          description: `Imported ${resolved.length} historical references`,
          newValues: { references: resolved.slice(0, 50).map(({ row }) => row.reference), count: resolved.length },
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
  return { status: "success", message: `Imported ${resolved.length} references. No new numbers were issued.`, checked: false, problems: [] };
}
