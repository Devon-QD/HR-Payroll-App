import type { Metadata } from "next";
import Link from "next/link";
import { FileText, Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { requireRegistrySettingsViewer } from "@/src/modules/registry/data/registry-access";
import { listTemplates } from "@/src/modules/registry/services/registry-templates";

export const metadata: Metadata = { title: "Document templates" };
export const dynamic = "force-dynamic";

export default async function DocumentTemplatesPage() {
  const viewer = await requireRegistrySettingsViewer("manage");
  const [templates, types] = await Promise.all([
    listTemplates(viewer.organizationId),
    prisma.registryReferenceType.findMany({ where: { organizationId: viewer.organizationId }, select: { id: true, name: true } }),
  ]);
  return (
    <PageShell size="md">
      <PageHeader
        title="Document templates"
        description="Memos, letters and forms printed from a reference, filled in with its number, subject, people, amounts and approvals."
        actions={
          <Button nativeButton={false} render={<Link href="/settings/registry/templates/new" />}>
            <Plus />
            Add a template
          </Button>
        }
      />
      {templates.length === 0 ? (
        <p className="text-sm text-muted-foreground">No templates yet. Add one, then open any reference and choose it under Documents.</p>
      ) : (
        <ul className="divide-y rounded-lg border text-sm" data-testid="template-list">
          {templates.map((row) => (
            <li key={row.id} className="flex items-center gap-3 px-4 py-3">
              <FileText className="size-4 text-muted-foreground" aria-hidden />
              <Link href={`/settings/registry/templates/${row.id}`} className="font-medium text-primary underline">
                {row.name}
              </Link>
              <span className="text-muted-foreground">{types.find((type) => type.id === row.referenceTypeId)?.name ?? "Every reference type"}</span>
              {row.isActive ? null : <Badge variant="outline">Not offered</Badge>}
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  );
}
