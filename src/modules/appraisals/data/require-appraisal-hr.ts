import "server-only";

import { notFound, redirect } from "next/navigation";

import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { APPRAISAL_HR_PERMISSION } from "@/src/modules/appraisals/data/get-appraisals";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

/** HR pages for appraisals (templates, rounds, report). */
export async function requireAppraisalHr() {
  const capabilities = await requireAuthenticatedCapabilities();
  if (!capabilities.can(APPRAISAL_HR_PERMISSION)) redirect("/appraisals");
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) notFound();
  return { capabilities, organizationId };
}
