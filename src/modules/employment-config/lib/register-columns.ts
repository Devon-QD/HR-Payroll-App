/**
 * Register columns. A column is either a composite "register" column (the
 * existing cells, kept exactly as they render today) or any eligible
 * standard / custom field from the catalogue.
 */
import { canReadField, type FieldCatalog, surfaceAllowed, type ViewerAccess } from "./catalog";
import type { RegisterColumn, RegisterView } from "./config-document";
import type { AccessLevel } from "./standard-fields";

export type CompositeColumn = {
  key: string;
  label: string;
  description: string;
  access: AccessLevel;
  sortable: boolean;
};

export const COMPOSITE_COLUMNS: readonly CompositeColumn[] = [
  { key: "employee_with_position", label: "Employee", description: "Name, employee number and position (existing cell).", access: "ALL", sortable: true },
  { key: "officer_with_office", label: "Officer", description: "Name and office held.", access: "ALL", sortable: true },
  { key: "contract_reference", label: "Contract", description: "Contract number and classification (existing cell).", access: "ALL", sortable: true },
  { key: "record_reference", label: "Reference", description: "Official contract number, or the internal reference when there is none.", access: "ALL", sortable: true },
  { key: "end_date_with_probation", label: "End date", description: "End date with probation date beneath (existing cell).", access: "ALL", sortable: true },
  { key: "nearing_end", label: "Nearing end", description: "Existing contract / probation badges.", access: "ALL", sortable: false },
  { key: "personnel_or_establishment", label: "Personnel / establishment", description: "Personnel file reference, else establishment reference.", access: "ALL", sortable: true },
];

export const COMPOSITE_BY_KEY: ReadonlyMap<string, CompositeColumn> = new Map(
  COMPOSITE_COLUMNS.map((column) => [column.key, column]),
);

export type RegisterColumnOption = {
  key: string;
  label: string;
  group: "Register" | "Standard" | "Custom";
  access: AccessLevel;
};

export function registerColumnOptions(catalog: FieldCatalog): RegisterColumnOption[] {
  const options: RegisterColumnOption[] = COMPOSITE_COLUMNS.map((column) => ({
    key: column.key,
    label: column.label,
    group: "Register",
    access: column.access,
  }));
  for (const field of catalog.values()) {
    if (!surfaceAllowed(field, "register")) continue;
    options.push({
      key: field.key,
      label: field.label,
      group: field.source === "custom" ? "Custom" : "Standard",
      access: field.access,
    });
  }
  return options;
}

export function isKnownRegisterColumn(key: string, catalog: FieldCatalog): boolean {
  if (COMPOSITE_BY_KEY.has(key)) return true;
  const field = catalog.get(key);
  return Boolean(field && surfaceAllowed(field, "register"));
}

export type ResolvedRegisterColumn = RegisterColumn & {
  header: string;
  composite: boolean;
  sortable: boolean;
};

/**
 * Columns a viewer may see in a view. Restricted columns are dropped (not
 * blanked) so a view can never be used to reach restricted data.
 */
export function resolveRegisterColumns(
  view: RegisterView,
  catalog: FieldCatalog,
  access: ViewerAccess,
): ResolvedRegisterColumn[] {
  const out: ResolvedRegisterColumn[] = [];
  for (const column of view.columns) {
    const composite = COMPOSITE_BY_KEY.get(column.field);
    if (composite) {
      if (!canReadField(composite, access)) continue;
      out.push({ ...column, header: column.label ?? composite.label, composite: true, sortable: composite.sortable });
      continue;
    }
    const field = catalog.get(column.field);
    if (!field || !surfaceAllowed(field, "register") || !canReadField(field, access)) continue;
    out.push({ ...column, header: column.label ?? field.label, composite: false, sortable: true });
  }
  return out;
}
