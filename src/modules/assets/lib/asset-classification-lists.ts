/**
 * Asset classification lists (enterprise phase C): how an asset is used, how
 * it moves and how it is held. Each organisation keeps its own values; these
 * are the kinds and the suggested starter values. Client-safe.
 */

export const CLASSIFICATION_KINDS = ["USAGE", "MOBILITY", "OWNERSHIP"] as const;
export type ClassificationKind = (typeof CLASSIFICATION_KINDS)[number];

export const CLASSIFICATION_KIND_LABELS: Record<ClassificationKind, string> = {
  USAGE: "Usage",
  MOBILITY: "Mobility",
  OWNERSHIP: "Ownership",
};

export const CLASSIFICATION_KIND_HELP: Record<ClassificationKind, string> = {
  USAGE: "How the asset is used: issued to one person, shared, a fixed workstation, and so on.",
  MOBILITY: "Whether it stays put or moves: installed, portable, travels off-site, vehicle.",
  OWNERSHIP: "How the organisation holds it: owned, leased, rented, donated or borrowed.",
};

/** The asset column for each kind (one place, so forms and loaders agree). */
export const CLASSIFICATION_ASSET_FIELD: Record<ClassificationKind, "usageClassificationId" | "mobilityClassificationId" | "ownershipClassificationId"> = {
  USAGE: "usageClassificationId",
  MOBILITY: "mobilityClassificationId",
  OWNERSHIP: "ownershipClassificationId",
};

/** The category default column for each kind. */
export const CLASSIFICATION_DEFAULT_FIELD: Record<
  ClassificationKind,
  "defaultUsageClassificationId" | "defaultMobilityClassificationId" | "defaultOwnershipClassificationId"
> = {
  USAGE: "defaultUsageClassificationId",
  MOBILITY: "defaultMobilityClassificationId",
  OWNERSHIP: "defaultOwnershipClassificationId",
};

export function isClassificationKind(value: string): value is ClassificationKind {
  return (CLASSIFICATION_KINDS as readonly string[]).includes(value);
}

/** Same rule as the database check. */
export const CLASSIFICATION_CODE_PATTERN = /^[A-Z][A-Z0-9_]{1,39}$/;

/** A code from a label: "Shared / pooled" → "SHARED_POOLED". */
export function classificationCodeFromLabel(label: string): string {
  const code = label
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return /^[A-Z]/.test(code) ? code : `C_${code}`.slice(0, 40);
}

export type StarterClassification = { kind: ClassificationKind; code: string; label: string; description: string };

export const STARTER_CLASSIFICATIONS: readonly StarterClassification[] = [
  { kind: "USAGE", code: "PERSONAL_ISSUE", label: "Personal issue", description: "Issued to one person, who looks after it." },
  { kind: "USAGE", code: "SHARED", label: "Shared", description: "Used by several people; held by a location or department." },
  { kind: "USAGE", code: "WORKSTATION", label: "Workstation", description: "Set up at a desk or room for whoever works there." },
  { kind: "USAGE", code: "DEPARTMENTAL", label: "Departmental equipment", description: "Belongs to a department's work rather than a person." },
  { kind: "USAGE", code: "LOAN_POOL", label: "Loan pool", description: "Lent out for a period and returned." },
  { kind: "USAGE", code: "INFRASTRUCTURE", label: "Infrastructure", description: "Network, power, plant or building equipment." },
  { kind: "MOBILITY", code: "FIXED", label: "Fixed / installed", description: "Mounted or installed; should never move." },
  { kind: "MOBILITY", code: "PORTABLE", label: "Portable", description: "Can be carried between rooms or buildings." },
  { kind: "MOBILITY", code: "TRAVELS", label: "Travels off-site", description: "Routinely taken home or on the road." },
  { kind: "MOBILITY", code: "VEHICLE", label: "Vehicle", description: "A vehicle or something that moves under its own power." },
  { kind: "OWNERSHIP", code: "OWNED", label: "Owned", description: "Bought by the organisation." },
  { kind: "OWNERSHIP", code: "LEASED", label: "Leased", description: "Leased under an agreement." },
  { kind: "OWNERSHIP", code: "RENTED", label: "Rented", description: "Rented short-term." },
  { kind: "OWNERSHIP", code: "DONATED", label: "Donated", description: "Given to the organisation." },
  { kind: "OWNERSHIP", code: "BORROWED", label: "Borrowed", description: "Belongs to someone else and must go back." },
];

export type ClassificationOption = {
  id: string;
  kind: ClassificationKind;
  code: string;
  label: string;
  description: string | null;
  isActive: boolean;
  sortOrder: number;
};

/**
 * The options a select offers for one kind: active values in order, plus the
 * value already chosen even if it has since been retired (so saving the form
 * never silently drops it).
 */
export function classificationChoices(
  options: readonly ClassificationOption[],
  kind: ClassificationKind,
  currentId: string | null | undefined,
): ClassificationOption[] {
  return options
    .filter((option) => option.kind === kind && (option.isActive || option.id === currentId))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label));
}

/** Which starter values an organisation does not have yet (by kind and code). */
export function missingStarterClassifications(
  existing: ReadonlyArray<{ kind: string; code: string }>,
): StarterClassification[] {
  const have = new Set(existing.map((row) => `${row.kind}:${row.code}`));
  return STARTER_CLASSIFICATIONS.filter((row) => !have.has(`${row.kind}:${row.code}`));
}
