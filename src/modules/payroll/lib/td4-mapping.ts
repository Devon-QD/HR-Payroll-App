/**
 * Which TD4 field each pay item is reported in. Client-safe, no Prisma.
 *
 * Posted payslips keep each earning line as a name and an amount, so the
 * mapping is by pay item name, chosen by a person under Payroll → Settings →
 * TD4 pay items (organisation setting `payroll.td4_mapping`). Until someone
 * confirms an item, a default keeps the TD4 exactly as before: base salary
 * and other pay are Remuneration, contract allowances are Other Allowance,
 * anything named "travel…" is Travel Allowance.
 */

import { EXPENSE_REIMBURSEMENT_PREFIX } from "@/src/modules/payroll/lib/td4";

export const TD4_MAPPING_SETTING_CODE = "payroll.td4_mapping";

export const TD4_EARNING_FIELDS = [
  "remuneration",
  "commission",
  "allowanceIt76",
  "travelAllowance",
  "otherAllowance",
  "previousIncome",
  "notReported",
] as const;
export type Td4EarningField = (typeof TD4_EARNING_FIELDS)[number];

export const TD4_EARNING_FIELD_INFO: Record<Td4EarningField, { label: string; hint: string }> = {
  remuneration: { label: "Remuneration", hint: "Salary, wages, overtime, bonuses and other pay for this year." },
  commission: { label: "Commission", hint: "Commission earned." },
  allowanceIt76: { label: "Allowance (IT 76)", hint: "Taxable allowances reported on the IT 76." },
  travelAllowance: { label: "Travel allowance", hint: "Travelling allowance (before any dispensation)." },
  otherAllowance: { label: "Other allowance", hint: "Other allowances: phone, housing, duty, entertainment and similar." },
  previousIncome: { label: "Previous years' income", hint: "Pay for an earlier year paid this year (back pay, arrears)." },
  notReported: { label: "Not on the TD4", hint: "Not income: expense reimbursements and similar." },
};

/** Pay items whose TD4 field can't be changed. */
export const LOCKED_TD4_ITEMS: Record<string, Td4EarningField> = {
  "Base salary": "remuneration",
  "Expense reimbursement": "notReported",
  // Unpaid leave taken off before tax lowers the pay reported.
  "Unpaid leave": "remuneration",
  "NIS benefit taken off": "remuneration",
};

export type Td4Mapping = { items: Record<string, Td4EarningField> };

const BASE_SALARY = /^base salary\b/i;

/** The pay item a payslip line belongs to: one "Base salary" for every job title, one "Expense reimbursement" for every claim. */
export function td4ItemName(label: string, code?: string | null): string {
  // Pay engine: a coded line says what it is, whatever its label.
  if (code === "BASE_SALARY") return "Base salary";
  if (code === "EXPENSE_REIMBURSEMENT") return "Expense reimbursement";
  const name = label.trim().replace(/\s+/g, " ");
  if (/^NIS benefit for /i.test(name)) return "NIS benefit taken off";
  if (code === "UNPAID_LEAVE" || /^unpaid leave — /i.test(name) || / at reduced pay$/i.test(name)) return "Unpaid leave";
  if (BASE_SALARY.test(name)) return "Base salary";
  if (name.toLowerCase().startsWith(EXPENSE_REIMBURSEMENT_PREFIX)) return "Expense reimbursement";
  // Back pay taxed when paid: one item each, whatever month it is for.
  if (/^back pay for /i.test(name)) {
    if (/, not taxed$/i.test(name)) return "Back pay, not taxed";
    return /\(earlier year\)$/i.test(name) ? "Back pay for an earlier year" : "Back pay";
  }
  return name;
}

/** Field used until someone confirms the item; matches the TD4 before pay item settings existed. */
export function defaultTd4Field(itemName: string, allowanceCategoryNames: ReadonlySet<string>): Td4EarningField {
  const locked = LOCKED_TD4_ITEMS[itemName];
  if (locked) return locked;
  if (itemName === "Back pay for an earlier year") return "previousIncome";
  if (itemName === "Back pay, not taxed") return "otherAllowance";
  if (/travel/i.test(itemName)) return "travelAllowance";
  if (allowanceCategoryNames.has(itemName.toLowerCase())) return "otherAllowance";
  return "remuneration";
}

function isEarningField(value: unknown): value is Td4EarningField {
  return typeof value === "string" && (TD4_EARNING_FIELDS as readonly string[]).includes(value);
}

export function parseTd4Mapping(value: unknown): Td4Mapping {
  const items: Record<string, Td4EarningField> = {};
  const raw = value && typeof value === "object" ? (value as { items?: unknown }).items : null;
  if (raw && typeof raw === "object") {
    for (const [name, field] of Object.entries(raw as Record<string, unknown>)) {
      const key = td4ItemName(name);
      if (key && isEarningField(field) && !LOCKED_TD4_ITEMS[key]) items[key] = field;
    }
  }
  return { items };
}

export type Td4FieldResolver = (label: string, code?: string | null) => Td4EarningField;

/** Field for a payslip line: the saved choice, otherwise the default. */
export function td4FieldResolver(mapping: Td4Mapping, allowanceCategoryNames: Iterable<string>): Td4FieldResolver {
  const categories = new Set([...allowanceCategoryNames].map((name) => name.trim().replace(/\s+/g, " ").toLowerCase()));
  return (label, code) => {
    const item = td4ItemName(label, code);
    return LOCKED_TD4_ITEMS[item] ?? mapping.items[item] ?? defaultTd4Field(item, categories);
  };
}

/** Item names that still use the default (nobody has confirmed them). */
export function unconfirmedTd4Items(itemNames: Iterable<string>, mapping: Td4Mapping): string[] {
  const names = new Set([...itemNames].map((name) => td4ItemName(name)));
  return [...names].filter((name) => !LOCKED_TD4_ITEMS[name] && !mapping.items[name]).sort((a, b) => a.localeCompare(b));
}

/** Mapping from the settings form: one `item:<name>` field per pay item. */
export function td4MappingFromForm(entries: Record<string, FormDataEntryValue>): Td4Mapping {
  const items: Record<string, Td4EarningField> = {};
  for (const [key, value] of Object.entries(entries)) {
    if (!key.startsWith("item:")) continue;
    const name = td4ItemName(key.slice(5));
    if (name && !LOCKED_TD4_ITEMS[name] && isEarningField(value)) items[name] = value;
  }
  return { items };
}
