/**
 * Starter field templates (enterprise phase B): common details for common
 * kinds of asset, added to a category as ordinary field definitions that the
 * administrator can then rename, retire or extend. Templates are data, not
 * code paths: nothing reads a template after it has been applied.
 *
 * No template asks for secrets (licence keys, passwords, PINs).
 * Client-safe.
 */
import type { AssetFieldType, FieldEntryLevel } from "@/src/modules/assets/lib/asset-fields";

export type TemplateField = {
  key: string;
  label: string;
  fieldType: AssetFieldType;
  entryLevel: FieldEntryLevel;
  unit?: string;
  options?: string[];
  helpText?: string;
};

export type AssetFieldTemplate = {
  code: string;
  name: string;
  fields: TemplateField[];
};

export const ASSET_FIELD_TEMPLATES: readonly AssetFieldTemplate[] = [
  {
    code: "COMPUTER",
    name: "Laptop or desktop computer",
    fields: [
      { key: "processor", label: "Processor", fieldType: "TEXT", entryLevel: "STANDARD", helpText: "e.g. Intel Core i5-1345U" },
      { key: "memory_gb", label: "Memory", fieldType: "NUMBER", entryLevel: "STANDARD", unit: "GB" },
      { key: "storage_gb", label: "Storage", fieldType: "NUMBER", entryLevel: "STANDARD", unit: "GB" },
      { key: "operating_system", label: "Operating system", fieldType: "TEXT", entryLevel: "STANDARD", helpText: "e.g. Windows 11 Pro" },
      { key: "storage_type", label: "Storage type", fieldType: "SELECT", entryLevel: "ADVANCED", options: ["SSD", "Hard disk", "Hybrid"] },
      { key: "screen_size_in", label: "Screen size", fieldType: "NUMBER", entryLevel: "ADVANCED", unit: "in" },
      { key: "mac_address", label: "Network (MAC) address", fieldType: "TEXT", entryLevel: "ADVANCED" },
    ],
  },
  {
    code: "MOBILE",
    name: "Mobile phone or tablet",
    fields: [
      { key: "imei", label: "IMEI", fieldType: "TEXT", entryLevel: "STANDARD", helpText: "Dial *#06# to show it." },
      { key: "phone_number", label: "Phone number", fieldType: "TEXT", entryLevel: "STANDARD" },
      { key: "carrier", label: "Carrier", fieldType: "TEXT", entryLevel: "ADVANCED" },
      { key: "storage_gb", label: "Storage", fieldType: "NUMBER", entryLevel: "ADVANCED", unit: "GB" },
      { key: "operating_system", label: "Operating system", fieldType: "TEXT", entryLevel: "ADVANCED" },
    ],
  },
  {
    code: "PRINTER",
    name: "Printer or copier",
    fields: [
      { key: "print_technology", label: "Print technology", fieldType: "SELECT", entryLevel: "STANDARD", options: ["Laser", "Inkjet", "Thermal", "Other"] },
      { key: "prints_colour", label: "Prints in colour", fieldType: "BOOLEAN", entryLevel: "STANDARD" },
      { key: "consumable_model", label: "Toner or ink model", fieldType: "TEXT", entryLevel: "ADVANCED" },
      { key: "ip_address", label: "Network address", fieldType: "TEXT", entryLevel: "ADVANCED" },
    ],
  },
  {
    code: "AIR_CONDITIONING",
    name: "Air conditioning unit",
    fields: [
      { key: "capacity_btu", label: "Capacity", fieldType: "NUMBER", entryLevel: "STANDARD", unit: "BTU" },
      { key: "unit_type", label: "Unit type", fieldType: "SELECT", entryLevel: "STANDARD", options: ["Split", "Window", "Ducted", "Cassette", "Portable"] },
      { key: "refrigerant", label: "Refrigerant", fieldType: "TEXT", entryLevel: "ADVANCED", helpText: "e.g. R-410A" },
      { key: "service_interval_months", label: "Service interval", fieldType: "NUMBER", entryLevel: "ADVANCED", unit: "months" },
    ],
  },
  {
    code: "VEHICLE",
    name: "Vehicle",
    fields: [
      { key: "registration_number", label: "Registration number", fieldType: "TEXT", entryLevel: "STANDARD" },
      { key: "vin", label: "Chassis number (VIN)", fieldType: "TEXT", entryLevel: "STANDARD" },
      { key: "year_of_manufacture", label: "Year of manufacture", fieldType: "NUMBER", entryLevel: "STANDARD" },
      { key: "fuel_type", label: "Fuel", fieldType: "SELECT", entryLevel: "ADVANCED", options: ["Petrol", "Diesel", "CNG", "Hybrid", "Electric"] },
      { key: "odometer_km", label: "Odometer when recorded", fieldType: "NUMBER", entryLevel: "ADVANCED", unit: "km" },
      { key: "insurance_expires_on", label: "Insurance expires", fieldType: "DATE", entryLevel: "ADVANCED" },
      { key: "inspection_due_on", label: "Inspection due", fieldType: "DATE", entryLevel: "ADVANCED" },
    ],
  },
  {
    code: "FURNITURE",
    name: "Furniture",
    fields: [
      { key: "material", label: "Material", fieldType: "TEXT", entryLevel: "ADVANCED" },
      { key: "colour", label: "Colour", fieldType: "TEXT", entryLevel: "ADVANCED" },
      { key: "dimensions", label: "Dimensions", fieldType: "TEXT", entryLevel: "ADVANCED", helpText: "Width × depth × height, e.g. 160 × 80 × 75 cm" },
    ],
  },
  {
    code: "SOFTWARE_LICENCE",
    name: "Software licence or subscription",
    fields: [
      { key: "licence_type", label: "Licence type", fieldType: "SELECT", entryLevel: "STANDARD", options: ["Subscription", "Perpetual"] },
      { key: "seats", label: "Seats", fieldType: "NUMBER", entryLevel: "STANDARD" },
      { key: "renewal_date", label: "Renewal date", fieldType: "DATE", entryLevel: "STANDARD" },
      {
        key: "vendor_account",
        label: "Vendor account or contract number",
        fieldType: "TEXT",
        entryLevel: "ADVANCED",
        helpText: "Never record licence keys or passwords here.",
      },
    ],
  },
];

export function findFieldTemplate(code: string): AssetFieldTemplate | null {
  return ASSET_FIELD_TEMPLATES.find((template) => template.code === code) ?? null;
}

/**
 * The template fields a category does not have yet. A key the category
 * already uses (its own, even retired, or an active inherited one) is
 * skipped, so applying a template never changes or duplicates a field.
 */
export function templateFieldsToAdd(
  template: AssetFieldTemplate,
  ownKeys: Iterable<string>,
  inheritedActiveKeys: Iterable<string>,
): TemplateField[] {
  const taken = new Set([...ownKeys, ...inheritedActiveKeys]);
  return template.fields.filter((field) => !taken.has(field.key));
}
