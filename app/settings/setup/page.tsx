import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ListChecks } from "lucide-react";

import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { SETUP_MANAGE } from "@/src/config/settings-nav.config";
import { SetupChecklistList } from "@/src/modules/admin/components/setup-checklist-list";
import { getSetupChecklist } from "@/src/modules/admin/data/get-setup-checklist";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Get set up" };
export const dynamic = "force-dynamic";

/** Settings → Organisation → Get set up: what is left before the first pay run. */
export default async function SetupChecklistPage() {
  const [capabilities, user] = await Promise.all([requireAuthenticatedCapabilities(), getCurrentUser()]);
  if (!user || !capabilities.canAny(...SETUP_MANAGE)) notFound();
  const checklist = await getSetupChecklist(user.organizationId, user.id);

  return (
    <SettingsSectionChrome
      title="Get set up"
      description="What a new organisation needs before its first pay run. Do it in any order and stop when you like."
      icon={ListChecks}
    >
      <SetupChecklistList checklist={checklist} canStartRun={capabilities.can("payroll.manage")} />
    </SettingsSectionChrome>
  );
}
