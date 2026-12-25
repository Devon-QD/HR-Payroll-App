import "server-only";

import { PAY_BASIS_PER } from "@/src/modules/payroll/lib/pay-basis";
import { prisma } from "@/lib/prisma";
import { formatDisplayDate, formatMoney } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { canReadField, type ViewerAccess } from "@/src/modules/employment-config/lib/catalog";
import type { RegisterView } from "@/src/modules/employment-config/lib/config-document";
import { storedValueFromRow, type StoredValue } from "@/src/modules/employment-config/lib/field-values";
import { formatCustomValue, formatDuration } from "@/src/modules/employment-config/lib/format-value";
import { computeMilestones, daysBetween, type Milestone, nextMilestone } from "@/src/modules/employment-config/lib/milestones";
import { resolveReferenceNames, humanize } from "@/src/modules/employment-config/data/get-contract-display";
import { concurrentStatusLabel } from "@/src/modules/employment-config/data/get-concurrent-appointments";
import type { EmploymentConfiguration } from "@/src/modules/employment-config/data/load-employment-config";
import type { ContractMonitoringRecord } from "@/src/modules/hr/data/get-employment-contracts";

/** One register row: a contract, or an active acting / concurrent appointment. */
export type RegisterRow = {
  id: string;
  kind: "CONTRACT" | "CONCURRENT";
  href: string;
  employeeId: string;
  employeeName: string;
  employeeNumber: string;
  positionTitle: string;
  workforceCategory: string;
  /** The existing monitoring record (contract rows only). */
  contract: ContractMonitoringRecord | null;
  modelCode: string | null;
  internalReference: string | null;
  /** Display text per field key (only readable fields are filled). */
  values: Record<string, string | null>;
  /** Sort values per field key. */
  sortValues: Record<string, string | number | null>;
  milestone: Milestone | null;
};

const LEGACY_MODEL: Record<string, string> = { FIXED_TERM: "FIXED_TERM", PERMANENT: "PERMANENT", TEMPORARY: "TEMPORARY" };
const isoOf = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);

/**
 * Builds register rows for the chosen view. Field access is applied here:
 * a value the viewer may not read is never placed in the row.
 */
