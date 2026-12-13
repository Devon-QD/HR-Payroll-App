import type { Metadata } from "next";

import { PageShell } from "@/src/components/layout/page-shell";
import { PeopleImportForm } from "@/src/modules/hr/components/people-import-form";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Import people" };
export const dynamic = "force-dynamic";

export default async function ImportPeoplePage() {
  await requirePeopleManageAccess();
  return (
    <PageShell>
      <PeoplePageHeader title="Import people" description="Add people who already work here from one file. Someone else in HR approves them before any record is created." />
      <PeopleImportForm />
    </PageShell>
  );
}
