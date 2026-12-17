import "server-only";

import { PAY_BASIS_PER } from "@/src/modules/payroll/lib/pay-basis";
import { prisma } from "@/lib/prisma";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { formatDisplayDate, formatMoney } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import type { CustomFieldDefinition, ViewerAccess } from "@/src/modules/employment-config/lib/catalog";
import { canReadField } from "@/src/modules/employment-config/lib/catalog";
import type { ConditionValues } from "@/src/modules/employment-config/lib/conditions";
import type { ModelLayout } from "@/src/modules/employment-config/lib/config-document";
import { conditionValueOf, type StoredValue } from "@/src/modules/employment-config/lib/field-values";
import { fileValueLinks, formatCustomValue, formatDuration } from "@/src/modules/employment-config/lib/format-value";
import { computeMilestones, type Milestone, nextMilestone } from "@/src/modules/employment-config/lib/milestones";
import {
  type DisplayContext,
  resolveOverviewSections,
  resolveQuickFacts,
  type ResolvedFactGroup,
  type ResolvedSection,
  withUnplacedCustomFields,
} from "@/src/modules/employment-config/lib/resolve-display";
import {
  type EmploymentConfiguration,
  type EmploymentModelRecord,
  getEmploymentConfiguration,
  layoutFor,
} from "@/src/modules/employment-config/data/load-employment-config";
import { loadRecordValues } from "@/src/modules/employment-config/services/employment-record-service";
import type { ContractCompensationSummary, EmploymentContractProfile } from "@/src/modules/hr/data/get-employment-contracts";
import { getProbationWarningDays } from "@/src/modules/hr/data/probation-warning";
import { resolveProbationStatus } from "@/src/modules/hr/lib/contract-probation";
import { daysUntilExpiry } from "@/src/modules/hr/lib/correspondence-visibility";

export type HeaderChip = { key: string; label: string; tone: "success" | "neutral" | "warning" | "danger" };

export type RecordDisplay = {
  configuration: EmploymentConfiguration;
  model: EmploymentModelRecord | null;
  layout: ModelLayout;
  record: { id: string; internalReference: string; needsReview: boolean; reviewReason: string | null } | null;
  sections: ResolvedSection[];
  quickFacts: ResolvedFactGroup[];
  chips: HeaderChip[];
  title: string;
  milestones: Milestone[];
  next: Milestone | null;
  /** Per-field value classes (countdown colours). */
  valueClassNames: Record<string, string>;
  /** Widgets with something to show (the page renders them). */
  widgets: ReadonlySet<string>;
};

/** Contract type → model, for a contract with no employment record yet. */
const LEGACY_MODEL: Record<string, string> = {
  FIXED_TERM: "FIXED_TERM",
  PERMANENT: "PERMANENT",
  TEMPORARY: "TEMPORARY",
};

const CONTINUATION_CHANGE_TYPES = new Set(["RENEWAL", "EXTENSION"]);

