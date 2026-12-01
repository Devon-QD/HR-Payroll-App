import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DepartmentRecordForm } from "@/src/modules/hr/components/structure-record-form";
import { getDepartmentProfile } from "@/src/modules/hr/data/get-people-structure";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";

export const metadata: Metadata = {
  title: "Edit Department",
};

export const dynamic = "force-dynamic";

export default async function EditDepartmentPage({
  params,
}: {
  params: Promise<{
    id: string;
  }>;
}) {
  await requirePeopleManageAccess();

  const { id } = await params;
  const department = await getDepartmentProfile(id);

  if (!department) {
    notFound();
  }

  return (
    <>
      <BreadcrumbRecordName href={`/people/structure/departments/${department.id}`} name={department.name} />
      <DepartmentRecordForm department={department} />
    </>
  );
}
