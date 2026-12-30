import type { ReactNode } from "react";
import { redirect } from "next/navigation";

import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { isGovernanceLive } from "@/src/modules/governance/services/upkeep";

/** The earlier leave settings. Once leave follows the policies, Settings → Approvals is the only place. */
export default async function EarlierLeaveSettingsLayout({ children }: { children: ReactNode }) {
  if (await isGovernanceLive(await requireSessionOrganizationId())) redirect("/settings/approvals");
  return children;
}
