import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { DraftPrefill } from "@/src/modules/admin/components/draft-prefill";
import { getReturnedDraftForEdit } from "@/src/modules/admin/data/get-record-drafts";
import { DRAFT_PERMISSIONS } from "@/src/modules/admin/lib/record-drafts";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { EmployeeForm } from "@/src/modules/hr/components/employee-form";
import { getEmployeeFormOptions } from "@/src/modules/hr/data/get-employee-form-data";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { WORKFORCE_CATEGORY_OPTIONS } from "@/src/modules/hr/lib/workforce-category";

export const metadata: Metadata = {
  title: "New person",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  category?: string;
  draft?: string;
}>;

/** HR and intake clerks enter new people as drafts; a second HR person approves. */
export default async function NewEmployeePage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const capabilities = await requireAuthenticatedCapabilities();
  if (!capabilities.canAny(...DRAFT_PERMISSIONS.EMPLOYEE.submit)) {
    notFound();
  }

  const [params, organizationId] = await Promise.all([searchParams, getSessionOrganizationId()]);
  const initialWorkforceCategory = WORKFORCE_CATEGORY_OPTIONS.some(
    (option) => option.value === params.category,
  )
    ? params.category
    : undefined;
  const draft =
    params.draft && organizationId
      ? await getReturnedDraftForEdit(organizationId, "EMPLOYEE", params.draft, capabilities.userId)
      : null;

  const departments = await getEmployeeFormOptions();

  if (departments.length === 0) {
    redirect("/people/structure");
  }

  return (
    <>
      <EmployeeForm
        departments={departments}
        initialWorkforceCategory={initialWorkforceCategory}
        draftId={draft?.id}
      />
      {draft ? <DraftPrefill formTestId="employee-form" payload={draft.payload} /> : null}
    </>
  );
}
