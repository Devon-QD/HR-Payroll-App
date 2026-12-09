import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { DocumentBrandFooter } from "@/src/components/brand/document-brand-footer";
import { getApplicationChrome } from "@/src/modules/admin/data/get-application-chrome";
import { DocumentPrintToolbar } from "@/src/modules/registry/components/document-print-toolbar";
import { requireRegistryViewer } from "@/src/modules/registry/data/registry-access";
import { TEMPLATE_PLACEHOLDERS, fillTemplate } from "@/src/modules/registry/lib/document-templates";
import { templateValues } from "@/src/modules/registry/services/registry-templates";

export const metadata: Metadata = { title: "Document (print)" };
export const dynamic = "force-dynamic";

/** A document template filled from one reference, ready to print (R4c). */
export default async function RegistryDocumentPage({ params }: { params: Promise<{ id: string; templateId: string }> }) {
  const [viewer, { id, templateId }] = await Promise.all([requireRegistryViewer(), params]);
  const [data, template, chrome] = await Promise.all([
    templateValues(viewer, id),
    prisma.registryDocumentTemplate.findFirst({ where: { id: templateId, organizationId: viewer.organizationId, isActive: true } }),
    getApplicationChrome(),
  ]);
  if (!data || !template) notFound();
  if (template.referenceTypeId && template.referenceTypeId !== data.referenceTypeId) notFound();
  const filled = fillTemplate(template.body, data.values, template.requiredFields);
  const label = (key: string) => TEMPLATE_PLACEHOLDERS.find((row) => row.key === key)?.label ?? key;
  return (
    <div data-print-document className="min-h-screen bg-muted/40 print:bg-card">
      <DocumentPrintToolbar closeHref={`/registry/${id}`} blocked={filled.missing.length > 0} />
      {filled.missing.length > 0 ? (
        <div role="alert" className="mx-auto mb-4 max-w-[210mm] rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm print:hidden" data-testid="document-missing">
          Fill these in on the reference before printing: {filled.missing.map(label).join(", ")}.
        </div>
      ) : null}
      <article className="mx-auto max-w-[210mm] space-y-6 bg-card p-10 text-sm text-foreground shadow-sm print:p-0 print:shadow-none" data-testid="registry-document">
        {chrome.logoVersion != null ? (
          // eslint-disable-next-line @next/next/no-img-element -- the organisation's own uploaded logo, served by /brand-logo
          <img src={`/brand-logo?v=${chrome.logoVersion}`} alt={chrome.organizationName ?? "Organisation logo"} className="h-14 w-auto" />
        ) : null}
        <div className="whitespace-pre-wrap leading-relaxed">{filled.text}</div>
        <DocumentBrandFooter />
      </article>
    </div>
  );
}
