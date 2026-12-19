"use server";

import { revalidatePath } from "next/cache";

import type { Prisma } from "@/generated/prisma/client";
import { EmploymentContractType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { loadEmploymentConfiguration } from "@/src/modules/employment-config/data/load-employment-config";
import { buildCatalog } from "@/src/modules/employment-config/lib/catalog";
import { type EmploymentConfigDocument, parseConfigDocument } from "@/src/modules/employment-config/lib/config-document";
import {
  EMPLOYMENT_FIELD_TYPES,
  FIELD_KEY_PATTERN,
  isEmploymentFieldType,
  MODEL_CODE_PATTERN,
  parseFieldOptions,
  parseFieldValidation,
  type EmploymentFieldType,
} from "@/src/modules/employment-config/lib/field-types";
import { isSectionKey, isStandardFieldKey } from "@/src/modules/employment-config/lib/standard-fields";
import { builtInConfiguration } from "@/src/modules/employment-config/lib/templates";
import { classifyChanges, validateConfigDocument } from "@/src/modules/employment-config/lib/validate-document";

export type ConfigActionState = {
  status: "idle" | "error" | "success";
  message: string;
  issues?: Array<{ level: "error" | "warning"; message: string }>;
};

const WORKSPACE_PATH = "/settings/employment";

type Tx = Prisma.TransactionClient;
type Audit = Awaited<ReturnType<typeof getAuditRequestMetadata>>;

async function actorFor(permission: "employment_config.manage" | "employment_config.publish") {
  const actor = await requireActor(permission);
  if (!actor.ok) return { ok: false as const, message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { ok: false as const, message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  return { ok: true as const, userId: actor.actor.userId, organizationId };
}

async function audit(
  tx: Tx | typeof prisma,
  input: {
    userId: string;
    organizationId: string;
    action: string;
    entityType: string;
    entityId: string;
    description: string;
    oldValues?: Prisma.InputJsonValue;
    newValues?: Prisma.InputJsonValue;
    meta: Audit;
  },
) {
  await tx.auditEvent.create({
    data: {
      userId: input.userId,
      organizationId: input.organizationId,
      moduleKey: "employment_config",
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      description: input.description,
      oldValues: input.oldValues,
      newValues: input.newValues,
      ipAddress: input.meta.ipAddress,
      userAgent: input.meta.userAgent,
      clientHostName: input.meta.clientHostName,
    },
  });
}

function text(formData: FormData, key: string, max = 200): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** The published document (or the built-in configuration). */
async function publishedDocument(organizationId: string) {
  const configuration = await loadEmploymentConfiguration(organizationId);
  return configuration;
}

// ---------------------------------------------------------------------------
// Draft lifecycle
// ---------------------------------------------------------------------------

/**
 * Saves the configuration being edited as the organisation's single draft.
 * A draft changes nothing on records or forms until it is published.
 */
export async function saveConfigDraft(_previous: ConfigActionState, formData: FormData): Promise<ConfigActionState> {
  const actor = await actorFor("employment_config.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("document") ?? ""));
  } catch {
    return { status: "error", message: "The configuration could not be read. Reload the page and try again." };
  }
  const configuration = await publishedDocument(actor.organizationId);
  // Untrusted JSON: normalised against the published document.
  const document = parseConfigDocument(raw, configuration.document);
  const meta = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    const draft = await tx.employmentConfigVersion.findFirst({
      where: { organizationId: actor.organizationId, status: "DRAFT" },
      select: { id: true },
    });
    const json = document as unknown as Prisma.InputJsonValue;
    const row = draft
      ? await tx.employmentConfigVersion.update({ where: { id: draft.id }, data: { document: json }, select: { id: true } })
      : await tx.employmentConfigVersion.create({
          data: {
            organizationId: actor.organizationId,
            status: "DRAFT",
            document: json,
            basedOnVersionNumber: configuration.versionNumber,
            createdByUserId: actor.userId,
          },
          select: { id: true },
        });
    await audit(tx, {
      userId: actor.userId,
      organizationId: actor.organizationId,
      action: draft ? "EMPLOYMENT_CONFIG_DRAFT_SAVED" : "EMPLOYMENT_CONFIG_DRAFT_CREATED",
      entityType: "EmploymentConfigVersion",
      entityId: row.id,
      description: "Employment configuration draft saved.",
      meta,
    });
  });
  const issues = validateConfigDocument(document, configuration.models, buildCatalog(document, configuration.customFields));
  revalidatePath(WORKSPACE_PATH);
  return {
    status: "success",
    message: issues.some((issue) => issue.level === "error")
      ? "Draft saved. Fix the errors before publishing."
      : "Draft saved. Nothing changes until you publish.",
    issues: issues.length ? issues : undefined,
  };
}

/** Publishes the draft: validated, classified, versioned and audited. */
export async function publishConfigDraft(_previous: ConfigActionState, formData: FormData): Promise<ConfigActionState> {
  const actor = await actorFor("employment_config.publish");
  if (!actor.ok) return { status: "error", message: actor.message };
  const note = text(formData, "note", 500) || null;
  const configuration = await publishedDocument(actor.organizationId);
  const draft = await prisma.employmentConfigVersion.findFirst({
    where: { organizationId: actor.organizationId, status: "DRAFT" },
  });
  if (!draft) return { status: "error", message: "There is no draft to publish." };
  const document = parseConfigDocument(draft.document, configuration.document);
  const issues = validateConfigDocument(document, configuration.models, buildCatalog(document, configuration.customFields));
  if (issues.some((issue) => issue.level === "error")) {
    return { status: "error", message: "The draft has errors and was not published.", issues };
  }
  const previous = configuration.versionNumber === null ? builtInConfiguration() : configuration.document;
  const { changeClass, changes } = classifyChanges(previous, document, (key) => configuration.catalog.get(key)?.label ?? key);
  const snapshot = configuration.customFields
    .filter((field) => field.isActive)
    .map((field) => ({ key: field.key, label: field.label, fieldType: field.fieldType, options: field.options }));
  const published: EmploymentConfigDocument = { ...document, fieldSnapshot: snapshot };
  const meta = await getAuditRequestMetadata(formData);

  const versionNumber = await prisma.$transaction(async (tx) => {
    const max = await tx.employmentConfigVersion.aggregate({
      where: { organizationId: actor.organizationId },
      _max: { versionNumber: true },
    });
    const next = (max._max.versionNumber ?? 0) + 1;
    await tx.employmentConfigVersion.updateMany({
      where: { organizationId: actor.organizationId, status: "PUBLISHED" },
      data: { status: "SUPERSEDED" },
    });
    await tx.employmentConfigVersion.update({
      where: { id: draft.id },
      data: {
        status: "PUBLISHED",
        versionNumber: next,
        document: published as unknown as Prisma.InputJsonValue,
        changeClass: configuration.versionNumber === null ? "INITIAL" : changeClass === "NONE" ? "PRESENTATION" : changeClass,
        changeSummary: changes as unknown as Prisma.InputJsonValue,
        note,
        publishedByUserId: actor.userId,
        publishedAt: new Date(),
      },
    });
    await audit(tx, {
      userId: actor.userId,
      organizationId: actor.organizationId,
      action: "EMPLOYMENT_CONFIG_PUBLISHED",
      entityType: "EmploymentConfigVersion",
      entityId: draft.id,
      description: `Employment configuration version ${next} published (${changeClass.toLowerCase()} changes).`,
      oldValues: { versionNumber: configuration.versionNumber },
      newValues: { versionNumber: next, changeClass, changes: changes as unknown as Prisma.InputJsonValue, note },
      meta,
    });
    return next;
  });
  revalidatePath(WORKSPACE_PATH);
  revalidatePath("/contracts");
  return {
    status: "success",
    message: `Version ${versionNumber} published. Existing records keep their employment model and data.`,
    issues: issues.length ? issues : undefined,
  };
}

/** Discards the open draft (kept in history as DISCARDED). */
export async function discardConfigDraft(_previous: ConfigActionState, formData: FormData): Promise<ConfigActionState> {
  const actor = await actorFor("employment_config.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const meta = await getAuditRequestMetadata(formData);
  const draft = await prisma.employmentConfigVersion.findFirst({
    where: { organizationId: actor.organizationId, status: "DRAFT" },
    select: { id: true },
  });
  if (!draft) return { status: "error", message: "There is no draft." };
  await prisma.$transaction(async (tx) => {
    await tx.employmentConfigVersion.update({ where: { id: draft.id }, data: { status: "DISCARDED" } });
    await audit(tx, {
      userId: actor.userId,
      organizationId: actor.organizationId,
      action: "EMPLOYMENT_CONFIG_DRAFT_DISCARDED",
      entityType: "EmploymentConfigVersion",
      entityId: draft.id,
      description: "Employment configuration draft discarded.",
      meta,
    });
  });
  revalidatePath(WORKSPACE_PATH);
  return { status: "success", message: "Draft discarded." };
}

/** Starts a draft from an earlier version. Publishing it restores that version. */
export async function restoreConfigVersion(_previous: ConfigActionState, formData: FormData): Promise<ConfigActionState> {
  const actor = await actorFor("employment_config.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const versionNumber = Number(formData.get("versionNumber"));
  const source = Number.isInteger(versionNumber)
    ? await prisma.employmentConfigVersion.findFirst({
        where: { organizationId: actor.organizationId, versionNumber },
        select: { id: true, document: true },
      })
    : null;
  if (!source) return { status: "error", message: "We couldn't find this version. It may have been deleted — refresh the page." };
  const configuration = await publishedDocument(actor.organizationId);
  const document = parseConfigDocument(source.document, configuration.document);
  delete document.fieldSnapshot;
  const meta = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    const draft = await tx.employmentConfigVersion.findFirst({
      where: { organizationId: actor.organizationId, status: "DRAFT" },
      select: { id: true },
    });
    const json = document as unknown as Prisma.InputJsonValue;
    const row = draft
      ? await tx.employmentConfigVersion.update({
          where: { id: draft.id },
          data: { document: json, note: `Restored from version ${versionNumber}` },
          select: { id: true },
        })
      : await tx.employmentConfigVersion.create({
          data: {
            organizationId: actor.organizationId,
            status: "DRAFT",
            document: json,
            basedOnVersionNumber: configuration.versionNumber,
            note: `Restored from version ${versionNumber}`,
            createdByUserId: actor.userId,
          },
          select: { id: true },
        });
    await audit(tx, {
      userId: actor.userId,
      organizationId: actor.organizationId,
      action: "EMPLOYMENT_CONFIG_RESTORE_DRAFTED",
      entityType: "EmploymentConfigVersion",
      entityId: row.id,
      description: `Draft created from version ${versionNumber}.`,
      meta,
    });
  });
  revalidatePath(WORKSPACE_PATH);
  return { status: "success", message: `Version ${versionNumber} loaded into the draft. Review and publish to restore it.` };
}

// ---------------------------------------------------------------------------
// Employment models (relational; a new model is used only once a published
// layout enables it)
// ---------------------------------------------------------------------------

export async function createEmploymentModel(_previous: ConfigActionState, formData: FormData): Promise<ConfigActionState> {
  const actor = await actorFor("employment_config.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const code = text(formData, "code", 40).toUpperCase();
  const name = text(formData, "name", 80);
  const description = text(formData, "description", 300) || null;
  const recordKind = text(formData, "recordKind") === "CONCURRENT" ? "CONCURRENT" : "CONTRACT";
  const hasEndDate = formData.get("hasEndDate") === "on" || recordKind === "CONCURRENT";
  const legacyRaw = text(formData, "legacyContractType");
  const legacyContractType =
    recordKind === "CONTRACT" && Object.values(EmploymentContractType).includes(legacyRaw as EmploymentContractType)
      ? (legacyRaw as EmploymentContractType)
      : recordKind === "CONTRACT"
        ? EmploymentContractType.OTHER
        : null;
  if (!MODEL_CODE_PATTERN.test(code)) {
    return { status: "error", message: "Code: capital letters, digits and underscores, starting with a letter (2–40)." };
  }
  if (!name) return { status: "error", message: "Enter a name." };
  const exists = await prisma.employmentModel.findFirst({
    where: { organizationId: actor.organizationId, code },
    select: { id: true },
  });
  if (exists) return { status: "error", message: `A model with code ${code} already exists.` };
  const meta = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    const max = await tx.employmentModel.aggregate({ where: { organizationId: actor.organizationId }, _max: { sortOrder: true } });
    const created = await tx.employmentModel.create({
      data: {
        organizationId: actor.organizationId,
        code,
        name,
        description,
        recordKind,
        hasEndDate,
        legacyContractType,
        isSystem: false,
        isActive: true,
        sortOrder: (max._max.sortOrder ?? 0) + 10,
      },
      select: { id: true },
    });
    await audit(tx, {
      userId: actor.userId,
      organizationId: actor.organizationId,
      action: "EMPLOYMENT_MODEL_CREATED",
      entityType: "EmploymentModel",
      entityId: created.id,
      description: `Employment model ${name} (${code}) created. It is offered once a published configuration enables it.`,
      newValues: { code, name, recordKind, hasEndDate, legacyContractType },
      meta,
    });
  });
  revalidatePath(WORKSPACE_PATH);
  return { status: "success", message: `${name} created. Lay it out and enable it in the draft, then publish.` };
}

