/** Different stock items added as one list. Pure and client-safe. */
import type { ListColumn } from "@/src/lib/list-grid";

export const ITEM_LIST_COLUMNS: readonly ListColumn[] = [
  { key: "name", label: "Item", also: ["name", "description", "item name"], required: true },
  { key: "category", label: "Category", also: ["kind", "type"], required: true },
  { key: "unit", label: "Counted in", also: ["unit", "units", "uom"], required: true, hint: "Such as Each, Box or Ream." },
  { key: "openingQuantity", label: "In stock now", also: ["quantity", "qty", "in stock", "stock", "on hand", "balance"], number: true, hint: "Leave blank if there is none yet." },
  { key: "openingUnitCost", label: "Cost of each", also: ["cost", "price", "unit cost", "unit price"], number: true },
  { key: "location", label: "Where", also: ["location", "place", "store", "shelf"], hint: "Blank means your main store." },
  { key: "reorderAt", label: "Reorder at", also: ["reorder level", "minimum", "min", "reorder point"], number: true, more: true },
  { key: "brand", label: "Brand", also: ["make"], more: true },
  { key: "model", label: "Model", also: ["part number", "part no"], more: true },
  { key: "barcode", label: "Barcode", more: true },
  { key: "supplier", label: "Supplier", also: ["vendor"], more: true },
];
