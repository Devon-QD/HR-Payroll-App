import { notFound } from "next/navigation";

import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export type GovernanceViewer = {
  userId: string; employeeId: string | null; organizationId: string;
  canView: boolean; canManage: boolean; canManageAuthority: boolean; canPublish: boolean; canManagePeople: boolean;
};

export async function getGovernanceViewer(): Promise<GovernanceViewer> {
  const [c, organizationId] = await Promise.all([requireAuthenticatedCapabilities(), requireSessionOrganizationId()]);
  const canManage = c.can("governance.manage");
  const canManageAuthority = c.can("governance.authority.manage");
  const canPublish = c.can("governance.workflow.publish");
  return { userId: c.userId, employeeId: c.employeeId, organizationId, canManage, canManageAuthority, canPublish, canManagePeople: c.can("people.manage"), canView: canManage || canManageAuthority || canPublish || c.can("governance.view") };
}

export async function requireGovernanceView(): Promise<GovernanceViewer> {
  const viewer = await getGovernanceViewer();
  if (!viewer.canView) notFound();
  return viewer;
}
