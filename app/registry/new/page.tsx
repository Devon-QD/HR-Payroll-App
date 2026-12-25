import type { Metadata } from "next";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { WorkspaceEntityTabs } from "@/src/components/layout/workspace-entity-tabs";
import { GenerateReferenceForm } from "@/src/modules/registry/components/generate-reference-form";
import { BatchReferenceForm, RegisterReferenceForm } from "@/src/modules/registry/components/register-reference-form";
import { getGenerateSetup } from "@/src/modules/registry/data/get-registry";
import { canUseLinkTarget, requireRegistryViewer } from "@/src/modules/registry/data/registry-access";
import { LINK_TARGET_LABELS, coerceLinkTarget } from "@/src/modules/registry/lib/registry-rules";
import { resolveLinkTarget } from "@/src/modules/registry/services/registry-links";
import { prisma } from "@/lib/prisma";
import { kindRecordOptions, registryPeopleOptions } from "@/src/modules/registry/services/registry-governance";
import { getReorderStart as reorderStart } from "@/src/modules/inventory/data/get-reorder";
import { NotFoundState } from "@/src/components/app/states/states";

export const metadata: Metadata = { title: "New reference" };
export const dynamic = "force-dynamic";

type Mode = "generate" | "register" | "batch";

const COPY: Record<Mode, { title: string; description: string }> = {
  generate: {
    title: "Generate reference",
    description: "Choose the type and give it a subject. The next official number is issued and registered at once.",
  },
  register: {
    title: "Register existing reference",
    description: "Record a number issued before, on paper, or by another authority — without taking a new one.",
  },
  batch: {
    title: "Reserve or issue several",
    description: "Hold numbers for documents still being drafted, or issue a run of numbers in one go.",
  },
};

