import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { TemplateForm } from "@/src/modules/registry/components/template-form";
import { requireRegistrySettingsViewer } from "@/src/modules/registry/data/registry-access";
import { SAMPLE_TEMPLATE } from "@/src/modules/registry/lib/document-templates";

export const metadata: Metadata = { title: "Document template" };
export const dynamic = "force-dynamic";

export default async function DocumentTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const [viewer, { id }] = await Promise.all([requireRegistrySettingsViewer("manage"), params]);
  const [template, types] = await Promise.all([
    id === "new" ? null : prisma.registryDocumentTemplate.findFirst({ where: { id, organizationId: viewer.organizationId } }),
    prisma.registryReferenceType.findMany({ where: { organizationId: viewer.organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  if (id !== "new" && !template) notFound();
  return (
    <PageShell size="lg">
      <PageHeader title={template ? template.name : "Add a document template"} description="Write the text once; each reference fills in its own details when printed." />
      <TemplateForm
        types={types}
        value={{
          id: template?.id ?? "",
          name: template?.name ?? "",
          referenceTypeId: template?.referenceTypeId ?? "",
          body: template?.body ?? SAMPLE_TEMPLATE,
          requiredFields: template?.requiredFields ?? ["reference", "subject"],
          isActive: template?.isActive ?? true,
        }}
      />
    </PageShell>
  );
}
