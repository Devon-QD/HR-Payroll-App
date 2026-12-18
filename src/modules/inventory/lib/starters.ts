/** Offered once, on an empty setup. Everything stays editable and removable. */
export const STARTER_CATEGORIES: { name: string; children: string[] }[] = [
  { name: "Printer supplies", children: ["Toner", "Ink", "Drums and imaging units"] },
  { name: "Paper", children: ["Copy paper", "Envelopes", "Labels"] },
  { name: "Stationery", children: ["Pens and markers", "Files and folders", "Notebooks and pads"] },
  { name: "Cleaning and hygiene", children: ["Cleaning products", "Paper towels and tissue", "Soap and sanitiser"] },
  { name: "IT accessories", children: ["Cables and adapters", "Keyboards and mice", "Batteries"] },
  { name: "Pantry", children: ["Beverages", "Cups and cutlery"] },
  { name: "Safety and first aid", children: [] },
];

export const STARTER_UNITS: { code: string; name: string; plural: string; allowsFraction?: boolean }[] = [
  { code: "EA", name: "Each", plural: "Each" },
  { code: "BOX", name: "Box", plural: "Boxes" },
  { code: "PK", name: "Pack", plural: "Packs" },
  { code: "REAM", name: "Ream", plural: "Reams" },
  { code: "CTN", name: "Carton", plural: "Cartons" },
  { code: "ROLL", name: "Roll", plural: "Rolls" },
  { code: "BTL", name: "Bottle", plural: "Bottles" },
  { code: "PR", name: "Pair", plural: "Pairs" },
  { code: "SET", name: "Set", plural: "Sets" },
  { code: "L", name: "Litre", plural: "Litres", allowsFraction: true },
  { code: "KG", name: "Kilogram", plural: "Kilograms", allowsFraction: true },
  { code: "M", name: "Metre", plural: "Metres", allowsFraction: true },
];

export const FIELD_TYPES = ["TEXT", "NUMBER", "DATE", "SELECT", "BOOLEAN"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  TEXT: "Text",
  NUMBER: "Number",
  DATE: "Date",
  SELECT: "Choice from a list",
  BOOLEAN: "Yes / no",
};

/** "Page yield" → "page_yield". */
export function fieldKey(label: string): string {
  return label
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
}

/** Checks a custom field value; returns the stored value or an error. */
export function parseFieldValue(
  field: { label: string; fieldType: string; required: boolean; options: string[] },
  raw: string | null,
): { ok: true; value: string | number | boolean | null } | { ok: false; message: string } {
  const v = raw?.trim() ?? "";
  if (field.fieldType === "BOOLEAN") return { ok: true, value: v === "on" || v === "true" };
  if (!v) return field.required ? { ok: false, message: `Enter ${field.label.toLowerCase()}.` } : { ok: true, value: null };
  if (field.fieldType === "NUMBER") {
    const n = Number(v.replace(/,/g, ""));
    return Number.isFinite(n) ? { ok: true, value: n } : { ok: false, message: `${field.label} must be a number.` };
  }
  if (field.fieldType === "DATE") return /^\d{4}-\d{2}-\d{2}$/.test(v) ? { ok: true, value: v } : { ok: false, message: `${field.label} must be a date.` };
  if (field.fieldType === "SELECT") return field.options.includes(v) ? { ok: true, value: v } : { ok: false, message: `Choose one of the ${field.label.toLowerCase()} options.` };
  return v.length <= 500 ? { ok: true, value: v } : { ok: false, message: `${field.label} is too long.` };
}
