import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Button } from "@/components/ui/button";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDateTime } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { userNames } from "@/src/lib/user-names";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { LifecycleTemplateEditor, type EditableTemplate } from "@/src/modules/hr/components/lifecycle-template-editor";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { getOwnerOptions } from "@/src/modules/hr/data/get-lifecycle-case-views";
import { getTemplateFormOptions } from "@/src/modules/hr/data/get-template-form-options";
import { STARTERS } from "@/src/modules/hr/lib/lifecycle-starters";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";
import { BUILT_IN_STEPS, CASE_TYPES, EXIT_REASONS, getTemplate, listTemplates, listTemplateVersions } from "@/src/modules/hr/services/lifecycle-template-admin";

export const metadata: Metadata = { title: "Joining and leaving template" };
export const dynamic = "force-dynamic";

export default async function LifecycleTemplatePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ kind?: string; from?: string }> }) {
  await requirePeopleManageAccess();
  const [{ id }, { kind, from }, organizationId] = await Promise.all([params, searchParams, requireSessionOrganizationId()]);
  const newKind = kind === "offboarding" ? "offboarding" : "onboarding";
  // A copy keeps the tasks only. When it is used is chosen again.
  const all = id === "new" ? (await listTemplates(organizationId)).filter((t) => t.kind === newKind) : [];
  const starters = STARTERS.filter((s) => s.kind === newKind);
  const copied = [...starters, ...all].find((t) => t.id === from);
  const blank: EditableTemplate = { id: null, kind: newKind, name: copied ? `${copied.name.slice(0, 110)} (copy)` : "", version: 0, isDefault: false, match: null, tasks: copied?.tasks ?? [] };
  const [template, owners, options, versions] = await Promise.all([
    id === "new" ? blank : getTemplate(organizationId, id),
    getOwnerOptions(organizationId),
    getTemplateFormOptions(organizationId),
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
      {id === "new" ? (
        <CalmCard title="Start from">
          <ul className="grid gap-2 sm:grid-cols-2">
            {[{ id: "", name: "An empty template", about: "Add the tasks yourself." }, ...starters, ...all.map((t) => ({ id: t.id, name: `Copy of ${t.name}`, about: `${t.tasks.length} tasks, as your organisation uses them.` }))].map((s) => (
              <li key={s.id}>
                <Link replace href={`/people/lifecycle/templates/new?kind=${newKind}${s.id ? `&from=${s.id}` : ""}`} aria-current={(copied?.id ?? "") === s.id ? "true" : undefined} className="block h-full rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted/50 aria-[current=true]:border-primary">
                  <span className="font-medium">{s.name}</span>
                  <span className="block text-xs text-muted-foreground">{s.about}</span>
                </Link>
              </li>
            ))}
          </ul>
        </CalmCard>
      ) : null}
      <LifecycleTemplateEditor
        // A new version starts from what was just published.
        key={`${template.id ?? copied?.id}-${template.version}`}
        template={template}
        steps={BUILT_IN_STEPS[template.kind]}
        matches={template.kind === "onboarding" ? CASE_TYPES : EXIT_REASONS}
        owners={owners}
        conditions={options.conditions}
        people={options.people}
        today={todayIsoDate()}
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
