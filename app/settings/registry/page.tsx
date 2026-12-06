import type { Metadata } from "next";
import Link from "next/link";
import { FolderInput, Hash, Landmark, Tags } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard, DetailItem, DetailList } from "@/src/components/record/detail";
import { prisma } from "@/lib/prisma";
import { RegistrySettingsForm } from "@/src/modules/registry/components/settings-forms";
import { requireRegistrySettingsViewer } from "@/src/modules/registry/data/registry-access";

export const metadata: Metadata = { title: "Registry settings" };
export const dynamic = "force-dynamic";

/** Settings → Registry & Numbering → Overview. */
export default async function RegistrySettingsPage() {
  const viewer = await requireRegistrySettingsViewer();
  const organizationId = viewer.organizationId;
  const [types, activeTypes, sequences, destinations, references] = await Promise.all([
    prisma.registryReferenceType.count({ where: { organizationId } }),
    prisma.registryReferenceType.count({ where: { organizationId, isActive: true, sequenceId: { not: null } } }),
    prisma.numberingSequence.count({ where: { organizationId, kind: "OFFICIAL", archivedAt: null } }),
    prisma.registryDestination.count({ where: { organizationId } }),
    prisma.numberIssuance.count({ where: { organizationId } }),
  ]);
  const links = [
    { href: "/settings/registry/types", icon: Tags, label: "Reference types", text: "What can be numbered, and who may issue it.", show: viewer.canManage },
    { href: "/settings/registry/sequences", icon: Hash, label: "Numbering sequences", text: "How references look, when they reset, opening numbers.", show: viewer.canManageNumbering },
    { href: "/settings/registry/lists", icon: Landmark, label: "Destinations and categories", text: "Authorities references go to, and how they are grouped.", show: viewer.canManage },
    { href: "/settings/registry/import", icon: FolderInput, label: "Import an earlier register", text: "Bring in references already issued by hand.", show: viewer.canManage },
  ].filter((link) => link.show);

  return (
    <PageShell size="lg">
      <PageHeader
        title="Registry & Numbering"
        description="Official reference numbers for notes, memoranda, letters and other administrative documents, kept in one searchable register."
      />
      <div className="space-y-5">
        {viewer.canManage ? (
          <CalmCard title="Registry">
            <RegistrySettingsForm enabled={viewer.settings.enabled} displayName={viewer.settings.displayName} />
          </CalmCard>
        ) : null}
        <CalmCard title="Set-up">
          <DetailList columns={3}>
            <DetailItem label="Reference types" value={`${types} (${activeTypes} ready to issue)`} />
            <DetailItem label="Numbering sequences" value={String(sequences)} />
            <DetailItem label="Destinations" value={String(destinations)} />
            <DetailItem label="References in the register" value={String(references)} />
          </DetailList>
          {activeTypes === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">
              To start: create a numbering sequence, publish its format, then give a reference type that sequence and
              switch the type on.
            </p>
          ) : null}
        </CalmCard>
        <div className="grid gap-3 sm:grid-cols-2">
          {links.map(({ href, icon: Icon, label, text }) => (
            <Link key={href} href={href} className="rounded-xl border border-border p-4 transition-colors hover:bg-muted/50">
              <span className="flex items-center gap-2 font-medium">
                <Icon aria-hidden className="size-4 text-muted-foreground" />
                {label}
              </span>
              <span className="mt-1 block text-sm text-muted-foreground">{text}</span>
            </Link>
          ))}
        </div>
      </div>
    </PageShell>
  );
}
