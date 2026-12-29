/**
 * Guard: every file that reads asset rows must apply the asset access scope,
 * or be listed here with the reason it may not. A new screen, report or API
 * that queries assets directly fails this test until it is scoped (or a
 * reviewer accepts an entry below).
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "../../../..");
const SCAN_DIRS = ["app", "src", "lib"];

const ASSET_READ =
  /\b(?:prisma|tx|transaction)\.(?:asset|assetAssignment|assetDocument|assetEssReport|assetVerificationLine|assetVerificationCampaign)\.(?:find\w*|count|aggregate|groupBy)\b/;
const SCOPE_MARKERS =
  /assetWhereFor|access\.where\(|scopedAssetWhere|getAssetAccess|requireVerifyActor|requireVerificationAccess/;

const ALLOWED_UNSCOPED: Record<string, string> = {
  "src/modules/reports/data/get-overview-months.ts":
    "Organisation totals for the overview (one count of late loans, no asset shown), for the assets team and executives only.",
  "app/me/export/route.ts": "Self-service export of the signed-in employee's own records.",
  "src/modules/assets/actions/ess-asset-actions.ts": "Self-service on the employee's own open custody only.",
  "src/modules/admin/actions/record-comments.ts":
    "Existence check only; asset comments are gated by the assets.view / assets.manage permissions (organisation-wide).",
  "src/modules/notifications/data/gone-notifications.ts": "Existence check (ids only) to hide notifications for deleted records.",
  "src/modules/assets/actions/asset-sightings.ts":
    "Reads by id, then refuses unless access.canOn covers each asset (view to say it was seen; edit or verify to check a place).",
  "src/modules/assets/data/get-disposals.ts": "Takes ids its callers already read with scope (the asset page, the lifetimes report).",
  "src/modules/assets/services/asset-disposal.ts": "In-transaction helper called after the scoped asset check.",
  "src/modules/assets/data/get-asset-categories.ts":
    "Asset count per category on the setup page (organisation-wide configure_categories only).",
  "src/modules/assets/actions/manage-locations.ts":
    "Location administration (organisation-wide manage_locations): retire checks and merge counts.",
  "src/modules/assets/data/find-identifier-matches.ts":
    "Duplicate serial/tag check across the organisation (a duplicate anywhere counts); assets outside the caller's view scope are reported without number, id or name.",
  "src/modules/assets/data/get-asset-classifications.ts":
    "Usage counts per classification value on the setup page (organisation-wide configure_categories only).",
  "src/modules/assets/data/get-asset-overview.ts":
    "Loads the asset through the scoped getAssetById first; verification lines are read by that asset's id.",
  "src/modules/assets/data/get-asset-preview.ts":
    "Loads the asset through the scoped getAssetById first; the extra read is by that asset's id.",
  "src/modules/assets/data/get-employee-assigned-assets.ts":
    "Takes the scope from its caller; only offboarding clearance (people.manage) passes none, to see every open obligation.",
  "src/modules/assets/data/get-resource-history.ts": "Requires the scope as a parameter, for assets and for stock.",
  "src/modules/assets/data/get-name-groups.ts": "Names only (no records), for Model names, which requires edit on the whole register.",
  "src/modules/assets/actions/tidy-model-names.ts": "Renames across the register; refused unless the person may edit every asset.",
  "src/modules/assets/lib/asset-custody.ts": "In-transaction helper called after the scoped asset check.",
  "src/modules/assets/lib/asset-kit.ts": "In-transaction helper; callers check every kit child is in scope first.",
  "src/modules/assets/lib/employee-open-custody.ts": "Clearance obligation count (offboarding must see every open item).",
  "src/modules/assets/services/asset-count-snapshot.ts": "Background job (no session); organisation totals, shown only to whole-register viewers.",
  "src/modules/assets/services/notify-asset-loan-overdue.ts": "Background job; each alert goes to the assets team and to people whose access covers that asset.",
  "src/modules/assets/services/notify-asset-warranty-expiry.ts": "Background job; each alert goes to the assets team and to people whose access covers that asset.",
  "src/modules/assets/services/notify-board-asset-returns.ts": "Background job notifying organisation-wide permission holders.",
  "src/modules/inventory/data/get-movements.ts":
    "Inventory issue form: lists asset numbers and descriptions only, so stock (toner, parts) can be issued to any of the organisation's machines; gated by inventory.issue.",
  "src/modules/inventory/data/get-quick-stock.ts": "Takes the scope as a parameter; the counter page passes access.where for assign.",
  "src/modules/inventory/services/movement-form.ts": "Existence check (by id, in the organisation) for an issue's recipient asset; gated by inventory.issue in post-movements.ts.",
  "src/modules/inventory/data/get-fits.ts":
    "Machines a stock item fits: asset numbers, makes and models only, so toner can be linked to any of the organisation's printers; the item page is gated by inventory.view, the form by inventory.items.manage. The asset page passes in an asset it already read with scope.",
  "src/modules/inventory/actions/manage-items.ts": "Existence check (by id, in the organisation) for the asset a stock item fits; gated by inventory.items.manage.",
  "src/modules/assets/services/maintenance.ts":
    "Organisation check (by id) on an asset the action has already matched against the viewer's edit scope (manage-maintenance.ts uses access.where).",
  "src/modules/assets/services/repairs.ts":
    "Organisation check (by id) on an asset the action has already matched against the viewer's edit scope (manage-maintenance.ts uses access.where).",
  "src/modules/assets/data/get-repairs.ts": "By the id of an asset already read with scope; the list of repairs takes the scope as a parameter.",
  "src/modules/inventory/data/get-item-actions.ts": "Side panel of one supply: only the machines it fits, by number, model and place, for someone who may issue that stock; the issue form lists the same ones.",
  "src/modules/assets/data/get-set-aside.ts":
    "Set-aside details for an asset the asset page already read with scope; the starter's list takes the viewer's reach (reach.where) from the joining tab.",
  "src/modules/reports/data/get-organisation-overview.ts":
    "Organisation overview shown to executives and organisation-wide asset permission holders only.",
};

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === "node_modules" || name.startsWith(".")) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("asset scope coverage", () => {
  const files = SCAN_DIRS.flatMap((dir) => walk(join(ROOT, dir)));
  const readers = files
    .map((path) => ({ path: relative(ROOT, path), source: readFileSync(path, "utf8") }))
    .filter(({ source }) => ASSET_READ.test(source));

  it("finds the asset readers (sanity)", () => {
    expect(readers.length).toBeGreaterThan(10);
  });

  it("every asset reader applies the scope or is allowlisted with a reason", () => {
    const unscoped = readers
      .filter(({ path, source }) => !SCOPE_MARKERS.test(source) && !(path in ALLOWED_UNSCOPED))
      .map(({ path }) => path);
    expect(unscoped).toEqual([]);
  });

  it("the allowlist has no stale entries", () => {
    const readerPaths = new Set(readers.map(({ path }) => path));
    const stale = Object.keys(ALLOWED_UNSCOPED).filter((path) => !readerPaths.has(path));
    expect(stale).toEqual([]);
  });
});
