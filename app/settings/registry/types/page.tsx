import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard } from "@/src/components/record/detail";
import { TypeTemplatesForm } from "@/src/modules/registry/components/settings-forms";
import { requireRegistrySettingsViewer } from "@/src/modules/registry/data/registry-access";
import { TRACKING_MODE_LABELS, coerceTrackingMode } from "@/src/modules/registry/lib/registry-rules";

export const metadata: Metadata = { title: "Reference types" };
export const dynamic = "force-dynamic";

export default async function ReferenceTypesPage() {
  const viewer = await requireRegistrySettingsViewer("manage");
  const types = await prisma.registryReferenceType.findMany({
    where: { organizationId: viewer.organizationId },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: {
      sequence: { select: { id: true, name: true, sequenceCode: true, isActive: true } },
      _count: { select: { records: true } },
    },
  });
  return (
    <PageShell size="lg">
      <PageHeader
        title="Reference types"
        description="Each type is something your organisation numbers: a Board Note, a memorandum, an outgoing letter."
        actions={
          <Button nativeButton={false} render={<Link href="/settings/registry/types/new" />}>
            <Plus />
            New type
          </Button>
        }
      />
      <div className="space-y-5">
        <CalmCard title="Types">
          {types.length === 0 ? (
            <p className="text-sm text-muted-foreground">No reference types yet. Add one, or start from the templates below.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Type</th>
                    <th className="py-2 pr-3 font-medium">Code</th>
                    <th className="py-2 pr-3 font-medium">Numbering</th>
                    <th className="py-2 pr-3 font-medium">Tracking</th>
                    <th className="py-2 pr-3 font-medium">References</th>
                    <th className="py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {types.map((type) => {
                    const mode = coerceTrackingMode(type.trackingMode);
                    return (
                      <tr key={type.id} className="border-t border-border">
                        <td className="py-2 pr-3">
                          <Link href={`/settings/registry/types/${type.id}`} className="font-medium hover:underline">
                            {type.name}
                          </Link>
                        </td>
                        <td className="py-2 pr-3 font-mono text-xs">{type.code}</td>
                        <td className="py-2 pr-3">
                          {type.sequence ? (
                            <Link href={`/settings/registry/sequences/${type.sequence.id}`} className="hover:underline">
                              {type.sequence.name ?? type.sequence.sequenceCode}
                            </Link>
                          ) : (
                            <span className="text-warning-ink">Not assigned</span>
                          )}
                        </td>
                        <td className="py-2 pr-3">{mode ? TRACKING_MODE_LABELS[mode] : type.trackingMode}</td>
                        <td className="py-2 pr-3 tabular-nums">{type._count.records}</td>
                        <td className="py-2">
                          {type.isActive && type.sequence ? <Badge variant="info">Active</Badge> : <Badge variant="outline">Off</Badge>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CalmCard>
        <CalmCard title="Starting templates">
          <TypeTemplatesForm existingCodes={types.map((type) => type.code)} />
        </CalmCard>
      </div>
    </PageShell>
  );
}