export function humanize(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function formatRemaining(days: number): string {
  if (days < 0) {
    const elapsed = Math.abs(days);
    return elapsed === 1 ? "Expired 1 day ago" : `Expired ${elapsed} days ago`;
  }
  if (days === 0) return "Ends today";
  return days === 1 ? "1 day remaining" : `${days} days remaining`;
}

/** Names for reference values, scoped to the organisation. Accepts one record's values or many records' entries. */
export async function resolveReferenceNames(
  organizationId: string,
  values: Iterable<[string, StoredValue]>,
  customFields: readonly CustomFieldDefinition[],
): Promise<Map<string, string>> {
  const ids: Record<"EMPLOYEE_REF" | "POSITION_REF" | "DEPARTMENT_REF" | "FILE", string[]> = {
    EMPLOYEE_REF: [],
    POSITION_REF: [],
    DEPARTMENT_REF: [],
    FILE: [],
  };
  const byKey = new Map(customFields.map((field) => [field.key, field]));
  for (const [key, value] of values) {
    const field = byKey.get(key);
    const id = value.valueRefId;
    if (!field || !id) continue;
    if (field.fieldType === "EMPLOYEE_REF" || field.fieldType === "POSITION_REF" || field.fieldType === "DEPARTMENT_REF") {
      ids[field.fieldType].push(id);
    } else if (field.fieldType === "FILE" || field.fieldType === "DOCUMENT_REF") {
      ids.FILE.push(id);
    }
  }
  const out = new Map<string, string>();
  const [employees, positions, departments, files] = await Promise.all([
    ids.EMPLOYEE_REF.length
      ? prisma.employee.findMany({
          where: { id: { in: ids.EMPLOYEE_REF }, organizationId, ...staffOnlyEmployeeWhere() },
          select: { id: true, firstName: true, lastName: true, employeeNumber: true },
        })
      : [],
    ids.POSITION_REF.length
      ? prisma.position.findMany({
          where: { id: { in: ids.POSITION_REF }, department: { organizationId } },
          select: { id: true, title: true },
        })
      : [],
    ids.DEPARTMENT_REF.length
      ? prisma.department.findMany({ where: { id: { in: ids.DEPARTMENT_REF }, organizationId }, select: { id: true, name: true } })
      : [],
    ids.FILE.length
      ? prisma.storedFile.findMany({ where: { id: { in: ids.FILE }, organizationId }, select: { id: true, fileName: true } })
      : [],
  ]);
  for (const row of employees) out.set(row.id, `${row.firstName} ${row.lastName} (#${row.employeeNumber})`);
  for (const row of positions) out.set(row.id, row.title);
  for (const row of departments) out.set(row.id, row.name);
  for (const row of files) out.set(row.id, row.fileName);
  return out;
}

/**
 * Display data for one contract-backed employment record: what the
 * configured header, Quick Facts and overview show, for this viewer.
 * Values come from the existing calculations (compensation, gratuity,
 * probation); nothing here changes them.
 */
export async function getContractDisplay(input: {
  contract: EmploymentContractProfile;
  compensation: ContractCompensationSummary;
  access: ViewerAccess;
}): Promise<RecordDisplay> {
  const { contract, compensation, access } = input;
  const employee = await prisma.employee.findUnique({
    where: { id: contract.employee.id },
    select: { organizationId: true, departmentId: true },
  });
  const organizationId = employee?.organizationId ?? "";
  const [configuration, record, position, probationWarningDays] = await Promise.all([
    getEmploymentConfiguration(organizationId),
    prisma.employmentRecord.findUnique({
      where: { contractId: contract.id },
      select: { id: true, internalReference: true, needsReview: true, reviewReason: true, employmentModelId: true },
    }),
    contract.positionId
      ? prisma.position.findUnique({
          where: { id: contract.positionId },
          select: { title: true, department: { select: { name: true } } },
        })
      : null,
    getProbationWarningDays(organizationId),
  ]);
  const department =
    position?.department ??
    (employee?.departmentId
      ? await prisma.department.findUnique({ where: { id: employee.departmentId }, select: { name: true } })
      : null);

  const document = configuration.document;
  const model =
    configuration.models.find((entry) => entry.id === record?.employmentModelId) ??
    configuration.models.find((entry) => entry.code === (LEGACY_MODEL[contract.contractType] ?? "OTHER_CONTRACT")) ??
    null;
  const baseLayout = model ? layoutFor(document, model) : layoutFor(document, { code: "OTHER_CONTRACT", recordKind: "CONTRACT" });
  const layout = withUnplacedCustomFields(baseLayout, configuration.catalog);

  const values = record ? await loadRecordValues(record.id, configuration.customFields) : new Map<string, StoredValue>();
  const references = await resolveReferenceNames(organizationId, values, configuration.customFields);

  const hasContinuation = contract.amendments.some(
    (successor) => CONTINUATION_CHANGE_TYPES.has(successor.changeType) && successor.status !== "CANCELLED",
  );
  const today = todayIsoDate();
  const milestones = computeMilestones(
    {
      recordKind: "CONTRACT",
      modelCode: model?.code ?? "OTHER_CONTRACT",
      hasEndDate: model?.hasEndDate ?? Boolean(contract.endDate),
      legacyContractType: contract.contractType,
      status: contract.status,
      isCurrent: contract.isCurrent,
      endDate: contract.endDate,
      terminationDate: contract.terminationDate,
      probationEndDate: contract.probationEndDate,
      probationConfirmed: contract.probationConfirmedOn !== null,
      hasContinuation,
      nextIncrementDate: values.get("next_increment_date")?.valueDate ?? null,
      retirementDate: values.get("scheduled_retirement_date")?.valueDate ?? null,
    },
    document.milestones,
    today,
  );
  const next = nextMilestone(milestones, document.milestones);

  // Remaining: the existing countdown (warning window, hidden once renewed).
  const daysRemaining = contract.endDate ? daysUntilExpiry(new Date(`${contract.endDate}T00:00:00.000Z`)) : null;
  const showCountdown =
    !hasContinuation &&
    daysRemaining !== null &&
    daysRemaining <= document.milestones.renewalReviewDays &&
    (daysRemaining >= 0 || contract.isCurrent);

  const money = (value: string | number | null) =>
    value === null ? null : formatMoney(value, { currency: contract.currency });

  const salaried = contract.payBasis === "SALARIED";
  const dependsOnTime = contract.payBasis === "DAILY" ? "Depends on days worked" : "Depends on hours worked";

  const displayValues: Record<string, string | null> = {
    internal_reference: record?.internalReference ?? null,
    official_contract_number: contract.contractNumber,
    employment_model: model?.name ?? humanize(contract.contractType),
    employment_status: contract.isCurrent ? "Current" : humanize(contract.status),
    contract_action: humanize(contract.changeType),
    job_title: contract.jobTitle,
    position: position?.title ?? null,
    department: department?.name ?? null,
    start_date: formatDisplayDate(contract.startDate),
    end_date: contract.endDate ? formatDisplayDate(contract.endDate) : null,
    contract_duration: formatDuration(contract.startDate, contract.endDate),
    remaining_period: showCountdown && daysRemaining !== null ? formatRemaining(daysRemaining) : null,
    next_milestone: next ? `${next.label} · ${next.detail}` : null,
    renewal_status: hasContinuation ? "Renewed" : null,
    probation_end_date: contract.probationEndDate ? formatDisplayDate(contract.probationEndDate) : null,
    notice_period: contract.noticePeriodDays === null ? null : `${contract.noticePeriodDays} days`,
    fte: contract.fte,
    standard_hours: contract.standardHoursPerWeek,
    signed_date: contract.signedDate ? formatDisplayDate(contract.signedDate) : null,
    collection_status: contract.collectedAt ? formatDisplayDate(contract.collectedAt.slice(0, 10)) : null,
    document_reference: contract.documentReference,
    notes: contract.notes,
    base_salary:
      contract.baseSalary === ""
        ? "Not known yet"
        : salaried
          ? money(contract.baseSalary)
          : `${money(contract.baseSalary)} ${PAY_BASIS_PER[contract.payBasis]}`,
    allowances_monthly: money(compensation.monthlyRecurringAllowances),
    // A daily or hourly rate is not a month's pay: totals depend on time worked.
    total_remuneration: salaried ? money(compensation.monthlyGrossCompensation) : dependsOnTime,
    annual_remuneration: salaried ? money(compensation.annualGrossCompensation) : dependsOnTime,
    net_gratuity: contract.gratuityEligible ? money(compensation.estimatedNetGratuity) : null,
    gratuity_eligible: contract.gratuityEligible ? "Yes" : "No",
  };
  const conditionValues: Record<string, ConditionValues[string]> = {
    end_date: contract.endDate,
    probation_end_date: contract.probationEndDate,
    gratuity_eligible: contract.gratuityEligible,
    official_contract_number: contract.contractNumber,
    document_reference: contract.documentReference,
    employment_model: model?.code ?? null,
    employment_status: contract.status,
  };
  for (const field of configuration.customFields) {
    const stored = values.get(field.key) ?? null;
    displayValues[field.key] = formatCustomValue(field, stored, { references, currency: contract.currency });
    conditionValues[field.key] = conditionValueOf(field, stored);
  }

  const timelineHasBar = Boolean(contract.endDate && contract.endDate > contract.startDate);
  const widgets = new Set<string>(["allowances", "gratuity"]);
  if (timelineHasBar || milestones.length > 0) widgets.add("period_timeline");
  if (contract.leaveYears.length > 0) widgets.add("leave_entitlement");
  if (milestones.length > 0) widgets.add("milestones");

  const context: DisplayContext = {
    layout,
    catalog: configuration.catalog,
    recordKind: "CONTRACT",
    access,
    conditionValues,
    displayValues,
    widgetsWithContent: widgets,
    emptyFieldDisplay: document.emptyFieldDisplay,
    links: fileValueLinks(contract.employee.id, record?.id ?? null, configuration.customFields, values),
  };

  const valueClassNames: Record<string, string> = {};
  if (showCountdown && daysRemaining !== null) {
    valueClassNames.remaining_period = daysRemaining <= document.milestones.dueSoonDays ? "text-destructive" : "text-warning-foreground";
  }

  // Header chips, in configured order.
  const probation = resolveProbationStatus(contract.probationEndDate, undefined, contract.probationConfirmedOn !== null, probationWarningDays);
  const chips: HeaderChip[] = [];
  for (const key of layout.header.chips) {
    switch (key) {
      case "status":
        chips.push({ key, label: contract.isCurrent ? "Current" : humanize(contract.status), tone: contract.isCurrent ? "success" : "neutral" });
        break;
      case "classification":
        chips.push({ key, label: humanize(contract.contractType), tone: "neutral" });
        break;
      case "employment_model":
        if (model) chips.push({ key, label: model.name, tone: "neutral" });
        break;
      case "collection":
        chips.push({ key, label: contract.collectedAt ? "Collected" : "Not collected", tone: "neutral" });
        break;
      case "amended_after_collection":
        if (contract.amendedAfterCollection) chips.push({ key, label: "Amended after collection", tone: "danger" });
        break;
      case "probation":
        if (probation.label) chips.push({ key, label: probation.label, tone: probation.phase === "confirmed" ? "success" : probation.phase === "ended" ? "neutral" : "warning" });
        break;
      case "milestone":
        if (next && next.kind !== "PROBATION_END") {
          chips.push({
            key,
            label: `${next.label}: ${next.detail}`,
            tone: next.state === "OVERDUE" ? "danger" : next.state === "DUE_SOON" ? "warning" : "neutral",
          });
        }
        break;
      case "reference":
        if (record) chips.push({ key, label: record.internalReference, tone: "neutral" });
        break;
    }
  }

  const titleField = layout.header.titleField;
  const titleCandidate = titleField === "position" ? position?.title : titleField === "employment_model" ? model?.name : null;
  const titleFieldInfo = configuration.catalog.get(titleField);
  const title = titleCandidate && titleFieldInfo && canReadField(titleFieldInfo, access) ? titleCandidate : contract.jobTitle;

  return {
    configuration,
    model,
    layout,
    record: record
      ? { id: record.id, internalReference: record.internalReference, needsReview: record.needsReview, reviewReason: record.reviewReason }
      : null,
    sections: resolveOverviewSections(context),
    quickFacts: resolveQuickFacts(context),
    chips,
    title,
    milestones,
    next,
    valueClassNames,
    widgets,
  };
}
