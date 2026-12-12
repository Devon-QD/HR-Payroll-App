import type { Metadata } from "next";

import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { OrganizationHolidaysWorkspace } from "@/src/modules/hr/components/organization-holidays-workspace";
import { getOrganizationHolidays } from "@/src/modules/hr/data/get-organization-holidays";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = {
  title: "Organization Holidays",
};

export const dynamic = "force-dynamic";

export default async function OrganizationHolidaysPage() {
  await requireLeaveManageAccess();

  const holidays = await getOrganizationHolidays();

  return (
    <SettingsSectionChrome
      title="Public holidays"
      description="Public holidays reduce working-day counts when employees request leave."
    >
      <OrganizationHolidaysWorkspace holidays={holidays} />
    </SettingsSectionChrome>
  );
}
