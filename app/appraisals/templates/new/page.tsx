import type { Metadata } from "next";
import { FileStack } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { TemplateEditor } from "@/src/modules/appraisals/components/template-editor";
import { requireAppraisalHr } from "@/src/modules/appraisals/data/require-appraisal-hr";
import { starterTemplate } from "@/src/modules/appraisals/lib/appraisal-template";

export const metadata: Metadata = { title: "New appraisal template" };
export const dynamic = "force-dynamic";

export default async function NewAppraisalTemplatePage() {
  await requireAppraisalHr();
  return (
    <PageShell size="lg">
      <PageHeader title="New appraisal template" section="Appraisals" icon={FileStack} description="Sections of questions rated 1 to 5. Start from the suggested questions and change anything." />
      <TemplateEditor templateId={null} initial={starterTemplate()} initialStatus="DRAFT" usedByRounds={0} />
    </PageShell>
  );
}