export async function updateEmploymentModel(_previous: ConfigActionState, formData: FormData): Promise<ConfigActionState> {
  const actor = await actorFor("employment_config.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const id = text(formData, "modelId");
  const model = await prisma.employmentModel.findFirst({ where: { id, organizationId: actor.organizationId } });
  if (!model) return { status: "error", message: "We couldn't find this model. It may have been deleted — refresh the page." };
  const name = text(formData, "name", 80);
  const description = text(formData, "description", 300) || null;
  const isActive = formData.has("isActive") ? formData.get("isActive") === "on" : model.isActive;
  if (!name) return { status: "error", message: "Enter a name." };
  if (!isActive && model.isActive) {
    const configuration = await publishedDocument(actor.organizationId);
    if (configuration.document.defaultModelCode === model.code) {
      return { status: "error", message: "This is the default model for new records. Choose another default and publish first." };
    }
  }
  const meta = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    // The code, record kind and legacy type never change: existing records depend on them.
    await tx.employmentModel.update({ where: { id }, data: { name, description, isActive } });
    await audit(tx, {
      userId: actor.userId,
      organizationId: actor.organizationId,
      action: "EMPLOYMENT_MODEL_UPDATED",
      entityType: "EmploymentModel",
      entityId: id,
      description: `Employment model ${model.code} updated.`,
      oldValues: { name: model.name, description: model.description, isActive: model.isActive },
      newValues: { name, description, isActive },
      meta,
    });
  });
  revalidatePath(WORKSPACE_PATH);
  return {
    status: "success",
    message: isActive ? `${name} saved.` : `${name} saved and retired for new records. Existing records keep it.`,
  };
}

