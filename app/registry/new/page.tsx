import type { Metadata } from "next";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { GenerateReferenceForm } from "@/src/modules/registry/components/generate-reference-form";
import { getGenerateSetup } from "@/src/modules/registry/data/get-registry";
import { requireRegistryViewer } from "@/src/modules/registry/data/registry-access";
import { NotFoundState } from "@/src/components/app/states/states";

export const metadata: Metadata = { title: "Generate reference" };
export const dynamic = "force-dynamic";

export default async function GenerateReferencePage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string }>;
}) {
  const [viewer, params] = await Promise.all([requireRegistryViewer(), searchParams]);
  if (!viewer.canGenerate) {
    return <NotFoundState description="Generating references needs the Generate references permission." />;
  }
  const setup = await getGenerateSetup(viewer);
  const issuable = new Set(setup.issuableTypeIds);
  const types = setup.types
    .filter((type) => issuable.has(type.id))
    .map((type) => ({
      id: type.id,
      name: type.name,
      code: type.code,
      description: type.description,
      descriptionRequired: type.descriptionRequired,
      defaultConfidentiality: type.defaultConfidentiality,
      defaultDestinationId: type.defaultDestinationId,
      defaultCategoryId: type.defaultCategoryId,
    }));
  const initialTypeId = params.type && issuable.has(params.type) ? params.type : null;
  return (
    <PageShell size="lg">
      <PageHeader
        title="Generate reference"
        description="Choose the type, give it a subject and description, and register the next official number."
      />
      <GenerateReferenceForm
        types={types}
        departments={setup.departments.map((department) => ({ id: department.id, name: department.name }))}
        destinations={setup.destinations.filter((row) => row.isActive).map((row) => ({ id: row.id, name: row.name }))}
        categories={setup.categories.filter((row) => row.isActive).map((row) => ({ id: row.id, name: row.name }))}
        initialTypeId={initialTypeId}
        viewerDepartmentId={viewer.departmentId}
      />
    </PageShell>
  );
}
