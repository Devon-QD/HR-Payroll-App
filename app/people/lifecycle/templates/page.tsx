import type { Metadata } from "next";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard } from "@/src/components/record/detail";
import { humanizeEnum } from "@/src/lib/format";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";
import { listTemplates } from "@/src/modules/hr/services/lifecycle-template-admin";

export const metadata: Metadata = { title: "Joining and leaving templates" };
export const dynamic = "force-dynamic";

export default async function LifecycleTemplatesPage() {
  await requirePeopleManageAccess();
  const templates = await listTemplates(await requireSessionOrganizationId());
  return (
    <PageShell>
      <PeoplePageHeader
        title="Joining and leaving templates"
        description="The tasks a new onboarding or exit case starts with."
        actions={<Button nativeButton={false} variant="outline" render={<Link href="/people/lifecycle" />}>Back to the queue</Button>}
      />
      <div className="grid gap-5 lg:grid-cols-2">
        {(["onboarding", "offboarding"] as const).map((kind) => (
          <CalmCard
            key={kind}
            title={kind === "onboarding" ? "Joining" : "Leaving"}
            meta={<Button nativeButton={false} size="sm" variant="outline" render={<Link href={`/people/lifecycle/templates/new?kind=${kind}`} />}>New template</Button>}
          >
            <ul className="divide-y divide-border">
              {templates.filter((t) => t.kind === kind).map((t) => (
                <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <div>
                    <Link href={`/people/lifecycle/templates/${t.id}`} className="font-medium underline-offset-2 hover:underline">{t.name}</Link>
                    <p className="text-xs text-muted-foreground">
                      {t.match ? `For ${humanizeEnum(t.match).toLowerCase()}` : t.isDefault ? "When no other template matches" : "Chosen by hand"} · {t.tasks.length} tasks · version {t.version}
                    </p>
                  </div>
                  {t.isDefault ? <Badge variant="secondary">Standard</Badge> : null}
                </li>
              ))}
            </ul>
          </CalmCard>
        ))}
      </div>
    </PageShell>
  );
}