// ---------------------------------------------------------------------------
// Custom fields (definitions; values are never deleted)
// ---------------------------------------------------------------------------

function readDefinition(formData: FormData) {
  const label = text(formData, "label", 80);
  const fieldType = text(formData, "fieldType");
  const optionsRaw = text(formData, "options", 4000);
  const options = parseFieldOptions(
    optionsRaw
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [value, ...rest] = line.split("|");
        const optionLabel = rest.join("|").trim() || value.trim();
        return { value: value.trim().replace(/\s+/g, "_").toUpperCase().slice(0, 60), label: optionLabel.slice(0, 120) };
      }),
  );
  const number = (key: string) => {
    const value = text(formData, key);
    return value === "" ? undefined : Number(value);
  };
  const validation = parseFieldValidation({
    minValue: number("minValue"),
    maxValue: number("maxValue"),
    minLength: number("minLength"),
    maxLength: number("maxLength"),
    format: text(formData, "format") || undefined,
    minDate: text(formData, "minDate") || undefined,
    maxDate: text(formData, "maxDate") || undefined,
    dateWindow: text(formData, "dateWindow") || undefined,
    unique: formData.get("unique") === "on",
  });
  const accessRaw = text(formData, "accessLevel");
  return {
    label,
    fieldType,
    description: text(formData, "description", 300) || null,
    helpText: text(formData, "helpText", 300) || null,
    options,
    validation,
    defaultValue: text(formData, "defaultValue", 200) || null,
    defaultSection: isSectionKey(text(formData, "defaultSection")) ? text(formData, "defaultSection") : "additional",
    accessLevel: accessRaw === "REMUNERATION" || accessRaw === "HR_ONLY" ? accessRaw : "ALL",
    reportable: formData.get("reportable") === "on",
    filterable: formData.get("filterable") === "on",
  };
}

