import "server-only";

import { prisma } from "@/lib/prisma";
import { formatDisplayDate, formatMoney } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import type { ViewerAccess } from "@/src/modules/employment-config/lib/catalog";
import type { ConditionValues } from "@/src/modules/employment-config/lib/conditions";
import { conditionValueOf, type StoredValue } from "@/src/modules/employment-config/lib/field-values";
import { formatCustomValue, formatDuration, fileValueLinks } from "@/src/modules/employment-config/lib/format-value";
import { computeMilestones, nextMilestone } from "@/src/modules/employment-config/lib/milestones";
import {
  resolveOverviewSections,
  resolveQuickFacts,
  withUnplacedCustomFields,
} from "@/src/modules/employment-config/lib/resolve-display";
import {
  type HeaderChip,
  humanize,
  type RecordDisplay,
  resolveReferenceNames,
} from "@/src/modules/employment-config/data/get-contract-display";
import type { EmploymentFormSetup, ReferenceOption } from "@/src/modules/employment-config/data/get-employment-form-setup";
import { getFileNames, getReferenceOptions } from "@/src/modules/employment-config/data/get-employment-form-setup";
import {
  getEmploymentConfiguration,
  layoutFor,
  viewerAccessFor,
} from "@/src/modules/employment-config/data/load-employment-config";
import { loadRecordValues } from "@/src/modules/employment-config/services/employment-record-service";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

const isoOf = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : null);

export const CONCURRENT_STATUS_LABELS: Record<string, string> = {
  ACTIVE: "Active",
  ENDED: "Ended",
  CANCELLED: "Cancelled",
};

/** Status as shown: an active appointment not yet started is "Scheduled". */
export function concurrentStatusLabel(status: string | null, startDate: string | null, endDate: string | null, today: string): string {
  if (status === "ACTIVE") {
    if (startDate && startDate > today) return "Scheduled";
    if (endDate && endDate < today) return "Past expiration";
    return "Active";
  }
  return CONCURRENT_STATUS_LABELS[status ?? ""] ?? humanize(status ?? "Unknown");
}

export type ConcurrentAppointmentListItem = {
  id: string;
  internalReference: string;
  modelName: string;
  title: string;
  departmentName: string | null;
  startDate: string | null;
  endDate: string | null;
  status: string;
  statusLabel: string;
  substantiveTitle: string | null;
};

export async function listConcurrentAppointments(employeeId: string): Promise<ConcurrentAppointmentListItem[]> {
  const rows = await prisma.employmentRecord.findMany({
    where: { employeeId, contractId: null },
    orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
    select: {
      id: true,
      internalReference: true,
      title: true,
      status: true,
      startDate: true,
      endDate: true,
      employmentModel: { select: { name: true } },
      position: { select: { title: true } },
      department: { select: { name: true } },
      substantive: { select: { contract: { select: { jobTitle: true } } } },
    },
  });
  const today = todayIsoDate();
  return rows.map((row) => {
    const startDate = isoOf(row.startDate);
    const endDate = isoOf(row.endDate);
    return {
      id: row.id,
      internalReference: row.internalReference,
      modelName: row.employmentModel.name,
      title: row.position?.title ?? row.title ?? row.employmentModel.name,
      departmentName: row.department?.name ?? null,
      startDate,
      endDate,
      status: row.status ?? "ACTIVE",
      statusLabel: concurrentStatusLabel(row.status, startDate, endDate, today),
      substantiveTitle: row.substantive?.contract?.jobTitle ?? null,
    };
  });
}

export type ConcurrentAppointmentProfile = {
  id: string;
  employeeId: string;
  organizationId: string;
  internalReference: string;
  status: string;
  modelCode: string;
  modelName: string;
  title: string | null;
  positionId: string | null;
  positionTitle: string | null;
  departmentId: string | null;
  departmentName: string | null;
  startDate: string | null;
  endDate: string | null;
  remunerationBasis: string | null;
  allowanceAmount: string | null;
  currency: string;
  notes: string | null;
  substantive: { contractId: string; jobTitle: string; contractNumber: string | null } | null;
  employee: { id: string; firstName: string; lastName: string; employeeNumber: string };
  updatedAt: string;
};

