import type { Metadata } from "next";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { DEFAULT_SCHEME, SequenceForm } from "@/src/modules/numbering/components/sequence-form";
import { requireRegistrySettingsViewer } from "@/src/modules/registry/data/registry-access";

export const metadata: Metadata = { title: "New numbering sequence" };
export const dynamic = "force-dynamic";

export default async function NewSequencePage() {
  const viewer = await requireRegistrySettingsViewer("numbering");
  return (
    <PageShell size="lg">
      <PageHeader
        title="New numbering sequence"
        description="Saved as a draft. Nothing can be issued from it until you check and publish the format."
      />
      <SequenceForm mode="create" initial={DEFAULT_SCHEME} timeZone={viewer.timeZone} />
    </PageShell>
  );
}
