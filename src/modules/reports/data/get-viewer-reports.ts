import "server-only";

import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getInsights, type Insights } from "@/src/modules/reports/data/get-insights";
import { getOverviewMonths, type OverviewMonths } from "@/src/modules/reports/data/get-overview-months";
import {
  getOrganisationOverview,
  type OrganisationOverview,
} from "@/src/modules/reports/data/get-organisation-overview";
import {
  periodWindow,
  yearEarlier,
  type InsightPeriod,
} from "@/src/modules/reports/lib/insights-story";
import { todayIsoDate } from "@/src/lib/today";

/*
 * What each viewer may see, decided once for the page and its download.
 * Null means no access.
 */

const isExecutive = (viewer: UserCapabilities) =>
  viewer.roleCodes.some((code) => code === "EXECUTIVE" || code === "FINANCE_MANAGER");

/** People and payroll insights: reports viewers and administrators. */
export const canSeePeopleInsights = (viewer: UserCapabilities) => viewer.canAny("reports.view", "administration.view");

async function organizationFor(viewer: UserCapabilities): Promise<string | null> {
  if (!canSeePeopleInsights(viewer)) return null;
  return getSessionOrganizationId();
}

export type InsightsView = {
  period: InsightPeriod;
  current: Insights;
  /** The same period a year earlier, for comparisons. */
  previous: Insights;
};

/**
 * Payroll and expense totals only for payroll and the executive roles. The
 * chosen period, and the same period a year earlier beside it.
 */
export async function getInsightsForViewer(
  viewer: UserCapabilities,
  period: InsightPeriod = "12m",
): Promise<InsightsView | null> {
  const organizationId = await organizationFor(viewer);
  if (!organizationId) return null;
  const executive = isExecutive(viewer);
  const { end, months } = periodWindow(period, todayIsoDate());
  const options = {
    includePayroll: executive || viewer.canAny("payroll.view", "payroll.manage"),
    includeExpenses: executive || viewer.canAny("payroll.manage", "people.manage"),
    months,
  };
  const [current, previous] = await Promise.all([
    getInsights(organizationId, options, end),
    getInsights(organizationId, { ...options, endingSoon: false }, yearEarlier(end)),
  ]);
  return { period, current, previous };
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

/** The same overview beside the month before, for the page and the Board pack. */
export async function getOverviewMonthsForViewer(viewer: UserCapabilities): Promise<OverviewMonths | null> {
  const organizationId = await organizationFor(viewer);
  if (!organizationId) return null;
  return getOverviewMonths(organizationId, {
    includeAssets: isExecutive(viewer) || viewer.canAny("assets.view", "assets.manage"),
  });
}