export async function getConcurrentAppointment(employeeId: string, recordId: string): Promise<ConcurrentAppointmentProfile | null> {
  const row = await prisma.employmentRecord.findFirst({
    where: { id: recordId, employeeId, contractId: null },
    include: {
      employmentModel: { select: { code: true, name: true, recordKind: true } },
      position: { select: { title: true } },
      department: { select: { name: true } },
      substantive: { select: { contract: { select: { id: true, jobTitle: true, contractNumber: true } } } },
      employee: { select: { id: true, firstName: true, lastName: true, employeeNumber: true } },
    },
  });
  if (!row || row.employmentModel.recordKind !== "CONCURRENT") return null;
  return {
    id: row.id,
    employeeId: row.employeeId,
    organizationId: row.organizationId,
    internalReference: row.internalReference,
    status: row.status ?? "ACTIVE",
    modelCode: row.employmentModel.code,
    modelName: row.employmentModel.name,
    title: row.title,
    positionId: row.positionId,
    positionTitle: row.position?.title ?? row.title,
    departmentId: row.departmentId,
    departmentName: row.department?.name ?? null,
    startDate: isoOf(row.startDate),
    endDate: isoOf(row.endDate),
    remunerationBasis: row.remunerationBasis,
    allowanceAmount: row.allowanceAmount?.toString() ?? null,
    currency: row.currency ?? "TTD",
    notes: row.notes,
    substantive: row.substantive?.contract
      ? {
          contractId: row.substantive.contract.id,
          jobTitle: row.substantive.contract.jobTitle,
          contractNumber: row.substantive.contract.contractNumber,
        }
      : null,
    employee: row.employee,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Configured header / Quick Facts / overview for an acting appointment. */
export async function getConcurrentDisplay(
  appointment: ConcurrentAppointmentProfile,
  access: ViewerAccess,
): Promise<RecordDisplay> {
  const configuration = await getEmploymentConfiguration(appointment.organizationId);
  const document = configuration.document;
  const model = configuration.models.find((entry) => entry.code === appointment.modelCode) ?? null;
  const layout = withUnplacedCustomFields(
    layoutFor(document, model ?? { code: appointment.modelCode, recordKind: "CONCURRENT" }),
    configuration.catalog,
  );
  const values = await loadRecordValues(appointment.id, configuration.customFields);
  const references = await resolveReferenceNames(appointment.organizationId, values, configuration.customFields);
  const today = todayIsoDate();
  const isActive = appointment.status === "ACTIVE";
  const milestones = computeMilestones(
    {
      recordKind: "CONCURRENT",
      modelCode: appointment.modelCode,
      hasEndDate: true,
      legacyContractType: null,
      status: isActive ? "ACTIVE" : appointment.status,
      isCurrent: isActive,
      endDate: appointment.endDate,
      probationEndDate: null,
      hasContinuation: false,
    },
    document.milestones,
    today,
  );
  const next = nextMilestone(milestones, document.milestones);
  const statusLabel = concurrentStatusLabel(appointment.status, appointment.startDate, appointment.endDate, today);
  const expiry = milestones.find((milestone) => milestone.kind === "ACTING_EXPIRY");

  const displayValues: Record<string, string | null> = {
    internal_reference: appointment.internalReference,
    employment_model: appointment.modelName,
    employment_status: statusLabel,
    position: appointment.positionTitle,
    department: appointment.departmentName,
    substantive_position: appointment.substantive?.jobTitle ?? null,
    start_date: appointment.startDate ? formatDisplayDate(appointment.startDate) : null,
    end_date: appointment.endDate ? formatDisplayDate(appointment.endDate) : null,
    contract_duration: appointment.startDate ? formatDuration(appointment.startDate, appointment.endDate) : null,
    remaining_period: isActive && expiry && expiry.state !== "COMPLETED" ? expiry.detail : null,
    next_milestone: next ? `${next.label} · ${next.detail}` : null,
    remuneration_basis: appointment.remunerationBasis,
    acting_allowance: appointment.allowanceAmount ? formatMoney(appointment.allowanceAmount, { currency: appointment.currency }) : null,
    notes: appointment.notes,
  };
  const conditionValues: Record<string, ConditionValues[string]> = {
    position: appointment.positionId,
    department: appointment.departmentId,
    start_date: appointment.startDate,
    end_date: appointment.endDate,
    employment_model: appointment.modelCode,
    employment_status: appointment.status,
  };
  for (const field of configuration.customFields) {
    const stored = values.get(field.key) ?? null;
    displayValues[field.key] = formatCustomValue(field, stored, { references, currency: appointment.currency });
    conditionValues[field.key] = conditionValueOf(field, stored);
  }
  const widgets = new Set<string>();
  if (appointment.startDate && appointment.endDate && appointment.endDate > appointment.startDate) widgets.add("period_timeline");
  if (milestones.length) widgets.add("milestones");

  const context = {
    layout,
    catalog: configuration.catalog,
    recordKind: "CONCURRENT" as const,
    access,
    conditionValues,
    displayValues,
    widgetsWithContent: widgets,
    emptyFieldDisplay: document.emptyFieldDisplay,
    links: fileValueLinks(appointment.employeeId, appointment.id, configuration.customFields, values),
  };

  const chips: HeaderChip[] = [];
  for (const key of layout.header.chips) {
    if (key === "status") chips.push({ key, label: statusLabel, tone: statusLabel === "Active" ? "success" : statusLabel === "Past expiration" ? "warning" : "neutral" });
    else if (key === "employment_model") chips.push({ key, label: appointment.modelName, tone: "neutral" });
    else if (key === "reference") chips.push({ key, label: appointment.internalReference, tone: "neutral" });
    else if (key === "milestone" && next) {
      chips.push({
        key,
        label: `${next.label}: ${next.detail}`,
        tone: next.state === "OVERDUE" ? "danger" : next.state === "DUE_SOON" ? "warning" : "neutral",
      });
    }
  }
  const valueClassNames: Record<string, string> = {};
  if (expiry && (expiry.state === "DUE_SOON" || expiry.state === "OVERDUE")) {
    valueClassNames.remaining_period = expiry.state === "OVERDUE" ? "text-destructive" : "text-warning-foreground";
  }
  const title =
    layout.header.titleField === "employment_model"
      ? appointment.modelName
      : `${appointment.modelName}: ${appointment.positionTitle ?? appointment.title ?? "position not recorded"}`;

  return {
    configuration,
    model,
    layout,
    record: { id: appointment.id, internalReference: appointment.internalReference, needsReview: false, reviewReason: null },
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

export type ConcurrentFormSetup = {
  employment: EmploymentFormSetup;
  positions: ReferenceOption[];
  departments: ReferenceOption[];
  substantive: { jobTitle: string; contractNumber: string | null } | null;
  initial: {
    positionId: string;
    departmentId: string;
    startDate: string;
    endDate: string;
    remunerationBasis: string;
    actingAllowance: string;
    notes: string;
  };
};

/** Form setup for a new (recordId null) or existing acting appointment. */
export async function getConcurrentFormSetup(
  employeeId: string,
  appointment: ConcurrentAppointmentProfile | null,
): Promise<ConcurrentFormSetup | null> {
  const employee = await prisma.employee.findUnique({ where: { id: employeeId }, select: { organizationId: true } });
  if (!employee) return null;
  const organizationId = employee.organizationId;
  const [configuration, capabilities, positions, departments, substantive] = await Promise.all([
    getEmploymentConfiguration(organizationId),
    requireAuthenticatedCapabilities(),
    prisma.position.findMany({
      where: { department: { organizationId } },
      orderBy: { title: "asc" },
      select: { id: true, title: true, department: { select: { name: true } } },
      take: 2000,
    }),
    prisma.department.findMany({ where: { organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.employmentContract.findFirst({
      where: { employeeId, isCurrent: true },
      select: { jobTitle: true, contractNumber: true },
    }),
  ]);
  const document = configuration.document;
  const models = configuration.models.filter(
    (model) =>
      model.recordKind === "CONCURRENT" &&
      ((model.isActive && document.models[model.code]?.enabled === true) || model.code === appointment?.modelCode),
  );
  const values = appointment ? await loadRecordValues(appointment.id, configuration.customFields) : new Map<string, StoredValue>();
  const active = configuration.customFields.filter((field) => field.isActive);
  const [referenceOptions, fileNames] = await Promise.all([
    getReferenceOptions(organizationId, employeeId, active),
    getFileNames(values, active),
  ]);
  const initialModelCode = appointment?.modelCode ?? (models.some((model) => model.code === "ACTING") ? "ACTING" : models[0]?.code ?? "");
  return {
    employment: {
      models: models.map((model) => ({
        code: model.code,
        name: model.name,
        description: model.description,
        recordKind: model.recordKind,
        hasEndDate: model.hasEndDate,
        legacyContractType: model.legacyContractType,
      })),
      initialModelCode,
      freeClassificationCodes: [],
      identificationMode: "INTERNAL_ONLY",
      layouts: Object.fromEntries(models.map((model) => [model.code, layoutFor(document, model)])),
      fieldLabels: document.fieldLabels,
      customFields: active,
      initialValues: Object.fromEntries(values),
      access: viewerAccessFor(capabilities, employeeId),
      review: null,
      internalReference: appointment?.internalReference ?? null,
      referenceOptions,
      fileNames,
    },
    positions: positions.map((position) => ({ value: position.id, label: `${position.title} · ${position.department.name}` })),
    departments: departments.map((department) => ({ value: department.id, label: department.name })),
    substantive,
    initial: {
      positionId: appointment?.positionId ?? "",
      departmentId: appointment?.departmentId ?? "",
      startDate: appointment?.startDate ?? "",
      endDate: appointment?.endDate ?? "",
      remunerationBasis: appointment?.remunerationBasis ?? "",
      actingAllowance: appointment?.allowanceAmount ?? "",
      notes: appointment?.notes ?? "",
    },
  };
}
