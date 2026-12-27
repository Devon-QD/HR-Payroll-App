import type { Metadata } from "next";
import Link from "next/link";

import { NotFoundState } from "@/src/components/app/states/states";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { formatDisplayDate } from "@/src/lib/format";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { PolicySourceForm, PolicySourceLinkForm, PolicySourceStatusPanel, RemoveSourceLinkButton } from "@/src/modules/hr/components/policy-source-forms";
import { getLinkTargets, getPolicySources } from "@/src/modules/hr/data/get-policy-sources";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";
import { POLICY_SOURCE_STATUS_LABELS } from "@/src/modules/hr/lib/policy-source";

export const metadata: Metadata = { title: "Policy source" };
export const dynamic = "force-dynamic";

export default async function PolicySourcePage({ params }: { params: Promise<{ sourceId: string }> }) {
  await requireLeaveManageAccess();
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return <NotFoundState />;
  const { sourceId } = await params;
  const [[source], targets] = await Promise.all([getPolicySources(organizationId, sourceId), getLinkTargets(organizationId)]);
  if (!source) return <NotFoundState />;
  const card = "space-y-4 rounded-xl border border-border bg-card p-5";
  const heading = "text-[0.9375rem] font-semibold text-heading";
  return (
    <SettingsSectionChrome title={source.title} description="A document leave rules rely on. Changing it here changes no leave rule.">
      <BreadcrumbRecordName href={`/people/leave/sources/${source.id}`} name={source.title} />
      <div className="space-y-6">
        <p className="text-sm">
          <Link href="/people/leave/sources" className="text-primary hover:underline">← All policy sources</Link>
        </p>
        <section className={card} data-testid="policy-source-status">
          <div>
            <h2 className={heading}>{POLICY_SOURCE_STATUS_LABELS[source.status]}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {source.checkedAt ? `Marked by ${source.checkedBy ?? "someone no longer listed"} on ${formatDisplayDate(source.checkedAt)}.` : "Nobody in HR has confirmed it yet. A draft profile that relies on it can't be activated."}
            </p>
            <p className="mt-2 flex flex-wrap gap-4 text-sm">
              {source.link ? <a href={source.link} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">Open the link</a> : null}
              {source.fileName ? <a href={`/people/leave/sources/${source.id}/file`} className="break-all text-primary hover:underline">{source.fileName}</a> : null}
            </p>
          </div>
          <PolicySourceStatusPanel key={source.status} source={source} />
        </section>
        <section className={card} data-testid="policy-source-uses">
          <h2 className={heading}>Rules that rely on it</h2>
          {source.uses.length === 0 ? (
            <p className="text-sm text-muted-foreground">None yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {source.uses.map((use) => (
                <li key={use.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                  <Link href={use.href} className="text-primary hover:underline">{use.name}</Link>
                  <span className="text-muted-foreground">{[use.clause, use.inForce ? null : "not in use"].filter(Boolean).join(" · ")}</span>
                  {use.linkId ? <span className="ml-auto"><RemoveSourceLinkButton sourceId={source.id} linkId={use.linkId} name={use.name} /></span> : null}
                </li>
              ))}
            </ul>
          )}
          {source.isArchived ? null : <PolicySourceLinkForm key={source.uses.length} sourceId={source.id} targets={targets} />}
        </section>
        <section className={card}>
          <h2 className={heading}>Details</h2>
          <PolicySourceForm source={source} />
        </section>
      </div>
    </SettingsSectionChrome>
  );
}
