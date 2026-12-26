import type { Metadata } from "next";

import { PageShell } from "@/src/components/layout/page-shell";
import { attachPersonPhotos } from "@/src/core/dashboard/attach-person-photos";
import { todayIsoDate } from "@/src/lib/today";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { ExpiringDocumentsList } from "@/src/modules/hr/components/expiring-documents-list";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { getExpiringDocumentsPage } from "@/src/modules/hr/data/get-expiring-documents";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Expiring documents" };
export const dynamic = "force-dynamic";

export default async function ExpiringDocumentsPage({ searchParams }: { searchParams: Promise<{ add?: string | string[] }> }) {
  const capabilities = await requirePeopleManageAccess();
  const [{ add }, page] = await Promise.all([
    searchParams,
    requireSessionOrganizationId().then(getExpiringDocumentsPage),
  ]);
  const openKey = typeof add === "string" ? add : null;
  return (
    <PageShell>
      <PeoplePageHeader
        title="Expiring documents"
        description={`Licences, permits and certificates that have run out or are about to.${page.settings.person ? " Each person is reminded too." : ""}`}
      />
      <ExpiringDocumentsList
        key={openKey ?? "list"}
        page={{ ...page, rows: await attachPersonPhotos(page.rows, capabilities) }}
        today={todayIsoDate()}
        openKey={openKey}
      />
    </PageShell>
  );
}
