/**
 * The Resources module's own navigation (it lives under /assets): the tabs under the page title and the
 * links inside Setup. Which ones show follows the viewer's asset access, so a
 * tab never leads to a page that would refuse them.
 */

export type AssetSectionKey = "overview" | "register" | "inventory" | "locations" | "departments" | "verification" | "setup";
export type AssetSetupKey = "groups" | "lists" | "access" | "classify" | "missing" | "names";

export type AssetNavLink<K extends string> = { key: K; label: string; href: string };

/** The parts of AssetAccess the navigation needs (kept structural for tests). */
export type AssetNavAccess = {
  can(action: "edit"): boolean;
  canEverywhere(action: "view" | "verify" | "configure_categories" | "manage_permissions" | "edit"): boolean;
  /** Role permissions, for Inventory (inventory.view). */
  capabilities?: { can(permission: string): boolean };
  /** Their register looks after some of the stock. */
  registerStock?: boolean;
};

export function assetSetupLinks(access: AssetNavAccess): AssetNavLink<AssetSetupKey>[] {
  return [
    access.canEverywhere("configure_categories")
      ? { key: "groups" as const, label: "Groups and categories", href: "/assets/setup" }
      : null,
    access.canEverywhere("configure_categories")
      ? { key: "lists" as const, label: "Usage and ownership", href: "/assets/setup/lists" }
      : null,
    access.canEverywhere("manage_permissions")
      ? { key: "access" as const, label: "Who manages what", href: "/assets/access" }
      : null,
    access.can("edit")
      ? { key: "classify" as const, label: "Classify records", href: "/assets/setup/classify" }
      : null,
    access.can("edit")
      ? { key: "missing" as const, label: "Missing details", href: "/assets/setup/missing" }
      : null,
    access.canEverywhere("edit")
      ? { key: "names" as const, label: "Model names", href: "/assets/setup/names" }
      : null,
  ].filter((link): link is AssetNavLink<AssetSetupKey> => link !== null);
}

export function assetSections(access: AssetNavAccess): AssetNavLink<AssetSectionKey>[] {
  const setup = assetSetupLinks(access);
  return [
    { key: "overview" as const, label: "Overview", href: "/assets/overview" },
    { key: "register" as const, label: "Asset register", href: "/assets" },
    access.capabilities?.can("inventory.view") || access.registerStock
      ? { key: "inventory" as const, label: "Inventory", href: "/assets/inventory" }
      : null,
    { key: "locations" as const, label: "Locations", href: "/assets/locations" },
    { key: "departments" as const, label: "Departments", href: "/assets/departments" },
    // Same rule as the page: counters, or anyone who sees the whole register.
    access.canEverywhere("verify") || access.canEverywhere("view")
      ? { key: "verification" as const, label: "Verification", href: "/assets/verifications" }
      : null,
    // Setup opens on the first of its pages the viewer may use.
    setup.length > 0 ? { key: "setup" as const, label: "Setup", href: setup[0].href } : null,
  ].filter((link): link is AssetNavLink<AssetSectionKey> => link !== null);
}

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Warranty in a few words for the register: "Until Aug 2028",
 * "Ends in 12 days", "Expired 6 mo ago". Dates are YYYY-MM-DD (UTC days).
 */
export function warrantyShortLabel(
  endsOn: string | null,
  today: string,
): { label: string; tone: "muted" | "ok" | "soon" | "expired" } {
  if (!endsOn) return { label: "Not recorded", tone: "muted" };
  const end = Date.parse(`${endsOn}T00:00:00Z`);
  const now = Date.parse(`${today}T00:00:00Z`);
  const days = Math.round((end - now) / 86_400_000);
  if (days < 0) {
    const ago = -days;
    const when =
      ago < 14 ? `${ago} day${ago === 1 ? "" : "s"}` : ago < 60 ? `${Math.round(ago / 7)} wk` : ago < 365 ? `${Math.round(ago / 30.4)} mo` : `${Math.floor(ago / 365)} yr`;
    return { label: `Expired ${when} ago`, tone: "expired" };
  }
  if (days === 0) return { label: "Ends today", tone: "soon" };
  if (days <= 90) return { label: `Ends in ${days} day${days === 1 ? "" : "s"}`, tone: "soon" };
  const [year, month] = endsOn.split("-");
  return { label: `Until ${MONTH[Number(month) - 1]} ${year}`, tone: "ok" };
}
