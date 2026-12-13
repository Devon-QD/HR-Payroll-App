import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { DraftPrefill } from "@/src/modules/admin/components/draft-prefill";
import { getReturnedDraftForEdit } from "@/src/modules/admin/data/get-record-drafts";
import { DRAFT_PERMISSIONS, draftValue, type DraftPayload } from "@/src/modules/admin/lib/record-drafts";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { RegisterPersonForm } from "@/src/modules/hr/components/register-person-form";
import { getEmployeeFormOptions } from "@/src/modules/hr/data/get-employee-form-data";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { REGISTRATION_METHODS } from "@/src/modules/hr/lib/registration";
import { WORKFORCE_CATEGORY_OPTIONS } from "@/src/modules/hr/lib/workforce-category";
import { listTemplates } from "@/src/modules/hr/services/lifecycle-template-admin";
import { getReturningPerson, listLeavers } from "@/src/modules/hr/services/returning-people";

export const metadata: Metadata = {
  title: "Add a person",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{ category?: string; draft?: string; method?: string; returning?: string }>;

/** HR and intake clerks enter new people as drafts; a second HR person approves. */
export default async function NewEmployeePage({ searchParams }: { searchParams: SearchParams }) {
  const capabilities = await requireAuthenticatedCapabilities();
  if (!capabilities.canAny(...DRAFT_PERMISSIONS.EMPLOYEE.submit)) notFound();
  const [params, organizationId] = await Promise.all([searchParams, getSessionOrganizationId()]);
  if (!organizationId) notFound();
  const canManage = capabilities.can("people.manage");
  const draft = params.draft ? await getReturnedDraftForEdit(organizationId, "EMPLOYEE", params.draft, capabilities.userId) : null;
  // Entered before the choice existed: a new person, who was always invited.
  const payload: DraftPayload | null =
    draft && (draft.payload.registrationMethod ? draft.payload : { ...draft.payload, registrationMethod: "NEW", sendInvite: "on" });

  const returningId = canManage ? (payload ? draftValue(payload, "returningEmployeeId") : params.returning) : undefined;
  const [departments, templates, leavers, returning] = await Promise.all([
    getEmployeeFormOptions(),
    canManage ? listTemplates(organizationId) : [],
    canManage ? listLeavers(organizationId) : [],
    returningId ? getReturningPerson(organizationId, returningId) : null,
  ]);
  if (departments.length === 0) redirect("/people/structure");

  const category = WORKFORCE_CATEGORY_OPTIONS.find((o) => o.value === (payload ? draftValue(payload, "workforceCategory") : params.category))?.value ?? "EMPLOYEE";
  const wanted = payload ? draftValue(payload, "registrationMethod") : params.method;
  const method = REGISTRATION_METHODS.find((m) => m === wanted && m !== "BULK") ?? "NEW";

  return (
    <>
      <RegisterPersonForm
        key={`${draft?.id ?? ""}:${returning?.id ?? ""}:${method}`}
        departments={departments}
        templates={templates.filter((t) => t.kind === "onboarding").map(({ id, name }) => ({ id, name }))}
        leavers={leavers}
        returning={returning}
        canManage={canManage}
        initialMethod={method}
        initialCategory={category}
        draft={draft ? { id: draft.id, returnNote: draft.returnNote } : null}
      />
      {payload ? <DraftPrefill formTestId="employee-form" payload={payload} /> : null}
    </>
  );
}
