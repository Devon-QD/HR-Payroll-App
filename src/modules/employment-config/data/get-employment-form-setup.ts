import "server-only";

import { prisma } from "@/lib/prisma";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import type { CustomFieldDefinition, ViewerAccess } from "@/src/modules/employment-config/lib/catalog";
import type { IdentificationMode, ModelLayout } from "@/src/modules/employment-config/lib/config-document";
import type { StoredValue } from "@/src/modules/employment-config/lib/field-values";
import { REFERENCE_TYPES } from "@/src/modules/employment-config/lib/field-types";
import type { RecordKind } from "@/src/modules/employment-config/lib/standard-fields";
import {
  getEmploymentConfiguration,
  layoutFor,
  viewerAccessFor,
} from "@/src/modules/employment-config/data/load-employment-config";
import { loadRecordValues, selectableContractModels } from "@/src/modules/employment-config/services/employment-record-service";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export type FormModelOption = {
  code: string;
  name: string;
  description: string | null;
  recordKind: RecordKind;
  hasEndDate: boolean;
  legacyContractType: string | null;
};

export type ReferenceOption = { value: string; label: string };

/** Everything the entry form needs to apply the published configuration. */
export type EmploymentFormSetup = {
  models: FormModelOption[];
  initialModelCode: string;
  /** Models whose contract classification HR still chooses. */
  freeClassificationCodes: string[];
  identificationMode: IdentificationMode;
  layouts: Record<string, ModelLayout>;
  fieldLabels: Record<string, string>;
  customFields: CustomFieldDefinition[];
  initialValues: Record<string, StoredValue>;
  access: ViewerAccess;
  review: { reason: string } | null;
  internalReference: string | null;
  referenceOptions: Partial<Record<string, ReferenceOption[]>>;
  fileNames: Record<string, string>;
};

export async function getReferenceOptions(
  organizationId: string,
  employeeId: string | null,
  customFields: readonly CustomFieldDefinition[],
): Promise<Partial<Record<string, ReferenceOption[]>>> {
  const types = new Set(customFields.filter((field) => REFERENCE_TYPES.has(field.fieldType)).map((field) => field.fieldType));
  const out: Partial<Record<string, ReferenceOption[]>> = {};
  if (types.has("EMPLOYEE_REF")) {
    const rows = await prisma.employee.findMany({
      where: { organizationId, ...staffOnlyEmployeeWhere() },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      select: { id: true, firstName: true, lastName: true, employeeNumber: true },
      take: 2000,
    });
    out.EMPLOYEE_REF = rows.map((row) => ({ value: row.id, label: `${row.firstName} ${row.lastName} · ${row.employeeNumber}` }));
  }
  if (types.has("POSITION_REF")) {
    const rows = await prisma.position.findMany({
      where: { department: { organizationId } },
      orderBy: { title: "asc" },
      select: { id: true, title: true, department: { select: { name: true } } },
      take: 2000,
    });
    out.POSITION_REF = rows.map((row) => ({ value: row.id, label: `${row.title} · ${row.department.name}` }));
  }
  if (types.has("DEPARTMENT_REF")) {
    const rows = await prisma.department.findMany({
      where: { organizationId },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    });
    out.DEPARTMENT_REF = rows.map((row) => ({ value: row.id, label: row.name }));
  }
  if (types.has("DOCUMENT_REF") && employeeId) {
    // The employee's filed contract documents and checklist files.
    const [contracts, checklist] = await Promise.all([
      prisma.employmentContract.findMany({
        where: { employeeId, storedFileId: { not: null } },
        select: { storedFile: { select: { id: true, fileName: true } }, contractNumber: true },
      }),
      prisma.employeeFileChecklistItem.findMany({
        where: { employeeId, storedFileId: { not: null } },
        select: { storedFile: { select: { id: true, fileName: true } } },
      }),
    ]);
    const options = new Map<string, string>();
    for (const row of contracts) {
      if (row.storedFile) options.set(row.storedFile.id, `${row.storedFile.fileName}${row.contractNumber ? ` · ${row.contractNumber}` : ""}`);
    }
    for (const row of checklist) {
      if (row.storedFile) options.set(row.storedFile.id, row.storedFile.fileName);
    }
    out.DOCUMENT_REF = [...options].map(([value, label]) => ({ value, label }));
  }
  return out;
}