export default async function NewReferencePage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; mode?: string; linkType?: string; linkId?: string; returnTo?: string; meeting?: string; submission?: string; reorder?: string }>;
}) {
  const [viewer, params] = await Promise.all([requireRegistryViewer(), searchParams]);
  const canRegister = viewer.canRegister || viewer.canManage;
  const canBatch = (viewer.canReserve || viewer.canManage) && viewer.canGenerate;
  const modes: Mode[] = [
    ...(viewer.canGenerate ? (["generate"] as const) : []),
    ...(canRegister ? (["register"] as const) : []),
    ...(canBatch ? (["batch"] as const) : []),
  ];
  if (modes.length === 0) {
    return <NotFoundState description="Creating references needs the Generate or Register references permission." />;
  }
  const mode: Mode = modes.includes(params.mode as Mode) ? (params.mode as Mode) : modes[0]!;
  const setup = await getGenerateSetup(viewer);
  const kinds = new Set(Object.values(setup.kindByTypeId));
  const [people, meetings, submissions] = await Promise.all([
    kinds.has("CORRESPONDENCE") ? registryPeopleOptions(viewer.organizationId) : [],
    kinds.has("DECISION") ? kindRecordOptions(viewer, "MEETING") : [],
    kinds.has("DECISION") ? kindRecordOptions(viewer, "SUBMISSION") : [],
  ]);
  const issuable = new Set(setup.issuableTypeIds);
  const registrable = new Set(setup.registrableTypeIds);
  const departments = setup.departments.map((department) => ({ id: department.id, name: department.name }));
  const issuableTypes = setup.types.filter((type) => issuable.has(type.id));
  const initialTypeId = params.type ?? null;
  // Opened from a module page's References card.
  const linkType = coerceLinkTarget(params.linkType ?? "");
  const linkTarget =
    linkType && params.linkId && canUseLinkTarget(viewer, linkType)
      ? await resolveLinkTarget(prisma, viewer.organizationId, linkType, params.linkId)
      : null;
  const starting = await reorderStart(viewer.organizationId, params.reorder);
  const returnTo = params.returnTo && params.returnTo.startsWith("/") && !params.returnTo.startsWith("//") ? params.returnTo : null;

  return (
    <PageShell size="lg">
      <PageHeader title={COPY[mode].title} description={COPY[mode].description} />
      {modes.length > 1 ? (
        <WorkspaceEntityTabs
          ariaLabel="How to create the reference"
          tabs={modes.map((id) => ({
            id,
            href: id === "generate" ? "/registry/new" : `/registry/new?mode=${id}`,
            label: id === "generate" ? "Generate new" : id === "register" ? "Register existing" : "Reserve or several",
            current: id === mode,
          }))}
        />
      ) : null}
      <div className="mt-5">
        {mode === "generate" ? (
          <GenerateReferenceForm
            types={issuableTypes.map((type) => ({
              id: type.id,
              name: type.name,
              code: type.code,
              description: type.description,
              descriptionRequired: type.descriptionRequired,
              defaultConfidentiality: type.defaultConfidentiality,
              defaultDestinationId: type.defaultDestinationId,
              defaultCategoryId: type.defaultCategoryId,
            }))}
            departments={departments}
            destinations={setup.destinations.filter((row) => row.isActive).map((row) => ({ id: row.id, name: row.name }))}
            categories={setup.categories.filter((row) => row.isActive).map((row) => ({ id: row.id, name: row.name }))}
            locations={setup.locations.map((row) => ({ id: row.id, name: row.name }))}
            businessUnits={setup.businessUnits.map((row) => ({ id: row.id, name: row.name }))}
            scopeByTypeId={setup.scopeByTypeId}
            projectByTypeId={setup.projectByTypeId}
            kindByTypeId={setup.kindByTypeId}
            kindOptions={{
              people,
              meetings: meetings.map((row) => ({ id: row.id, name: row.label })),
              submissions: submissions.map((row) => ({ id: row.id, name: row.label })),
            }}
            kindDefaults={{
              meetingRecordId: params.meeting && meetings.some((row) => row.id === params.meeting) ? params.meeting : "",
              submissionRecordId: params.submission && submissions.some((row) => row.id === params.submission) ? params.submission : "",
            }}
            initialTypeId={initialTypeId && issuable.has(initialTypeId) ? initialTypeId : null}
            starting={starting}
            viewerDepartmentId={viewer.departmentId}
            link={
              linkTarget
                ? {
                    targetType: linkTarget.type,
                    targetId: linkTarget.id,
                    label: linkTarget.label,
                    typeLabel: LINK_TARGET_LABELS[linkTarget.type],
                    returnTo: returnTo ?? linkTarget.href,
                  }
                : null
            }
          />
        ) : null}
        {mode === "register" ? (
          <RegisterReferenceForm
            types={setup.types
              .filter((type) => registrable.has(type.id))
              .map((type) => ({
                id: type.id,
                name: type.name,
                issuerMode: type.issuerMode,
                defaultDestinationId: type.defaultDestinationId,
                defaultConfidentiality: type.defaultConfidentiality,
              }))}
            authorities={setup.destinations.filter((row) => row.isActive).map((row) => ({ id: row.id, name: row.name }))}
            departments={departments}
            initialTypeId={initialTypeId && registrable.has(initialTypeId) ? initialTypeId : null}
            viewerDepartmentId={viewer.departmentId}
          />
        ) : null}
        {mode === "batch" ? (
          <BatchReferenceForm
            types={issuableTypes.map((type) => ({ id: type.id, name: type.name }))}
            departments={departments}
            locations={setup.locations.map((row) => ({ id: row.id, name: row.name }))}
            businessUnits={setup.businessUnits.map((row) => ({ id: row.id, name: row.name }))}
            scopeByTypeId={setup.scopeByTypeId}
            projectByTypeId={setup.projectByTypeId}
            viewerDepartmentId={viewer.departmentId}
          />
        ) : null}
      </div>
    </PageShell>
  );
}
