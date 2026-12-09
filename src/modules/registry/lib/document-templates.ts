/**
 * Document templates (R4c, client-safe): placeholders and the fill function.
 * A template is plain text with {{placeholders}}; printing fills them from
 * the reference and the data linked to it. Unknown placeholders stay as typed
 * so a mistake is visible, never silently blank.
 */

export const TEMPLATE_PLACEHOLDERS = [
  { key: "organisation", label: "Organisation name" },
  { key: "organisation_legal_name", label: "Organisation legal name" },
  { key: "organisation_contact", label: "Organisation e-mail and phone" },
  { key: "reference", label: "Reference number" },
  { key: "type", label: "Reference type" },
  { key: "subject", label: "Subject" },
  { key: "description", label: "Description" },
  { key: "date", label: "Document date (the reference's date, else the day issued)" },
  { key: "issued_on", label: "Day the reference was issued" },
  { key: "today", label: "Today's date" },
  { key: "department", label: "Department" },
  { key: "officer", label: "Responsible officer" },
  { key: "requester", label: "Person who raised it" },
  { key: "requester_job_title", label: "Their job title" },
  { key: "requester_employee_number", label: "Their employee number" },
  { key: "decision_reference", label: "Decision reference" },
  { key: "authorised_by", label: "References that authorise it" },
  { key: "approved_amount", label: "Approved amount, with currency" },
  { key: "estimated_amount", label: "Estimated amount, with currency" },
  { key: "funding_source", label: "Funding source" },
  { key: "budget_reference", label: "Budget reference" },
  { key: "requisition_total", label: "Requisition total, with currency" },
  { key: "requisition_lines", label: "Requisition lines, one per line" },
  { key: "supplier", label: "Requisition supplier" },
  { key: "signatory", label: "Authorised signatory (final approver, else the responsible officer)" },
] as const;
export type TemplatePlaceholder = (typeof TEMPLATE_PLACEHOLDERS)[number]["key"];
export type TemplateValues = Partial<Record<TemplatePlaceholder, string | null>>;

const KEYS = new Set<string>(TEMPLATE_PLACEHOLDERS.map((row) => row.key));

export function isPlaceholder(value: unknown): value is TemplatePlaceholder {
  return typeof value === "string" && KEYS.has(value);
}

/** Placeholders the body uses, in order of first use. */
export function placeholdersIn(body: string): string[] {
  const found: string[] = [];
  for (const match of body.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g)) {
    if (!found.includes(match[1]!)) found.push(match[1]!);
  }
  return found;
}

export type FilledDocument = {
  text: string;
  /** Required placeholders with no value. */
  missing: TemplatePlaceholder[];
  /** Placeholders in the body that do not exist. */
  unknown: string[];
};

export function fillTemplate(body: string, values: TemplateValues, required: readonly string[] = []): FilledDocument {
  const unknown: string[] = [];
  const text = body.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (whole, key: string) => {
    if (!isPlaceholder(key)) {
      if (!unknown.includes(key)) unknown.push(key);
      return whole;
    }
    return values[key]?.trim() || "";
  });
  const missing = required.filter(isPlaceholder).filter((key) => !values[key]?.trim());
  return { text, missing, unknown };
}

/** A starting body for a new template. */
export const SAMPLE_TEMPLATE = `{{organisation}}

Our reference: {{reference}}
Date: {{date}}

MEMORANDUM

To: 
From: {{officer}}, {{department}}
Subject: {{subject}}

{{description}}

Approved amount: {{approved_amount}}
Authorised by: {{authorised_by}}


______________________________
{{signatory}}`;
