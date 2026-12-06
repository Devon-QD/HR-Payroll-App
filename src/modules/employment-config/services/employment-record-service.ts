import "server-only";

import { randomUUID } from "node:crypto";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { formatSequenceReference } from "@/src/modules/admin/lib/numbering-sequence";
import { createStoredFileRecord } from "@/src/modules/hr/lib/create-stored-file-record";
import { resolveStoredFileAbsolutePath, storeUploadedFile } from "@/src/lib/stored-file";
import { resolveCapture } from "@/src/modules/employment-config/lib/capture";
import type { CustomFieldDefinition, ViewerAccess } from "@/src/modules/employment-config/lib/catalog";
import type { ConditionValues } from "@/src/modules/employment-config/lib/conditions";
import {
  conditionValueOf,
  customFieldInputName,
  isStoredValueEmpty,
  parseFieldInput,
  sameStoredValue,
  type StoredValue,
  storedValueFromRow,
} from "@/src/modules/employment-config/lib/field-values";
import type { RecordKind } from "@/src/modules/employment-config/lib/standard-fields";
import {
  type EmploymentConfiguration,
  type EmploymentModelRecord,
  layoutFor,
} from "@/src/modules/employment-config/data/load-employment-config";

type Tx = Prisma.TransactionClient;

export const EMPLOYMENT_RECORD_SEQUENCE = "EMPLOYMENT_RECORD";
export const EMPLOYMENT_FILE_PREFIX = "employment-record";

/** Next immutable ER- reference for the organisation. */
export async function allocateInternalReference(tx: Tx, organizationId: string): Promise<string> {
  let sequence = await tx.numberingSequence.findFirst({
    where: { organizationId, sequenceCode: EMPLOYMENT_RECORD_SEQUENCE },
  });
  if (!sequence) {
    // Created on first use (e.g. an organisation added after the migration).
    const existing = await tx.employmentRecord.count({ where: { organizationId } });
    sequence = await tx.numberingSequence.create({
      data: {
        organizationId,
        sequenceCode: EMPLOYMENT_RECORD_SEQUENCE,
        prefix: "ER-",
        currentNumber: existing,
        minimumLength: 6,
      },
    });
  }
  const updated = await tx.numberingSequence.update({
    where: { id: sequence.id },
    data: { currentNumber: { increment: 1 }, version: { increment: 1 } },
  });
  return formatSequenceReference({
    value: updated.currentNumber,
    minimumLength: updated.minimumLength,
    prefix: updated.prefix,
    suffix: updated.suffix,
  });
}

export function readModelCode(formData: FormData): string {
  const value = formData.get("employmentModelCode");
  return typeof value === "string" ? value.trim() : "";
}

/** Stored custom values for a record, by field key. */
export async function loadRecordValues(
  recordId: string,
  customFields: readonly CustomFieldDefinition[],
  client: Tx | typeof prisma = prisma,
): Promise<Map<string, StoredValue>> {
  const rows = await client.employmentFieldValue.findMany({ where: { recordId } });
  const keyById = new Map(customFields.map((field) => [field.id, field.key]));
  const out = new Map<string, StoredValue>();
  for (const row of rows) {
    const key = keyById.get(row.fieldDefinitionId);
    if (key) out.set(key, storedValueFromRow(row));
  }
  return out;
}

export type ValueWrite = { definition: CustomFieldDefinition; value: StoredValue | null; upload?: File };

export type EmploymentValidation = {
  fieldErrors: Record<string, string>;
  writes: ValueWrite[];
  /** Resolved capture for standard fields (form input → required/visible). */
  standardRequired: Map<string, { label: string; required: boolean; visible: boolean }>;
};

/**
 * Validates the configured fields of one submission against the model's
 * published rules. Only visible, editable fields are written: a hidden or
 * read-only field keeps whatever is stored (hiding never deletes data).
 */
