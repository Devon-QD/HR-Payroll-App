import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { getTemplates } from "@/src/modules/appraisals/data/get-appraisals";
import { requireAppraisalHr } from "@/src/modules/appraisals/data/require-appraisal-hr";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export const metadata: Metadata = { title: "Appraisal templates" };
export const dynamic = "force-dynamic";

/** Settings → People & HR → Appraisal templates. */
export default async function AppraisalTemplatesPage() {
  await requireAppraisalHr();
  const templates = await getTemplates(await requireSessionOrganizationId());
  return (
    <SettingsSectionChrome
      title="Appraisal templates"
      description="A template sets the sections, questions, weights and the meaning of each rating. Rounds already started keep their own copy."
      actions={
        <Button nativeButton={false} render={<Link href="/appraisals/templates/new" />}>
          <Plus />
          New template
        </Button>
      }
    >
      {templates.length === 0 ? (
        <HubEmptyState message="No templates yet. A template sets the sections, questions, weights and the meaning of each rating." />
      ) : (
        <ul className="divide-y divide-border/70 rounded-xl border border-border bg-card" data-testid="appraisal-templates">
          {templates.map((t) => (
            <li key={t.id}>
              <Link href={`/appraisals/templates/${t.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-muted/30">
                <div className="space-y-0.5">
                  <p className="text-sm font-medium">{t.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {t.sections} sections · {t.questions} questions · used by {t.rounds} round{t.rounds === 1 ? "" : "s"}
                  </p>
                </div>
                <Badge variant={t.status === "ACTIVE" ? "success" : "secondary"}>{t.status === "ACTIVE" ? "Active" : t.status === "DRAFT" ? "Draft" : "Archived"}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </SettingsSectionChrome>
  );
}
