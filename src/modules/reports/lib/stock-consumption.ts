/**
 * Stock consumption groupings: by item, by who received it, and (since
 * issues record the machine and the department together) by machine,
 * department, equipment type, brand and colour. Pure, shared by the page,
 * the Excel download and the printout.
 */
import { brandKeyOf, equipmentTypeOf, NO_BRAND } from "@/src/modules/inventory/lib/issue-chain";

export const CONSUMPTION_BYS = ["item", "recipient", "asset", "department", "type", "brand", "colour"] as const;
export type ConsumptionBy = (typeof CONSUMPTION_BYS)[number];

export function parseConsumptionBy(v: string | null | undefined): ConsumptionBy {
  return (CONSUMPTION_BYS as readonly string[]).includes(v ?? "") ? (v as ConsumptionBy) : "item";
}

/** Most costly first, or most often first. */
export const CONSUMPTION_SORTS = ["cost", "often"] as const;
export type ConsumptionSort = (typeof CONSUMPTION_SORTS)[number];
export const CONSUMPTION_SORT_LABELS: Record<ConsumptionSort, string> = { cost: "Most costly", often: "Most often" };

export function parseConsumptionSort(v: string | null | undefined): ConsumptionSort | null {
  return (CONSUMPTION_SORTS as readonly string[]).includes(v ?? "") ? (v as ConsumptionSort) : null;
}

/** One row opened up: only what went to this person, machine or department, or only this item ("asset:<id>"). */
export type ConsumptionOnly = { by: ConsumptionBy; key: string };

export function parseConsumptionOnly(v: string | null | undefined): ConsumptionOnly | null {
  const at = (v ?? "").indexOf(":");
  if (at < 1) return null;
  const by = v!.slice(0, at);
  const key = v!.slice(at + 1, 200);
  return (CONSUMPTION_BYS as readonly string[]).includes(by) && key ? { by: by as ConsumptionBy, key } : null;
}

/** What a row opens: an item shows who used it, anything else shows the items it used. */
export function opensAs(by: ConsumptionBy): ConsumptionBy {
  return by === "item" ? "recipient" : "item";
}

/** Button text, column header and the "Grouped by" line for each view. */
export const CONSUMPTION_BY_LABELS: Record<ConsumptionBy, { button: string; header: string; grouped: string; detail: string }> = {
  item: { button: "By item", header: "Item", grouped: "Item", detail: "SKU" },
  recipient: { button: "By who received it", header: "Received by", grouped: "Who received it", detail: "Kind" },
  asset: { button: "By machine", header: "Machine", grouped: "Machine", detail: "Type and brand" },
  department: { button: "By department", header: "Department", grouped: "Department", detail: "" },
  type: { button: "By equipment type", header: "Equipment type", grouped: "Equipment type", detail: "" },
  brand: { button: "By brand", header: "Brand", grouped: "Brand", detail: "" },
  colour: { button: "By colour", header: "Colour", grouped: "Colour", detail: "" },
};

type Person = { id: string; firstName: string; lastName: string; preferredName: string | null; department?: { id: string; name: string } | null };

export type ConsumptionLine = {
  item: { id: string; name: string; sku: string };
  colour: string | null;
  recipientType: string | null;
  recipientText: string | null;
  recipientEmployee: Person | null;
  recipientDepartment: { id: string; name: string } | null;
  recipientLocation: { id: string; name: string } | null;
  recipientAsset: {
    id: string;
    assetNumber: string;
    manufacturer: string | null;
    modelName: string | null;
    assetType: string;
    categoryDefinitionId: string | null;
    categoryDefinition: { name: string } | null;
    responsibleDepartment: { id: string; name: string } | null;
  } | null;
};

const who = (e: Person) => `${e.preferredName?.trim() || e.firstName} ${e.lastName}`.trim();
const NOT_A_MACHINE = ["-", "Not for a machine", null] as const;

/**
 * The group a line belongs to: [key, label, detail]. Department falls back
 * to the person's or the machine's for issues recorded before the two were
 * kept together; nothing stored is changed.
 */
export function consumptionGroup<L extends ConsumptionLine>(
  by: ConsumptionBy,
  l: L,
  assetDetail: (a: NonNullable<L["recipientAsset"]>) => string,
): readonly [string, string, string | null] {
  const a = l.recipientAsset as NonNullable<L["recipientAsset"]> | null;
  switch (by) {
    case "item":
      return [l.item.id, l.item.name, l.item.sku];
    case "asset":
      return a ? [a.id, a.assetNumber, assetDetail(a)] : NOT_A_MACHINE;
    case "type": {
      if (!a) return NOT_A_MACHINE;
      const t = equipmentTypeOf({ categoryId: a.categoryDefinitionId, categoryName: a.categoryDefinition?.name ?? null, assetType: a.assetType });
      return [t.key, t.label, null];
    }
    case "brand": {
      if (!a) return NOT_A_MACHINE;
      const key = brandKeyOf(a.manufacturer);
      return key ? [key, a.manufacturer!.trim(), null] : [NO_BRAND, "No brand recorded", null];
    }
    case "department": {
      const d = l.recipientDepartment ?? l.recipientEmployee?.department ?? a?.responsibleDepartment ?? null;
      return d ? [d.id, d.name, null] : ["-", "No department", null];
    }
    case "colour":
      return l.colour ? [l.colour.toLowerCase(), l.colour, null] : ["-", "No colour recorded", null];
    case "recipient":
      if (l.recipientEmployee) return [`e:${l.recipientEmployee.id}`, who(l.recipientEmployee), "Person"];
      if (a) return [`a:${a.id}`, a.assetNumber, assetDetail(a)];
      if (l.recipientLocation) return [`l:${l.recipientLocation.id}`, l.recipientLocation.name, "Place"];
      if (l.recipientDepartment) return [`d:${l.recipientDepartment.id}`, l.recipientDepartment.name, "Department"];
      return [`t:${l.recipientText ?? ""}`, l.recipientText ?? "Not recorded", l.recipientType === "PROJECT" ? "Project or event" : "Other"];
  }
}
