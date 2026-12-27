import type { Metadata } from "next";

import { NotFoundState } from "@/src/components/app/states/states";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { LeaveSimulator } from "@/src/modules/hr/components/leave-simulator";
import { getSimulationOptions } from "@/src/modules/hr/data/get-simulation-options";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Try a leave policy" };
export const dynamic = "force-dynamic";

/** Settings → Leave → Try a leave policy. */
export default async function LeaveSimulatorPage() {
  await requireLeaveManageAccess();
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return <NotFoundState />;
  return (
    <SettingsSectionChrome title="Try a leave policy" description="See what would happen if someone asked for leave. Nothing is saved, sent or taken from a balance.">
      <LeaveSimulator options={await getSimulationOptions(organizationId)} />
    </SettingsSectionChrome>
  );
}
