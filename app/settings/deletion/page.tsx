import type { Metadata } from "next";

import { NotFoundState } from "@/src/components/app/states/states";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { RecordDeletionForm } from "@/src/modules/admin/components/record-deletion-form";
import { isRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { DELETABLE_RECORDS } from "@/src/modules/admin/lib/record-deletion";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Deleting records" };
export const dynamic = "force-dynamic";

/** Settings → System → Deleting records: on while testing, off for audit. */
export default async function RecordDeletionPage() {
  const capabilities = await requireAuthenticatedCapabilities();
  if (!capabilities.can("administration.view")) return <NotFoundState />;
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return <NotFoundState />;
  const enabled = await isRecordDeletionAllowed(organizationId);
  return (
    <PageShell size="md">
      <PageHeader
        title="Deleting records"
        description="While you set up and test, entries made in error can be deleted. When you go live, switch this off so every record stays for audit."
      />
      <section className="space-y-4 rounded-xl border border-border bg-card p-5">
        <RecordDeletionForm enabled={enabled} canChange={capabilities.canAny("administration.manage", "administration.manage_domain_setting")} />
        <div className="space-y-1.5 border-t border-border pt-4 text-sm">
          <p className="font-medium text-heading">What it covers</p>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            {DELETABLE_RECORDS.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className="pt-1 text-xs text-muted-foreground">
            Deleted entries are hidden, never erased: the record, its files and an audit entry with the reason are kept. Switching this on or off is itself recorded in the audit trail.
          </p>
        </div>
      </section>
    </PageShell>
  );
}
