import "server-only";

import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getInsights, type Insights } from "@/src/modules/reports/data/get-insights";
import {
  getOrganisationOverview,
  type OrganisationOverview,
} from "@/src/modules/reports/data/get-organisation-overview";

/*
 * What each viewer may see, decided once for the page and its download.
 * Null means no access.
 */

const isExecutive = (viewer: UserCapabilities) =>
  viewer.roleCodes.some((code) => code === "EXECUTIVE" || code === "FINANCE_MANAGER");

async function organizationFor(viewer: UserCapabilities): Promise<string | null> {
  if (!viewer.canAny("reports.view", "administration.view")) return null;
  return getSessionOrganizationId();
}

/** Payroll and expense totals only for payroll and the executive roles. */
export async function getInsightsForViewer(viewer: UserCapabilities): Promise<Insights | null> {
  const organizationId = await organizationFor(viewer);
  if (!organizationId) return null;
  const executive = isExecutive(viewer);
  return getInsights(organizationId, {
    includePayroll: executive || viewer.canAny("payroll.view", "payroll.manage"),
    includeExpenses: executive || viewer.canAny("payroll.manage", "people.manage"),
  });
}

/** Payroll totals for payroll and executives; assets for the assets team and executives. */
export async function getOverviewForViewer(
  viewer: UserCapabilities,
): Promise<OrganisationOverview | null> {
  const organizationId = await organizationFor(viewer);
  if (!organizationId) return null;
  const executive = isExecutive(viewer);
  return getOrganisationOverview(organizationId, {
    includePayroll: executive || viewer.canAny("payroll.view", "payroll.manage"),
    includeAssets: executive || viewer.canAny("assets.view", "assets.manage"),
  });
}
