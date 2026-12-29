/** Different assets entered as one list. Pure and client-safe; see services/asset-list.ts. */
import type { ListColumn } from "@/src/lib/list-grid";

export const ASSET_LIST_COLUMNS: readonly ListColumn[] = [
  { key: "kind", label: "Kind", also: ["category", "type", "what it is"], required: true, hint: "One of your categories, such as Laptops or Chairs." },
  { key: "manufacturer", label: "Make", also: ["brand", "manufacturer"] },
  { key: "modelName", label: "Model", also: ["model name", "description", "item"] },
  { key: "serialNumber", label: "Serial number", also: ["serial", "serial no", "s n"] },
  { key: "quantity", label: "How many", also: ["quantity", "qty", "number"], number: true, hint: "Blank means one. Use it for things with no serial number, such as chairs." },
  { key: "purchaseCost", label: "Cost of each", also: ["cost", "price", "unit cost", "unit price", "purchase cost"], number: true },
  { key: "location", label: "Place", also: ["location", "room", "where"] },
  { key: "assetTag", label: "Asset tag", also: ["tag", "tag number", "asset no"], more: true },
  { key: "supplierName", label: "Supplier", also: ["vendor", "bought from"], more: true },
  { key: "purchaseDate", label: "Date bought", also: ["purchase date", "date purchased"], more: true, hint: "DD/MM/YYYY or YYYY-MM-DD." },
  { key: "warrantyEndsOn", label: "Warranty end", also: ["warranty", "warranty ends", "warranty until"], more: true, hint: "DD/MM/YYYY or YYYY-MM-DD." },
  { key: "department", label: "Department", also: ["responsible department"], more: true },
  { key: "condition", label: "Condition", more: true, hint: "Blank means new." },
];
