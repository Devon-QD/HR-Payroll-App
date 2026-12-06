import type { Metadata } from "next";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard } from "@/src/components/record/detail";
import { ReferenceTypeForm } from "@/src/modules/registry/components/settings-forms";
import { getTypeFormOptions } from "@/src/modules/registry/data/get-registry-config";
import { requireRegistrySettingsViewer } from "@/src/modules/registry/data/registry-access";

export const metadata: Metadata = { title: "New reference type" };
export const dynamic = "force-dynamic";

export default async function NewReferenceTypePage() {
  const viewer = await requireRegistrySettingsViewer("manage");
  const options = await getTypeFormOptions(viewer.organizationId);
  return (
    <PageShell size="md">
      <PageHeader title="New reference type" />
      <CalmCard title="Reference type">
        <ReferenceTypeForm
          {...options}
          values={{
            id: "",
            name: "",
            code: "",
            description: "",
            sequenceId: "",
            defaultDestinationId: "",
            defaultCategoryId: "",
            trackingMode: "NUMBERING_ONLY",
            descriptionRequired: true,
            defaultConfidentiality: "NORMAL",
            issuingDepartmentIds: [],
            isActive: false,
            sortOrder: 0,
          }}
        />
      </CalmCard>
    </PageShell>
  );
}