export async function createCustomField(_previous: ConfigActionState, formData: FormData): Promise<ConfigActionState> {
  const actor = await actorFor("employment_config.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const key = text(formData, "key", 48);
  const definition = readDefinition(formData);
  if (!FIELD_KEY_PATTERN.test(key)) {
    return { status: "error", message: "Key: lower-case letters, digits and underscores, starting with a letter (2–48)." };
  }
  if (isStandardFieldKey(key)) return { status: "error", message: `“${key}” is a standard field key.` };
  if (!definition.label) return { status: "error", message: "Enter a label." };
  if (!isEmploymentFieldType(definition.fieldType)) {
    return { status: "error", message: `Choose a field type (${EMPLOYMENT_FIELD_TYPES.length} available).` };
  }
  if ((definition.fieldType === "SELECT" || definition.fieldType === "MULTI_SELECT") && definition.options.length === 0) {
    return { status: "error", message: "A choice field needs at least one option." };
  }
  const exists = await prisma.employmentFieldDefinition.findFirst({
    where: { organizationId: actor.organizationId, key },
    select: { id: true },
  });
  if (exists) return { status: "error", message: `The key ${key} is already used (keys are never reused).` };
  const meta = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    const created = await tx.employmentFieldDefinition.create({
      data: {
        organizationId: actor.organizationId,
        key,
        label: definition.label,
        description: definition.description,
        helpText: definition.helpText,
        fieldType: definition.fieldType,
        options: definition.options as unknown as Prisma.InputJsonValue,
        validation: definition.validation as unknown as Prisma.InputJsonValue,
        defaultValue: definition.defaultValue,
        defaultSection: definition.defaultSection,
        accessLevel: definition.accessLevel,
        reportable: definition.reportable,
        filterable: definition.filterable,
        createdByUserId: actor.userId,
      },
      select: { id: true },
    });
    await audit(tx, {
      userId: actor.userId,
      organizationId: actor.organizationId,
      action: "EMPLOYMENT_FIELD_CREATED",
      entityType: "EmploymentFieldDefinition",
      entityId: created.id,
      description: `Custom field ${definition.label} (${key}) created.`,
      newValues: { key, ...definition } as unknown as Prisma.InputJsonValue,
      meta,
    });
  });
  revalidatePath(WORKSPACE_PATH);
  return { status: "success", message: `${definition.label} created. Place it on a model in the draft to capture it.` };
}