export async function validateEmploymentSubmission(input: {
  formData: FormData;
  configuration: EmploymentConfiguration;
  model: EmploymentModelRecord;
  recordKind: RecordKind;
  /** Canonical values the conditions can see (end_date, gratuity_eligible, ...). */
  standardValues: ConditionValues;
  access: ViewerAccess;
  existingValues: Map<string, StoredValue>;
  /** Current record (excluded from unique checks). */
  recordId: string | null;
  today: string;
}): Promise<EmploymentValidation> {
  const { formData, configuration, model, access, existingValues } = input;
  const layout = layoutFor(configuration.document, model);
  const active = configuration.customFields.filter((field) => field.isActive);

  // Values as submitted (for conditions), falling back to stored values for
  // fields the form did not send.
  const submitted = new Map<string, readonly string[]>();
  for (const field of active) {
    const name = customFieldInputName(field.key);
    if (field.fieldType === "FILE") continue;
    if (formData.has(name) || formData.has(`${name}.present`)) {
      submitted.set(
        field.key,
        formData.getAll(name).filter((entry): entry is string => typeof entry === "string"),
      );
    }
  }

  const fieldErrors: Record<string, string> = {};
  const parsed = new Map<string, StoredValue | null>();
  for (const field of active) {
    const raw = submitted.get(field.key);
    if (raw === undefined) continue;
    const result = parseFieldInput(field, raw, input.today);
    if (!result.ok) {
      fieldErrors[customFieldInputName(field.key)] = result.error;
      continue;
    }
    parsed.set(field.key, result.value);
  }

  const conditionValues: Record<string, ConditionValues[string]> = { ...input.standardValues };
  for (const field of active) {
    const value = parsed.has(field.key) ? parsed.get(field.key) : existingValues.get(field.key);
    conditionValues[field.key] = conditionValueOf(field, value ?? null);
  }

  const capture = resolveCapture({
    layout,
    catalog: configuration.catalog,
    recordKind: input.recordKind,
    values: conditionValues,
    access,
  });

  const writes: ValueWrite[] = [];
  for (const field of active) {
    const rule = capture.get(field.key);
    if (!rule?.visible || rule.readOnly) continue;
    const inputName = customFieldInputName(field.key);
    if (field.fieldType === "FILE") {
      const upload = formData.get(inputName);
      const file = upload instanceof File && upload.size > 0 ? upload : null;
      const clear = formData.get(`${inputName}.clear`) === "1";
      const existing = existingValues.get(field.key);
      if (file) {
        writes.push({ definition: field, value: null, upload: file });
      } else if (clear) {
        writes.push({ definition: field, value: null });
      }
      if (rule.required && !file && (clear || isStoredValueEmpty(existing))) {
        fieldErrors[inputName] = `Attach ${field.label}.`;
      }
      continue;
    }
    if (fieldErrors[inputName]) continue;
    if (!parsed.has(field.key)) {
      // Not sent (older form): keep the stored value, but still enforce
      // required on the backend.
      if (rule.required && isStoredValueEmpty(existingValues.get(field.key))) {
        fieldErrors[inputName] = `${field.label} is required.`;
      }
      continue;
    }
    const value = parsed.get(field.key) ?? null;
    if (rule.required && isStoredValueEmpty(value)) {
      fieldErrors[inputName] = `${field.label} is required.`;
      continue;
    }
    writes.push({ definition: field, value });
  }

  // Organisation-scoped reference checks and uniqueness (database).
  for (const write of writes) {
    const { definition, value } = write;
    const inputName = customFieldInputName(definition.key);
    if (!value) continue;
    if (value.valueRefId) {
      const ok = await referenceExists(definition.fieldType, value.valueRefId, configuration.organizationId);
      if (!ok) fieldErrors[inputName] = `${definition.label} is not a valid selection.`;
    }
    if (definition.validation.unique) {
      const clash = await prisma.employmentFieldValue.findFirst({
        where: {
          fieldDefinitionId: definition.id,
          ...(input.recordId ? { recordId: { not: input.recordId } } : {}),
          ...(value.valueText !== null
            ? { valueText: value.valueText }
            : value.valueNumber !== null
              ? { valueNumber: value.valueNumber }
              : { id: "__none__" }),
        },
        select: { id: true },
      });
      if (clash) fieldErrors[inputName] = `${definition.label} must be unique; another record already uses this value.`;
    }
  }

  const standardRequired = new Map<string, { label: string; required: boolean; visible: boolean }>();
  for (const [key, rule] of capture) {
    if (rule.source === "standard") standardRequired.set(key, { label: rule.label, required: rule.required, visible: rule.visible });
  }

  return { fieldErrors, writes, standardRequired };
}

