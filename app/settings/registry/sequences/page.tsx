import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard } from "@/src/components/record/detail";
import { RESET_POLICY_LABELS, SCOPE_LABELS, coerceResetPolicy, coerceScope } from "@/src/modules/numbering/lib/numbering-format";
import { listOfficialSequences } from "@/src/modules/numbering/data/get-sequences";
import { requireRegistrySettingsViewer } from "@/src/modules/registry/data/registry-access";

export const metadata: Metadata = { title: "Numbering sequences" };
export const dynamic = "force-dynamic";

export default async function NumberingSequencesPage() {
  const viewer = await requireRegistrySettingsViewer("numbering");
  const sequences = await listOfficialSequences(viewer.organizationId, viewer.timeZone);
  return (
    <PageShell size="lg">
      <PageHeader
        title="Numbering sequences"
        description="How official references look and when they restart. One sequence can serve several reference types."
        actions={
          <Button nativeButton={false} render={<Link href="/settings/registry/sequences/new" />}>
            <Plus />
            New sequence
          </Button>
        }
      />
      <div className="space-y-5">
        <CalmCard title="Sequences">
          {sequences.length === 0 ? (
            <p className="text-sm text-muted-foreground">No numbering sequences yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="phone-cards w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Sequence</th>
                    <th className="py-2 pr-3 font-medium">Format</th>
                    <th className="py-2 pr-3 font-medium">Next</th>
                    <th className="py-2 pr-3 font-medium">Restarts</th>
                    <th className="py-2 pr-3 font-medium">Used by</th>
                    <th className="py-2 pr-3 font-medium">Issued</th>
                    <th className="py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {sequences.map((sequence) => (
                    <tr key={sequence.id} className="border-t border-border align-top">
                      <td className="py-2 pr-3">
                        <Link href={`/settings/registry/sequences/${sequence.id}`} className="font-medium hover:underline">
                          {sequence.name}
                        </Link>
                      </td>
                      <td data-label="Format" className="py-2 pr-3 font-mono text-xs">{sequence.pattern ?? "Draft only"}</td>
                      <td data-label="Next" className="py-2 pr-3 font-mono text-xs">{sequence.next ?? "—"}</td>
                      <td data-label="Restarts" className="py-2 pr-3">
                        {sequence.resetPolicy ? RESET_POLICY_LABELS[coerceResetPolicy(sequence.resetPolicy)] : "—"}
                        {sequence.scope ? <span className="block text-xs text-muted-foreground">{SCOPE_LABELS[coerceScope(sequence.scope)]}</span> : null}
                      </td>
                      <td data-label="Used by" className="py-2 pr-3">{sequence.types.join(", ") || <span className="text-muted-foreground">No types</span>}</td>
                      <td data-label="Issued" className="py-2 pr-3 tabular-nums">{sequence.issued}</td>
                      <td data-label="Status" className="py-2">
                        <div className="flex flex-wrap gap-1">
                          {!sequence.pattern ? (
                            <Badge variant="outline">Not published</Badge>
                          ) : sequence.isActive ? (
                            <Badge variant="info">Active</Badge>
                          ) : (
                            <Badge variant="destructive">Suspended</Badge>
                          )}
                          {sequence.hasDraft && sequence.pattern ? <Badge variant="outline">Draft change</Badge> : null}
                          {sequence.scheduled ? <Badge variant="secondary">Change scheduled</Badge> : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CalmCard>
        <p className="text-sm text-muted-foreground">
          Employee, contract, pay run and asset numbers have their own counters under{" "}
          <Link href="/administration/numbering-sequences" className="underline">
            Settings → Reference numbers
          </Link>
          . They share the same allocation engine but are not changed here.
        </p>
      </div>
    </PageShell>
  );
}
