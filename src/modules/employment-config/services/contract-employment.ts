import { todayIsoDate } from "@/src/lib/today";
import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { EmploymentContractType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { ViewerAccess } from "@/src/modules/employment-config/lib/catalog";
import type { StoredValue } from "@/src/modules/employment-config/lib/field-values";
import {
  type EmploymentConfiguration,
  type EmploymentModelRecord,
  loadEmploymentConfiguration,
} from "@/src/modules/employment-config/data/load-employment-config";
import {
  loadRecordValues,
  readModelCode,
  saveRecordValues,
  selectableContractModels,
  storeFieldUploads,
  upsertContractEmploymentRecord,
  validateEmploymentSubmission,
  type ValueWrite,
} from "@/src/modules/employment-config/services/employment-record-service";

/** Models whose contract classification HR chooses (part-time, consultancy, ...). */
const FREE_CLASSIFICATION = new Set(["OTHER_CONTRACT", "CUSTOM"]);

/** Contract-form inputs a model's capture rules govern. */
export type ContractStandardInputs = {
  endDate: Date | null;
  contractNumber: string | null;
  probationEndDate: Date | null;
  noticePeriodDays: number | null;
  fte: number | null;
  standardHoursPerWeek: number | null;
  signedDate: Date | null;
  documentReference: string | null;
  notes: string | null;
  gratuityEligible: boolean;
  contractType: string;
};

export type PreparedContractEmployment =
  | { ok: false; fieldErrors: Record<string, string>; message?: string }
  | {
      ok: true;
      configuration: EmploymentConfiguration;
      model: EmploymentModelRecord;
      contractType: EmploymentContractType;
      /** Generate an official number from the CONTRACT sequence when blank. */
      allocateContractNumber: boolean;
      /** Fields the model does not capture on a new record are not stored. */
      clearEndDate: boolean;
      clearContractNumber: boolean;
      clearGratuity: boolean;
      writes: ValueWrite[];
      existingValues: Map<string, StoredValue>;
      uploads: Awaited<ReturnType<typeof storeFieldUploads>>;
    };

const STANDARD_PRESENT: Array<[string, string, (input: ContractStandardInputs) => boolean]> = [
  ["end_date", "endDate", (input) => input.endDate !== null],
  ["official_contract_number", "contractNumber", (input) => Boolean(input.contractNumber)],
  ["probation_end_date", "probationEndDate", (input) => input.probationEndDate !== null],
  ["notice_period", "noticePeriodDays", (input) => input.noticePeriodDays !== null],
  ["fte", "fte", (input) => input.fte !== null],
  ["standard_hours", "standardHoursPerWeek", (input) => input.standardHoursPerWeek !== null],
  ["signed_date", "signedDate", (input) => input.signedDate !== null],
  ["document_reference", "documentReference", (input) => Boolean(input.documentReference)],
  ["notes", "notes", (input) => Boolean(input.notes)],
];

function isoDate(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

/**
 * Applies the employment configuration to a contract submission before any
 * write: chooses the model, enforces required/hidden standard fields on the
 * backend, decides numbering, validates custom values and stores uploads.
 */
export async function prepareContractEmployment(input: {
  formData: FormData;
  organizationId: string;
  workforceCategory: string;
  /** The contract being updated in place, if any. */
  inPlaceContractId: string | null;
  /** Source contract of a renewal / amendment (values carried forward). */
  sourceContractId: string | null;
  standard: ContractStandardInputs;
  access: ViewerAccess;
}): Promise<PreparedContractEmployment> {
  const configuration = await loadEmploymentConfiguration(input.organizationId);
  const document = configuration.document;

  const inPlaceRecord = input.inPlaceContractId
    ? await prisma.employmentRecord.findUnique({
        where: { contractId: input.inPlaceContractId },
        select: { id: true, employmentModelId: true },
      })
    : null;
  const selectable = selectableContractModels(configuration, inPlaceRecord?.employmentModelId ?? null);
  const submittedCode = readModelCode(input.formData);
  const model =
    selectable.find((entry) => entry.code === submittedCode) ??
    (submittedCode ? undefined : selectable.find((entry) => entry.code === document.defaultModelCode));
  if (!model) {
    return {
      ok: false,
      fieldErrors: { employmentModelCode: "Choose an employment model that is enabled for new records." },
    };
  }

  const existingValues = inPlaceRecord
    ? await loadRecordValues(inPlaceRecord.id, configuration.customFields)
    : new Map<string, StoredValue>();

  const today = todayIsoDate();
  const validation = await validateEmploymentSubmission({
    formData: input.formData,
    configuration,
    model,
    recordKind: "CONTRACT",
    standardValues: {
      end_date: isoDate(input.standard.endDate),
      probation_end_date: isoDate(input.standard.probationEndDate),
      gratuity_eligible: input.standard.gratuityEligible,
      official_contract_number: input.standard.contractNumber,
      document_reference: input.standard.documentReference,
      employment_model: model.code,
    },
    access: input.access,
    existingValues,
    recordId: inPlaceRecord?.id ?? null,
    today,
  });

  const fieldErrors = { ...validation.fieldErrors };
  const mode = document.identification.mode;
  const officialVisible =
    mode !== "INTERNAL_ONLY" && validation.standardRequired.get("official_contract_number")?.visible !== false;
  for (const [key, inputName, present] of STANDARD_PRESENT) {
    const rule = validation.standardRequired.get(key);
    if (!rule?.visible || !rule.required) continue;
    if (key === "official_contract_number" && (mode === "AUTOMATIC" || !officialVisible)) continue;
    if (!present(input.standard)) fieldErrors[inputName] = `${rule.label} is required for ${model.name.toLowerCase()}.`;
  }
  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };

  const isNew = input.inPlaceContractId === null;
  const endVisible = validation.standardRequired.get("end_date")?.visible !== false;
  const gratuityVisible = validation.standardRequired.get("gratuity_eligible")?.visible !== false;
  // Agents, board members and contractors always need an engagement end
  // (existing rule); a model that hides the end date cannot drop it.
  const isNonEmployee = input.workforceCategory !== "EMPLOYEE";

  const sameModel = inPlaceRecord?.employmentModelId === model.id;
  const submittedType = Object.values(EmploymentContractType).includes(input.standard.contractType as EmploymentContractType)
    ? (input.standard.contractType as EmploymentContractType)
    : null;
  const contractType =
    FREE_CLASSIFICATION.has(model.code) || !model.legacyContractType || (sameModel && submittedType)
      ? (submittedType ?? (model.legacyContractType as EmploymentContractType | null) ?? EmploymentContractType.OTHER)
      : (model.legacyContractType as EmploymentContractType);

  const uploads = await storeFieldUploads(validation.writes, input.organizationId);

  return {
    ok: true,
    configuration,
    model,
    contractType,
    allocateContractNumber: mode === "AUTOMATIC" && officialVisible,
    clearEndDate: isNew && !endVisible && !isNonEmployee,
    clearContractNumber: isNew && !officialVisible,
    clearGratuity: isNew && !gratuityVisible,
    writes: validation.writes,
    existingValues,
    uploads,
  };
}

/**
 * Inside the contract transaction: record + values + audit event.
 */
export async function persistContractEmployment(
  tx: Prisma.TransactionClient,
  prepared: Extract<PreparedContractEmployment, { ok: true }>,
  input: {
    organizationId: string;
    employeeId: string;
    contractId: string;
    actorUserId: string;
    audit: { ipAddress: string | null; userAgent: string | null; clientHostName: string | null };
  },
) {
  const record = await upsertContractEmploymentRecord(tx, {
    organizationId: input.organizationId,
    employeeId: input.employeeId,
    contractId: input.contractId,
    model: prepared.model,
    versionNumber: prepared.configuration.versionNumber,
    actorUserId: input.actorUserId,
  });
  const changes = await saveRecordValues(tx, {
    recordId: record.id,
    organizationId: input.organizationId,
    writes: prepared.writes,
    uploads: prepared.uploads,
    existingValues: record.created ? new Map() : prepared.existingValues,
    actorUserId: input.actorUserId,
  });
  const modelChanged = record.previousModelId !== null && record.previousModelId !== prepared.model.id;
  if (record.created || modelChanged || changes.length > 0) {
    await tx.auditEvent.create({
      data: {
        userId: input.actorUserId,
        organizationId: input.organizationId,
        moduleKey: "hr",
        action: record.created ? "EMPLOYMENT_RECORD_CREATED" : modelChanged ? "EMPLOYMENT_MODEL_CHANGED" : "EMPLOYMENT_FIELDS_UPDATED",
        entityType: "EmploymentRecord",
        entityId: record.id,
        description: record.created
          ? `Employment record ${record.internalReference} (${prepared.model.name}) created for the contract.`
          : modelChanged
            ? `Employment record ${record.internalReference} reclassified as ${prepared.model.name}.`
            : `Employment fields updated on ${record.internalReference}.`,
        oldValues: modelChanged ? { employmentModelId: record.previousModelId } : undefined,
        newValues: {
          contractId: input.contractId,
          employmentModel: prepared.model.code,
          configVersion: prepared.configuration.versionNumber,
          changes,
        },
        ipAddress: input.audit.ipAddress,
        userAgent: input.audit.userAgent,
        clientHostName: input.audit.clientHostName,
      },
    });
  }
  return record;
}