async function referenceExists(fieldType: string, id: string, organizationId: string): Promise<boolean> {
  switch (fieldType) {
    case "EMPLOYEE_REF":
      return Boolean(await prisma.employee.findFirst({ where: { id, organizationId }, select: { id: true } }));
    case "POSITION_REF":
      return Boolean(
        await prisma.position.findFirst({ where: { id, department: { organizationId } }, select: { id: true } }),
      );
    case "DEPARTMENT_REF":
      return Boolean(await prisma.department.findFirst({ where: { id, organizationId }, select: { id: true } }));
    case "DOCUMENT_REF":
    case "FILE":
      return Boolean(await prisma.storedFile.findFirst({ where: { id, organizationId }, select: { id: true } }));
    default:
      return false;
  }
}

function toRowData(value: StoredValue) {
  return {
    valueText: value.valueText,
    valueNumber: value.valueNumber,
    valueDate: value.valueDate ? new Date(`${value.valueDate}T00:00:00.000Z`) : null,
    valueDateTime: value.valueDateTime ? new Date(value.valueDateTime) : null,
    valueBoolean: value.valueBoolean,
    valueList: value.valueList,
    valueRefId: value.valueRefId,
  };
}

/** Writes uploaded files to disk before the transaction (bytes are not transactional). */
export async function storeFieldUploads(
  writes: ValueWrite[],
  organizationId: string,
): Promise<Map<string, { storageKey: string; fileName: string; mimeType: string | null; fileSize: number }>> {
  const stored = new Map<string, { storageKey: string; fileName: string; mimeType: string | null; fileSize: number }>();
  for (const write of writes) {
    if (!write.upload) continue;
    const key = `${EMPLOYMENT_FILE_PREFIX}/${organizationId}/${randomUUID()}-${write.upload.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80)}`;
    const meta = await storeUploadedFile({
      storageKey: key,
      file: write.upload,
      resolveAbsolutePath: (storageKey) => resolveStoredFileAbsolutePath(storageKey, EMPLOYMENT_FILE_PREFIX),
    });
    stored.set(write.definition.key, meta);
  }
  return stored;
}

export type ValueChange = { key: string; label: string; from: string | null; to: string | null; sensitive: boolean };

function describe(value: StoredValue | null): string | null {
  if (!value || isStoredValueEmpty(value)) return null;
  return (
    value.valueText ??
    value.valueNumber ??
    value.valueDate ??
    value.valueDateTime ??
    (value.valueBoolean === null ? null : value.valueBoolean ? "Yes" : "No") ??
    (value.valueList.length ? value.valueList.join(", ") : null) ??
    value.valueRefId
  );
}

/**
 * Applies validated writes. Values are keyed by the definition id, never the
 * label, so renaming a field keeps its values. Returns what changed (for
 * the audit event); sensitive values are described without their content.
 */
