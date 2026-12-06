/**
 * Synthetic sample values for the configuration preview. The preview never
 * reads or writes a real record: it renders these values through the same
 * resolver and components the record page uses.
 */
import type { FieldCatalog, ViewerAccess } from "./catalog";
import type { ConditionValues } from "./conditions";
import type { EmptyDisplay, ModelLayout } from "./config-document";
import { type DisplayContext, withUnplacedCustomFields } from "./resolve-display";
import type { RecordKind } from "./standard-fields";

const STANDARD_SAMPLES: Record<string, string> = {
  employee_name: "Alex Sample",
  internal_reference: "ER-000123",
  official_contract_number: "CON-2026-0042",
  employment_status: "Current",
  contract_action: "Renewal",
  job_title: "Senior Accountant",
  position: "Senior Accountant",
  department: "Finance",
  substantive_position: "Accountant II",
  start_date: "1 Jan 2026",
  end_date: "31 Dec 2027",
  contract_duration: "2 years",
  remaining_period: "75 days remaining",
  next_milestone: "Contract renewal review · 12 days remaining",
  renewal_status: "",
  probation_end_date: "30 Jun 2026",
  notice_period: "30 days",
  fte: "1",
  standard_hours: "40",
  signed_date: "15 Dec 2025",
  collection_status: "",
  document_reference: "HR/CON/2026/042",
  notes: "Sample notes for the preview.",
  base_salary: "TTD 18,500.00",
  allowances_monthly: "TTD 2,000.00",
  total_remuneration: "TTD 20,500.00",
  annual_remuneration: "TTD 246,000.00",
  net_gratuity: "TTD 61,050.00",
  gratuity_eligible: "Yes",
  remuneration_basis: "Difference between substantive salary and the acting post's minimum.",
  acting_allowance: "TTD 1,500.00",
};

function sampleFor(fieldType: string | null, key: string): string {
  switch (fieldType) {
    case "DATE":
      return "1 Mar 2026";
    case "DATETIME":
      return "1 Mar 2026, 09:00";
    case "BOOLEAN":
      return "Yes";
    case "INTEGER":
      return "3";
    case "DECIMAL":
      return "2.5";
    case "PERCENTAGE":
      return "12.5%";
    case "CURRENCY":
      return "TTD 1,000.00";
    case "URL":
      return "https://example.org/record";
    case "FILE":
    case "DOCUMENT_REF":
      return "appointment-letter.pdf";
    case "EMPLOYEE_REF":
      return "Jordan Example (#E0007)";
    case "POSITION_REF":
      return "Deputy Director";
    case "DEPARTMENT_REF":
      return "Corporate Services";
    case "LONG_TEXT":
      return "Sample longer text recorded for this field.";
    default:
      return `Sample ${key.replaceAll("_", " ")}`;
  }
}

/** Display context for the preview, built only from synthetic values. */
export function sampleDisplayContext(input: {
  layout: ModelLayout;
  catalog: FieldCatalog;
  recordKind: RecordKind;
  modelName: string;
  modelCode: string;
  access: ViewerAccess;
  emptyFieldDisplay: EmptyDisplay;
  /** Leave these fields empty (to preview empty display). */
  emptyFields?: ReadonlySet<string>;
}): DisplayContext {
  const displayValues: Record<string, string | null> = {};
  const conditionValues: Record<string, ConditionValues[string]> = {
    employment_model: input.modelCode,
    gratuity_eligible: true,
    end_date: input.recordKind === "CONCURRENT" || input.layout.capture.end_date?.visibility !== "HIDDEN" ? "2027-12-31" : null,
    probation_end_date: "2026-06-30",
  };
  for (const field of input.catalog.values()) {
    if (field.kind === "widget") continue;
    const value =
      field.key === "employment_model"
        ? input.modelName
        : field.source === "standard"
          ? (STANDARD_SAMPLES[field.key] ?? "")
          : sampleFor(field.valueType, field.key);
    displayValues[field.key] = input.emptyFields?.has(field.key) || value === "" ? null : value;
    if (field.source === "custom" && !input.emptyFields?.has(field.key)) {
      conditionValues[field.key] = field.valueType === "BOOLEAN" ? true : "SAMPLE";
    }
  }
  if (conditionValues.end_date === null) {
    displayValues.end_date = null;
    displayValues.contract_duration = null;
    displayValues.remaining_period = null;
  }
  return {
    layout: withUnplacedCustomFields(input.layout, input.catalog),
    catalog: input.catalog,
    recordKind: input.recordKind,
    access: input.access,
    conditionValues,
    displayValues,
    widgetsWithContent: new Set(["period_timeline", "allowances", "gratuity", "leave_entitlement", "milestones"]),
    emptyFieldDisplay: input.emptyFieldDisplay,
  };
}
