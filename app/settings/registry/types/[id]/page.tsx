import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { TypeSetupForm } from "@/src/modules/registry/components/type-setup-form";
import { getTypeSetup } from "@/src/modules/registry/data/get-registry-config";
import { RECORD_KINDS, kindOn } from "@/src/modules/registry/lib/registry-rules";
import { requireRegistrySettingsViewer } from "@/src/modules/registry/data/registry-access";

export const metadata: Metadata = { title: "Reference type" };
export const dynamic = "force-dynamic";

export default async function ReferenceTypePage({ params }: { params: Promise<{ id: string }> }) {
  const [viewer, { id }] = await Promise.all([requireRegistrySettingsViewer("manage"), params]);
  const setup = await getTypeSetup(viewer.organizationId, id, viewer.timeZone);
  if (!setup) notFound();
  return (
    <PageShell size="lg">
      <PageHeader title={setup.values.name} description="References already issued keep their numbers, whatever you change here." />
      <TypeSetupForm {...setup} timeZone={viewer.timeZone} offKinds={RECORD_KINDS.filter((kind) => !kindOn(viewer.settings, kind))} />
    </PageShell>
  );
}
