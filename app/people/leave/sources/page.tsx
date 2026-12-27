import type { Metadata } from "next";
import Link from "next/link";

import { NotFoundState } from "@/src/components/app/states/states";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { AddTemplateSourcesButton, PolicySourceForm } from "@/src/modules/hr/components/policy-source-forms";
import { getPolicySources } from "@/src/modules/hr/data/get-policy-sources";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";
import { POLICY_SOURCE_KIND_LABELS, POLICY_SOURCE_STATUS_LABELS } from "@/src/modules/hr/lib/policy-source";
import { TEMPLATE_SOURCES } from "@/src/modules/hr/lib/policy-templates";

export const metadata: Metadata = { title: "Policy sources" };
export const dynamic = "force-dynamic";

/** Settings → Leave → Policy sources. */
export default async function PolicySourcesPage() {
  await requireLeaveManageAccess();
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return <NotFoundState />;
  const sources = await getPolicySources(organizationId);
  const have = new Set(sources.map((row) => row.title.toLowerCase()));
  return (
    <SettingsSectionChrome title="Policy sources" description="The Acts, circulars and agreements your leave rules rely on. Listing one here changes no leave rule.">
      <div className="space-y-6">
        <section className="space-y-4 rounded-xl border border-border bg-card p-5">
          {sources.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing here yet. Add the documents behind your leave rules, or start from the list.</p>
          ) : (
            <ul className="divide-y divide-border" data-testid="policy-source-list">
              {sources.map((row) => (
                <li key={row.id} className="space-y-1 py-3">
                  <p className="flex flex-wrap items-center gap-2">
                    <Link href={`/people/leave/sources/${row.id}`} className="font-medium text-primary hover:underline">{row.title}</Link>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{POLICY_SOURCE_STATUS_LABELS[row.status]}</span>
                    {row.isArchived ? <span className="rounded-full bg-muted px-2 py-0.5 text-xs">Archived</span> : null}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {[POLICY_SOURCE_KIND_LABELS[row.kind], row.referenceNumber, row.issuingAuthority, row.uses.length > 0 ? `${row.uses.length} ${row.uses.length === 1 ? "rule relies" : "rules rely"} on it` : null].filter(Boolean).join(" · ")}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {TEMPLATE_SOURCES.some((row) => !have.has(row.title.toLowerCase())) ? (
            <div className="space-y-2 border-t border-border pt-4">
              <AddTemplateSourcesButton />
              <p className="text-sm text-muted-foreground">Names and links of public documents. None counts as checked until HR has read it.</p>
            </div>
          ) : null}
        </section>
        <section className="space-y-4 rounded-xl border border-border bg-card p-5">
          <h2 className="text-[0.9375rem] font-semibold text-heading">Add a source</h2>
          <PolicySourceForm />
        </section>
      </div>
    </SettingsSectionChrome>
  );
}