export async function saveRecordValues(
  tx: Tx,
  input: {
    recordId: string;
    organizationId: string;
    writes: ValueWrite[];
    uploads: Map<string, { storageKey: string; fileName: string; mimeType: string | null; fileSize: number }>;
    existingValues: Map<string, StoredValue>;
    actorUserId: string;
  },
): Promise<ValueChange[]> {
  const changes: ValueChange[] = [];
  for (const write of input.writes) {
    const { definition } = write;
    let value = write.value;
    const upload = input.uploads.get(definition.key);
    if (upload) {
      const storedFileId = await createStoredFileRecord(
        { organizationId: input.organizationId, meta: upload, uploadedByUserId: input.actorUserId },
        tx,
      );
      value = { ...emptyValue(), valueRefId: storedFileId };
    }
    const before = input.existingValues.get(definition.key) ?? null;
    if (sameStoredValue(before, value)) continue;
    if (!value || isStoredValueEmpty(value)) {
      await tx.employmentFieldValue.deleteMany({
        where: { recordId: input.recordId, fieldDefinitionId: definition.id },
      });
    } else {
      await tx.employmentFieldValue.upsert({
        where: { recordId_fieldDefinitionId: { recordId: input.recordId, fieldDefinitionId: definition.id } },
        create: {
          recordId: input.recordId,
          fieldDefinitionId: definition.id,
          updatedByUserId: input.actorUserId,
          ...toRowData(value),
        },
        update: { updatedByUserId: input.actorUserId, ...toRowData(value) },
      });
    }
    const sensitive = definition.accessLevel !== "ALL";
    changes.push({
      key: definition.key,
      label: definition.label,
      from: sensitive ? (before ? "(recorded)" : null) : describe(before),
      to: sensitive ? (value ? "(recorded)" : null) : upload ? upload.fileName : describe(value),
      sensitive,
    });
  }
  return changes;
}

function emptyValue(): StoredValue {
  return {
    valueText: null,
    valueNumber: null,
    valueDate: null,
    valueDateTime: null,
    valueBoolean: null,
    valueList: [],
    valueRefId: null,
  };
}

/**
 * Creates or updates the employment record that sits beside a contract.
 * Saving through the form confirms the classification (clears a migration
 * review flag). The internal reference is never changed once assigned.
 */
export async function upsertContractEmploymentRecord(
  tx: Tx,
  input: {
    organizationId: string;
    employeeId: string;
    contractId: string;
    model: EmploymentModelRecord;
    versionNumber: number | null;
    actorUserId: string;
  },
): Promise<{ id: string; internalReference: string; previousModelId: string | null; created: boolean }> {
  const existing = await tx.employmentRecord.findUnique({
    where: { contractId: input.contractId },
    select: { id: true, internalReference: true, employmentModelId: true },
  });
  if (existing) {
    await tx.employmentRecord.update({
      where: { id: existing.id },
      data: {
        employmentModelId: input.model.id,
        configVersionNumber: input.versionNumber,
        classificationSource: "USER",
        needsReview: false,
        reviewReason: null,
        updatedByUserId: input.actorUserId,
      },
    });
    return {
      id: existing.id,
      internalReference: existing.internalReference,
      previousModelId: existing.employmentModelId,
      created: false,
    };
  }
  const internalReference = await allocateInternalReference(tx, input.organizationId);
  const created = await tx.employmentRecord.create({
    data: {
      organizationId: input.organizationId,
      employeeId: input.employeeId,
      contractId: input.contractId,
      employmentModelId: input.model.id,
      internalReference,
      configVersionNumber: input.versionNumber,
      classificationSource: "USER",
      createdByUserId: input.actorUserId,
      updatedByUserId: input.actorUserId,
    },
    select: { id: true },
  });
  return { id: created.id, internalReference, previousModelId: null, created: true };
}

/** Which models a contract form may choose. */
export function selectableContractModels(configuration: EmploymentConfiguration, currentModelId: string | null) {
  return configuration.models.filter(
    (model) =>
      model.recordKind === "CONTRACT" &&
      ((model.isActive && configuration.document.models[model.code]?.enabled !== false) || model.id === currentModelId),
  );
}
