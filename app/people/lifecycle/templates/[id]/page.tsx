import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Button } from "@/components/ui/button";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDateTime } from "@/src/lib/format";
import { userNames } from "@/src/lib/user-names";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { LifecycleTemplateEditor, type EditableTemplate } from "@/src/modules/hr/components/lifecycle-template-editor";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { getOwnerOptions } from "@/src/modules/hr/data/get-lifecycle-case-views";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";
import { BUILT_IN_STEPS, CASE_TYPES, EXIT_REASONS, getTemplate, listTemplateVersions } from "@/src/modules/hr/services/lifecycle-template-admin";

export const metadata: Metadata = { title: "Hire / exit template" };
export const dynamic = "force-dynamic";

export default async function LifecycleTemplatePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ kind?: string }> }) {
  await requirePeopleManageAccess();
  const [{ id }, { kind }, organizationId] = await Promise.all([params, searchParams, requireSessionOrganizationId()]);
  const blank: EditableTemplate = { id: null, kind: kind === "offboarding" ? "offboarding" : "onboarding", name: "", version: 0, isDefault: false, match: null, tasks: [] };
  const [template, owners, versions] = await Promise.all([
    id === "new" ? blank : getTemplate(organizationId, id),
    getOwnerOptions(organizationId),
    id === "new" ? [] : listTemplateVersions(organizationId, id),
  ]);
  if (!template) notFound();
  const names = await userNames(versions.map((v) => v.byUserId));
  return (
    <PageShell>
      <PeoplePageHeader
        title={template.id ? template.name : `New ${template.kind === "onboarding" ? "joining" : "leaving"} template`}
        description={template.id ? `${template.kind === "onboarding" ? "Joining" : "Leaving"} · version ${template.version}` : undefined}
        actions={<Button nativeButton={false} variant="outline" render={<Link href="/people/lifecycle/templates" />}>All templates</Button>}
      />
      <LifecycleTemplateEditor
        // A new version starts from what was just published.
        key={`${template.id}-${template.version}`}
        template={template}
        steps={BUILT_IN_STEPS[template.kind]}
        matches={template.kind === "onboarding" ? CASE_TYPES : EXIT_REASONS}
        owners={owners}
      />
      {versions.length ? (
        <CalmCard title="Versions">
          <ul className="divide-y divide-border">
            {versions.map((v) => (
              <li key={v.version} className="py-2 text-sm">
                <details>
                  <summary className="cursor-pointer">Version {v.version} · {formatDisplayDateTime(v.publishedAt)}{v.byUserId ? ` · ${names.get(v.byUserId) ?? "a former user"}` : ""}</summary>
                  <ol className="mt-2 list-decimal space-y-1 pl-8 text-muted-foreground">{v.taskLabels.map((label, i) => <li key={i}>{label}</li>)}</ol>
                </details>
              </li>
            ))}
          </ul>
        </CalmCard>
      ) : null}
    </PageShell>
  );
}
