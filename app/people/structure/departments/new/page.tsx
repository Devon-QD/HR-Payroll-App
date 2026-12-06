import type { Metadata } from "next";

import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { DepartmentRecordForm } from "@/src/modules/hr/components/structure-record-form";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";
import { getDepartmentStructureOptions } from "@/src/modules/hr/lib/department-structure";

export const metadata: Metadata = {
  title: "New Department",
};

export default async function NewDepartmentPage() {
  await requirePeopleManageAccess();
  const organizationId = await getSessionOrganizationId();
  const structureOptions = organizationId ? await getDepartmentStructureOptions(organizationId) : undefined;

  return <DepartmentRecordForm structureOptions={structureOptions} />;
}
