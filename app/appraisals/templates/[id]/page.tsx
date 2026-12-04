import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FileStack } from "lucide-react";

import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { TemplateEditor } from "@/src/modules/appraisals/components/template-editor";
import { getTemplateForEdit } from "@/src/modules/appraisals/data/get-appraisals";
import { requireAppraisalHr } from "@/src/modules/appraisals/data/require-appraisal-hr";

export const metadata: Metadata = { title: "Appraisal template" };
export const dynamic = "force-dynamic";

export default async function AppraisalTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { organizationId } = await requireAppraisalHr();
  const { id } = await params;
  const template = await getTemplateForEdit(organizationId, id);
  if (!template) notFound();
  return (
    <>
      <BreadcrumbRecordName href={`/appraisals/templates/${template.id}`} name={template.input.name} />
      <PageShell size="lg">
        <PageHeader title={template.input.name} section="Appraisal template" icon={FileStack} />
        <TemplateEditor templateId={template.id} initial={template.input} initialStatus={template.status} usedByRounds={template.rounds} />
      </PageShell>
    </>
  );
}
