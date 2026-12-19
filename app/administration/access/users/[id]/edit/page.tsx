import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { UserAccessForm } from "@/src/modules/admin/components/user-access-form";
import {
  getAssignableRoles,
  getLinkableEmployees,
  getUserAccess,
} from "@/src/modules/admin/data/get-user-access";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

export const metadata: Metadata = {
  title: "User access",
};

export const dynamic = "force-dynamic";

export default async function UserAccessPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const capabilities = await getUserCapabilities();
  if (!capabilities) redirect("/login");
  if (!capabilities.can("administration.view")) notFound();
  const { id } = await params;

  const user = await getUserAccess(id);

  if (!user) {
    notFound();
  }

  const [roles, linkableEmployees] = await Promise.all([
    getAssignableRoles(user.organizationId),
    getLinkableEmployees(user.organizationId, user.employeeId),
  ]);

  return (
    <>
      <BreadcrumbRecordName href={`/administration/access/users/${id}`} name={`${user.firstName} ${user.lastName}`} />
      <UserAccessForm
        user={user}
        roles={roles}
        linkableEmployees={linkableEmployees}
      />
    </>
  );
}
