import { redirect } from "next/navigation";

import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";

export const dynamic = "force-dynamic";

/**
 * Retired in v0.47.0: appraisals are started as rounds (one person is a round
 * with "Selected people"), so they get the template, blind rating and sign-off.
 */
export default async function NewPerformanceAppraisalPage() {
  await requirePeopleManageAccess();
  redirect("/appraisals/rounds/new");
}