export async function getRegisterRows(input: {
  configuration: EmploymentConfiguration;
  contracts: ContractMonitoringRecord[];
  view: RegisterView;
  access: ViewerAccess;
  /** Include active concurrent appointments (Active tab, list layout). */
  includeConcurrent: boolean;
}): Promise<RegisterRow[]> {
  const { configuration, contracts, view, access } = input;
  const document = configuration.document;
  const catalog = configuration.catalog;
  const readable = (key: string) => {
    const field = catalog.get(key);
    return Boolean(field && canReadField(field, access));
  };
  const modelById = new Map(configuration.models.map((model) => [model.id, model]));
  const modelByCode = new Map(configuration.models.map((model) => [model.code, model]));
  const today = todayIsoDate();

  const contractRecords = contracts.length
    ? await prisma.employmentRecord.findMany({
        where: { contractId: { in: contracts.map((contract) => contract.id) } },
        select: { id: true, contractId: true, employmentModelId: true, internalReference: true },
      })
    : [];
  const recordByContract = new Map(contractRecords.map((record) => [record.contractId!, record]));

  const concurrent = input.includeConcurrent
    ? await prisma.employmentRecord.findMany({
        where: {
          organizationId: configuration.organizationId,
          contractId: null,
          status: "ACTIVE",
          employee: contracts.length ? { id: { in: [...new Set(contracts.map((contract) => contract.employeeId))] } } : undefined,
        },
        select: {
          id: true,
          employeeId: true,
          employmentModelId: true,
          internalReference: true,
          status: true,
          title: true,
          startDate: true,
          endDate: true,
          allowanceAmount: true,
          currency: true,
          position: { select: { title: true } },
          department: { select: { name: true } },
          employee: { select: { firstName: true, lastName: true, employeeNumber: true, workforceCategory: true } },
          substantive: { select: { contract: { select: { jobTitle: true } } } },
        },
      })
    : [];

  // Custom values for the view's readable custom columns only.
  const customColumns = view.columns
    .map((column) => configuration.customFields.find((field) => field.key === column.field && field.isActive))
    .filter((field): field is NonNullable<typeof field> => Boolean(field && readable(field.key)));
  // Composite columns read two library fields.
  for (const key of ["personnel_file_ref", "establishment_ref", "salary_scale"]) {
    const field = configuration.customFields.find((entry) => entry.key === key && entry.isActive);
    if (field && readable(key) && !customColumns.includes(field)) customColumns.push(field);
  }
  const recordIds = [...contractRecords.map((record) => record.id), ...concurrent.map((record) => record.id)];
  const valueRows =
    customColumns.length && recordIds.length
      ? await prisma.employmentFieldValue.findMany({
          where: { recordId: { in: recordIds }, fieldDefinitionId: { in: customColumns.map((field) => field.id) } },
        })
      : [];
  const keyByDefinition = new Map(customColumns.map((field) => [field.id, field.key]));
  const valuesByRecord = new Map<string, Map<string, StoredValue>>();
  const allEntries: Array<[string, StoredValue]> = [];
  for (const row of valueRows) {
    const key = keyByDefinition.get(row.fieldDefinitionId);
    if (!key) continue;
    const stored = storedValueFromRow(row);
    const map = valuesByRecord.get(row.recordId) ?? new Map<string, StoredValue>();
    map.set(key, stored);
    valuesByRecord.set(row.recordId, map);
    allEntries.push([key, stored]);
  }
  const references = await resolveReferenceNames(configuration.organizationId, allEntries, configuration.customFields);

  function applyCustom(values: Record<string, string | null>, sortValues: Record<string, string | number | null>, recordId: string | null, currency: string) {
    const stored = recordId ? valuesByRecord.get(recordId) : undefined;
    for (const field of customColumns) {
      const value = stored?.get(field.key) ?? null;
      values[field.key] = formatCustomValue(field, value, { references, currency });
      sortValues[field.key] =
        value?.valueNumber != null ? Number(value.valueNumber) : value?.valueDate ?? value?.valueDateTime ?? values[field.key];
    }
  }

  function guard(values: Record<string, string | null>) {
    for (const key of Object.keys(values)) {
      if (catalog.has(key) && !readable(key)) values[key] = null;
    }
  }

  const rows: RegisterRow[] = [];
  for (const contract of contracts) {
    const record = recordByContract.get(contract.id) ?? null;
    const model =
      (record ? modelById.get(record.employmentModelId) : undefined) ??
      modelByCode.get(LEGACY_MODEL[contract.contractType] ?? "OTHER_CONTRACT") ??
      null;
    const milestones = computeMilestones(
      {
        recordKind: "CONTRACT",
        modelCode: model?.code ?? "OTHER_CONTRACT",
        hasEndDate: model?.hasEndDate ?? Boolean(contract.endDate),
        legacyContractType: contract.contractType,
        status: contract.status,
        isCurrent: contract.isCurrent,
        endDate: contract.endDate,
        probationEndDate: contract.probationEndDate,
        probationConfirmed: contract.probationConfirmedOn !== null,
        hasContinuation: false,
      },
      document.milestones,
      today,
    );
    const milestone = nextMilestone(milestones, document.milestones);
    const values: Record<string, string | null> = {
      employee_name: contract.employeeName,
      internal_reference: record?.internalReference ?? null,
      official_contract_number: contract.contractNumber,
      employment_model: model?.name ?? humanize(contract.contractType),
      employment_status: contract.isCurrent && contract.status === "ACTIVE" ? "Current" : humanize(contract.status),
      job_title: contract.positionTitle,
      position: contract.positionTitle,
      start_date: formatDisplayDate(contract.startDate),
      end_date: contract.endDate ? formatDisplayDate(contract.endDate) : null,
      contract_duration: formatDuration(contract.startDate, contract.endDate),
      remaining_period:
        contract.daysUntilExpiry === null ? null : contract.daysUntilExpiry < 0 ? "Expired" : `${contract.daysUntilExpiry} ${contract.daysUntilExpiry === 1 ? "day" : "days"}`,
      next_milestone: milestone ? `${milestone.label} · ${milestone.detail}` : null,
      probation_end_date: contract.probationEndDate ? formatDisplayDate(contract.probationEndDate) : null,
      base_salary:
        contract.baseSalary === ""
          ? "Not known yet"
          : contract.payBasis === "SALARIED"
            ? formatMoney(contract.baseSalary, { currency: contract.currency })
            : `${formatMoney(contract.baseSalary, { currency: contract.currency })} ${PAY_BASIS_PER[contract.payBasis]}`,
      net_gratuity: contract.estimatedNetGratuity ? formatMoney(contract.estimatedNetGratuity, { currency: contract.currency }) : null,
      gratuity_eligible: contract.gratuityEligible ? "Yes" : "No",
    };
    const sortValues: Record<string, string | number | null> = {
      employee_name: contract.employeeName,
      internal_reference: record?.internalReference ?? null,
      official_contract_number: contract.contractNumber,
      employment_model: values.employment_model,
      employment_status: values.employment_status,
      job_title: contract.positionTitle,
      position: contract.positionTitle,
      start_date: contract.startDate,
      end_date: contract.endDate,
      remaining_period: contract.daysUntilExpiry,
      next_milestone: milestone?.date ?? null,
      probation_end_date: contract.probationEndDate,
      base_salary: contract.baseSalary === "" ? null : Number(contract.baseSalary),
      net_gratuity: contract.estimatedNetGratuity ? Number(contract.estimatedNetGratuity) : null,
    };
    applyCustom(values, sortValues, record?.id ?? null, contract.currency);
    guard(values);
    rows.push({
      id: contract.id,
      kind: "CONTRACT",
      href: `/people/employees/${contract.employeeId}/contracts/${contract.id}`,
      employeeId: contract.employeeId,
      employeeName: contract.employeeName,
      employeeNumber: contract.employeeNumber,
      positionTitle: contract.positionTitle,
      workforceCategory: contract.workforceCategory,
      contract,
      modelCode: model?.code ?? null,
      internalReference: record?.internalReference ?? null,
      values,
      sortValues,
      milestone,
    });
  }

  for (const record of concurrent) {
    const model = modelById.get(record.employmentModelId) ?? null;
    const startDate = isoOf(record.startDate);
    const endDate = isoOf(record.endDate);
    const milestones = computeMilestones(
      {
        recordKind: "CONCURRENT",
        modelCode: model?.code ?? "ACTING",
        hasEndDate: true,
        legacyContractType: null,
        status: "ACTIVE",
        isCurrent: true,
        endDate,
        probationEndDate: null,
        hasContinuation: false,
      },
      document.milestones,
      today,
    );
    const milestone = nextMilestone(milestones, document.milestones);
    const title = record.position?.title ?? record.title ?? model?.name ?? "Acting appointment";
    const currency = record.currency ?? "TTD";
    const values: Record<string, string | null> = {
      employee_name: `${record.employee.firstName} ${record.employee.lastName}`,
      internal_reference: record.internalReference,
      employment_model: model?.name ?? "Acting",
      employment_status: concurrentStatusLabel(record.status, startDate, endDate, today),
      position: title,
      department: record.department?.name ?? null,
      substantive_position: record.substantive?.contract?.jobTitle ?? null,
      start_date: startDate ? formatDisplayDate(startDate) : null,
      end_date: endDate ? formatDisplayDate(endDate) : null,
      contract_duration: startDate ? formatDuration(startDate, endDate) : null,
      remaining_period: endDate ? (daysBetween(today, endDate) < 0 ? "Expired" : `${daysBetween(today, endDate)} ${daysBetween(today, endDate) === 1 ? "day" : "days"}`) : null,
      next_milestone: milestone ? `${milestone.label} · ${milestone.detail}` : null,
      acting_allowance: record.allowanceAmount ? formatMoney(record.allowanceAmount.toString(), { currency }) : null,
    };
    const sortValues: Record<string, string | number | null> = {
      employee_name: values.employee_name,
      internal_reference: record.internalReference,
      employment_model: values.employment_model,
      employment_status: values.employment_status,
      position: title,
      start_date: startDate,
      end_date: endDate,
      next_milestone: milestone?.date ?? null,
    };
    applyCustom(values, sortValues, record.id, currency);
    guard(values);
    rows.push({
      id: record.id,
      kind: "CONCURRENT",
      href: `/people/employees/${record.employeeId}/contracts/appointments/${record.id}`,
      employeeId: record.employeeId,
      employeeName: values.employee_name ?? "",
      employeeNumber: record.employee.employeeNumber,
      positionTitle: title,
      workforceCategory: record.employee.workforceCategory,
      contract: null,
      modelCode: model?.code ?? null,
      internalReference: record.internalReference,
      values,
      sortValues,
      milestone,
    });
  }

  // A view limited to some models shows only those.
  return view.modelCodes.length ? rows.filter((row) => row.modelCode !== null && view.modelCodes.includes(row.modelCode)) : rows;
}
