import type { Metadata } from "next";
import Link from "next/link";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { TypeSetupForm } from "@/src/modules/registry/components/type-setup-form";
import { getTypeSetup } from "@/src/modules/registry/data/get-registry-config";
import { requireRegistrySettingsViewer } from "@/src/modules/registry/data/registry-access";
import { RECORD_KINDS, REFERENCE_TYPE_TEMPLATES, kindOn } from "@/src/modules/registry/lib/registry-rules";

export const metadata: Metadata = { title: "Add a reference type" };
export const dynamic = "force-dynamic";

export default async function NewReferenceTypePage({ searchParams }: { searchParams: Promise<{ template?: string }> }) {
  const [viewer, { template }] = await Promise.all([requireRegistrySettingsViewer("manage"), searchParams]);
  const setup = (await getTypeSetup(viewer.organizationId, null, viewer.timeZone, template))!;
  return (
    <PageShell size="lg">
      <PageHeader title="Add a reference type" description="Something your organisation gives an official number to, such as a Board Note or an outgoing letter." />
      <p className="mb-4 text-sm text-muted-foreground">
        Start from:{" "}
        {REFERENCE_TYPE_TEMPLATES.slice(0, 10).map((row, index) => (
          <span key={row.code}>
            {index > 0 ? " · " : ""}
            <Link href={`/settings/registry/types/new?template=${row.code}`} className={row.code === template ? "font-medium text-foreground" : "text-primary underline"}>
              {row.name}
            </Link>
          </span>
        ))}
      </p>
      <TypeSetupForm key={template ?? "blank"} {...setup} timeZone={viewer.timeZone} offKinds={RECORD_KINDS.filter((kind) => !kindOn(viewer.settings, kind))} />
    </PageShell>
  );
}
