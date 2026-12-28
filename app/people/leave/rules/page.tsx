import type { Metadata } from "next";

import { prisma } from "@/lib/prisma";
import { NotFoundState } from "@/src/components/app/states/states";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { LeaveRulesSettingsPanel } from "@/src/modules/hr/components/leave-rules-settings";
import { getLeaveForfeitureSettings } from "@/src/modules/hr/data/get-leave-forfeiture-settings";
import { getLeaveRules } from "@/src/modules/hr/data/get-leave-rules";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Leave rules" };
export const dynamic = "force-dynamic";

/** Settings → Leave → Leave rules: personal leave, waiting periods, use it or lose it. */
export default async function LeaveRulesPage() {
  await requireLeaveManageAccess();
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return <NotFoundState />;

  const [rules, forfeiture, leaveTypes] = await Promise.all([
    getLeaveRules(organizationId),
    getLeaveForfeitureSettings(organizationId),
    prisma.leaveType.findMany({
      where: { organizationId, isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        code: true,
        waitBeforeUseMonths: true,
        waitCountsEachYear: true,
        minimumNoticeDays: true,
        carryForwardAllowed: true,
        carryForwardExpiryDays: true,
      },
    }),
  ]);

  return (
    <SettingsSectionChrome
      title="Leave rules"
      description="How your organisation runs leave: whether personal leave comes out of vacation, short-notice requests, when sick leave can be entered, when leave can be taken, and who is warned before leave is lost."
    >
      <LeaveRulesSettingsPanel rules={rules} forfeiture={forfeiture} leaveTypes={leaveTypes} />
    </SettingsSectionChrome>
  );
}