export async function getFileNames(values: Map<string, StoredValue>, customFields: readonly CustomFieldDefinition[]) {
  const fileKeys = customFields.filter((field) => field.fieldType === "FILE" || field.fieldType === "DOCUMENT_REF").map((field) => field.key);
  const ids = fileKeys.map((key) => values.get(key)?.valueRefId).filter((id): id is string => Boolean(id));
  if (!ids.length) return {};
  const files = await prisma.storedFile.findMany({ where: { id: { in: ids } }, select: { id: true, fileName: true } });
  const byId = new Map(files.map((file) => [file.id, file.fileName]));
  const out: Record<string, string> = {};
  for (const key of fileKeys) {
    const id = values.get(key)?.valueRefId;
    if (id && byId.has(id)) out[key] = byId.get(id)!;
  }
  return out;
}

/**
 * Form setup for a contract-backed record. `sourceContractId` is the
 * contract being edited, amended or renewed (its model and values are the
 * starting point); null for a new contract.
 */
export async function getContractFormEmploymentSetup(params: {
  employeeId: string;
  sourceContractId: string | null;
}): Promise<EmploymentFormSetup | undefined> {
  const employee = await prisma.employee.findUnique({
    where: { id: params.employeeId },
    select: { organizationId: true, workforceCategory: true },
  });
  if (!employee) return undefined;
  const input = { ...params, organizationId: employee.organizationId, workforceCategory: employee.workforceCategory as string };
  const [configuration, capabilities] = await Promise.all([
    getEmploymentConfiguration(input.organizationId),
    requireAuthenticatedCapabilities(),
  ]);
  const sourceRecord = input.sourceContractId
    ? await prisma.employmentRecord.findUnique({
        where: { contractId: input.sourceContractId },
        select: {
          id: true,
          internalReference: true,
          needsReview: true,
          reviewReason: true,
          employmentModel: { select: { id: true, code: true } },
        },
      })
    : null;
  const selectable = selectableContractModels(configuration, sourceRecord?.employmentModel.id ?? null);
  const document = configuration.document;
  const fallbackCode =
    input.workforceCategory !== "EMPLOYEE" && selectable.some((model) => model.code === "FIXED_TERM")
      ? "FIXED_TERM"
      : document.defaultModelCode;
  const initialModelCode =
    sourceRecord?.employmentModel.code ??
    (selectable.some((model) => model.code === fallbackCode) ? fallbackCode : selectable[0]?.code ?? "");

  const values = sourceRecord ? await loadRecordValues(sourceRecord.id, configuration.customFields) : new Map<string, StoredValue>();
  const active = configuration.customFields.filter((field) => field.isActive);
  const [referenceOptions, fileNames] = await Promise.all([
    getReferenceOptions(input.organizationId, input.employeeId, active),
    getFileNames(values, active),
  ]);

  return {
    models: selectable.map((model) => ({
      code: model.code,
      name: model.name,
      description: model.description,
      recordKind: model.recordKind,
      hasEndDate: model.hasEndDate,
      legacyContractType: model.legacyContractType,
    })),
    initialModelCode,
    freeClassificationCodes: ["OTHER_CONTRACT", "CUSTOM"],
    identificationMode: document.identification.mode,
    layouts: Object.fromEntries(selectable.map((model) => [model.code, layoutFor(document, model)])),
    fieldLabels: document.fieldLabels,
    customFields: active,
    initialValues: Object.fromEntries(values),
    access: viewerAccessFor(capabilities, input.employeeId),
    review: sourceRecord?.needsReview ? { reason: sourceRecord.reviewReason ?? "Confirm the employment model." } : null,
    internalReference: sourceRecord?.internalReference ?? null,
    referenceOptions,
    fileNames,
  };
}
