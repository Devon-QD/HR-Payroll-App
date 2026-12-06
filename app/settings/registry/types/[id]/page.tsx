import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard } from "@/src/components/record/detail";
import { ReferenceTypeForm } from "@/src/modules/registry/components/settings-forms";
import { getTypeFormOptions } from "@/src/modules/registry/data/get-registry-config";
import { requireRegistrySettingsViewer } from "@/src/modules/registry/data/registry-access";

export const metadata: Metadata = { title: "Reference type" };
export const dynamic = "force-dynamic";

export default async function ReferenceTypePage({ params }: { params: Promise<{ id: string }> }) {
  const [viewer, { id }] = await Promise.all([requireRegistrySettingsViewer("manage"), params]);
  const [type, options] = await Promise.all([
    prisma.registryReferenceType.findFirst({ where: { id, organizationId: viewer.organizationId } }),
    getTypeFormOptions(viewer.organizationId),
  ]);
  if (!type) notFound();
  return (
    <PageShell size="md">
      <PageHeader title={type.name} description="Changes apply to references generated from now on. Issued references keep their numbers." />
      <CalmCard title="Reference type">
        <ReferenceTypeForm
          {...options}
          values={{
            id: type.id,
            name: type.name,
            code: type.code,
            description: type.description ?? "",
            sequenceId: type.sequenceId ?? "",
            defaultDestinationId: type.defaultDestinationId ?? "",
            defaultCategoryId: type.defaultCategoryId ?? "",
            trackingMode: type.trackingMode,
            descriptionRequired: type.descriptionRequired,
            defaultConfidentiality: type.defaultConfidentiality,
            issuingDepartmentIds: type.issuingDepartmentIds,
            isActive: type.isActive,
            sortOrder: type.sortOrder,
          }}
        />
      </CalmCard>
    </PageShell>
  );
}