export async function updateCustomField(_previous: ConfigActionState, formData: FormData): Promise<ConfigActionState> {
  const actor = await actorFor("employment_config.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const id = text(formData, "fieldId");
  const existing = await prisma.employmentFieldDefinition.findFirst({ where: { id, organizationId: actor.organizationId } });
  if (!existing) return { status: "error", message: "We couldn't find this field. It may have been deleted — refresh the page." };
  const definition = readDefinition(formData);
  if (!definition.label) return { status: "error", message: "Enter a label." };
  const hasValues = (await prisma.employmentFieldValue.count({ where: { fieldDefinitionId: id } })) > 0;
  // The key and (once values exist) the type never change: values are typed.
  const fieldType: EmploymentFieldType =
    hasValues || !isEmploymentFieldType(definition.fieldType)
      ? (existing.fieldType as EmploymentFieldType)
      : definition.fieldType;
  if (hasValues && definition.fieldType !== existing.fieldType) {
    return { status: "error", message: "The type cannot change once values are recorded. Create a new field instead." };
  }
  if (fieldType === "SELECT" || fieldType === "MULTI_SELECT") {
    // Options in use are kept so stored values keep their label.
    const previous = parseFieldOptions(existing.options);
    const inUse = await prisma.employmentFieldValue.findMany({
      where: { fieldDefinitionId: id },
      select: { valueText: true, valueList: true },
    });
    const used = new Set(inUse.flatMap((row) => [row.valueText, ...row.valueList]).filter(Boolean) as string[]);
    for (const option of previous) {
      if (used.has(option.value) && !definition.options.some((entry) => entry.value === option.value)) {
        definition.options.push(option);
      }
    }
  }
  const isActive = formData.has("isActive") ? formData.get("isActive") === "on" : existing.isActive;
  const meta = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.employmentFieldDefinition.update({
      where: { id },
      data: {
        label: definition.label,
        description: definition.description,
        helpText: definition.helpText,
        fieldType,
        options: definition.options as unknown as Prisma.InputJsonValue,
        validation: definition.validation as unknown as Prisma.InputJsonValue,
        defaultValue: definition.defaultValue,
        defaultSection: definition.defaultSection,
        accessLevel: definition.accessLevel,
        reportable: definition.reportable,
        filterable: definition.filterable,
        isActive,
      },
    });
    await audit(tx, {
      userId: actor.userId,
      organizationId: actor.organizationId,
      action: isActive === existing.isActive ? "EMPLOYMENT_FIELD_UPDATED" : isActive ? "EMPLOYMENT_FIELD_REACTIVATED" : "EMPLOYMENT_FIELD_RETIRED",
      entityType: "EmploymentFieldDefinition",
      entityId: id,
      description: `Custom field ${existing.key} updated.`,
      oldValues: {
        label: existing.label,
        accessLevel: existing.accessLevel,
        isActive: existing.isActive,
        options: existing.options as Prisma.InputJsonValue,
        validation: existing.validation as Prisma.InputJsonValue,
      },
      newValues: { ...definition, fieldType, isActive } as unknown as Prisma.InputJsonValue,
      meta,
    });
  });
  revalidatePath(WORKSPACE_PATH);
  return {
    status: "success",
    message: isActive ? `${definition.label} saved.` : `${definition.label} retired. Stored values are kept and stay readable in history.`,
  };
}

/** Catalogue for the client editor's validation of a draft without saving. */
export async function validateConfigDraft(_previous: ConfigActionState, formData: FormData): Promise<ConfigActionState> {
  const actor = await actorFor("employment_config.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("document") ?? ""));
  } catch {
    return { status: "error", message: "The configuration could not be read." };
  }
  const configuration = await publishedDocument(actor.organizationId);
  const document = parseConfigDocument(raw, configuration.document);
  const catalog = buildCatalog(document, configuration.customFields);
  const issues = validateConfigDocument(document, configuration.models, catalog);
  return {
    status: issues.some((issue) => issue.level === "error") ? "error" : "success",
    message: issues.length === 0 ? "No problems found." : `${issues.length} item(s) to review.`,
    issues,
  };
}
