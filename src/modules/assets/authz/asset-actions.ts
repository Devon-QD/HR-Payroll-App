/**
 * Asset actions a grant can give (asset platform slice 1a).
 *
 * The full catalogue from the platform design is listed so grants written now
 * stay valid as later slices switch features on; `ENFORCED_ASSET_ACTIONS` are
 * the ones today's screens and actions actually check.
 */
export const ASSET_ACTIONS = [
  "view",
  "register",
  "edit",
  "edit_technical",
  "assign",
  "transfer",
  "receive",
  "manage_workstations",
  "authorise_offsite",
  "verify",
  "maintain",
  "view_cost",
  "edit_financial",
  "manage_depreciation",
  "recommend_replacement",
  "recommend_disposal",
  "approve_disposal",
  "report",
  "export",
  "manage_documents",
  "configure_categories",
  "manage_permissions",
  "manage_locations",
  "run_relocation",
] as const;

export type AssetAction = (typeof ASSET_ACTIONS)[number];

const ACTION_SET = new Set<string>(ASSET_ACTIONS);

export function isAssetAction(value: string): value is AssetAction {
  return ACTION_SET.has(value);
}

/**
 * Actions a scoped grant opens today, with what each one does. The
 * asset reports and receiving several at once still go through role
 * permissions; later slices move them onto grants.
 */
export const ENFORCED_ASSET_ACTIONS: Readonly<Partial<Record<AssetAction, string>>> = {
  view: "See assets in the register, search, scan lookups, labels and holder pages",
  register: "Add new assets, and approve ones a colleague added",
  edit: "Edit asset details and pair or unpair kit items",
  assign: "Issue, return and assign assets from the pool",
  transfer: "Transfer an asset from one holder to another",
  maintain: "Send assets for repair, record them back and record servicing (included in edit)",
  view_cost: "See purchase cost",
  edit_financial: "Enter and change purchase cost",
  approve_disposal: "Retire, or mark assets lost or stolen",
  export: "Export the register to Excel",
  manage_documents: "Upload and remove asset documents",
};

/** Short names for the list of access given. */
const ACTION_NAMES: Readonly<Partial<Record<AssetAction, string>>> = {
  view: "see",
  register: "add",
  edit: "edit",
  assign: "give out and take back",
  transfer: "move between people",
  maintain: "repair and service",
  view_cost: "see cost",
  edit_financial: "change cost",
  approve_disposal: "retire",
  export: "export",
  manage_documents: "manage documents",
};

export function describeAssetActions(actions: readonly string[]): string {
  const text = actions.map((action) => (isAssetAction(action) && ACTION_NAMES[action]) || action.replaceAll("_", " ")).join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Read-only actions; everything else changes data. */
export const READ_ONLY_ASSET_ACTIONS: ReadonlySet<AssetAction> = new Set([
  "view",
  "view_cost",
  "report",
  "export",
]);

/**
 * What the existing role permissions mean as grants. `assets.manage` has
 * always been everything, organisation-wide; `assets.view` has always been
 * the register, reports, export and cost, organisation-wide. Deriving these
 * at runtime (instead of copying them into rows) keeps the role catalogue the
 * single source of truth and means nobody's access changes on upgrade.
 */
export const LEGACY_PERMISSION_ACTIONS: Readonly<Record<string, readonly AssetAction[]>> = {
  "assets.manage": ASSET_ACTIONS,
  "assets.view": ["view", "view_cost", "report", "export"],
};
