import type { Metadata } from "next";

import { LeaveTypeForm } from "@/src/modules/hr/components/leave-type-form";
import { getLeaveDocumentKindOptions, getLinkableLeaveTypes } from "@/src/modules/hr/data/get-leave-types";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export const metadata: Metadata = {
  title: "New leave type",
};

export const dynamic = "force-dynamic";

export default async function NewLeaveTypePage() {
  await requireLeaveManageAccess();
  const organizationId = await getSessionOrganizationId();
  const documentKinds = organizationId ? await getLeaveDocumentKindOptions(organizationId) : [];

  const linkable = organizationId ? await getLinkableLeaveTypes(organizationId, null) : [];

  return <LeaveTypeForm documentKinds={documentKinds} linkable={linkable} />;
}
