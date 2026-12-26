import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Search } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { WorkspaceEntityTabs } from "@/src/components/layout/workspace-entity-tabs";
import { formatDisplayDate } from "@/src/lib/format";
import { prisma } from "@/lib/prisma";
import { ownerNames } from "@/src/modules/registry/data/governance-view";
import { requireCapability, requireRegistryViewer } from "@/src/modules/registry/data/registry-access";
import { listCorrespondence, type CorrespondenceView } from "@/src/modules/registry/services/registry-governance";

export const metadata: Metadata = { title: "Correspondence" };
export const dynamic = "force-dynamic";

const VIEWS: { id: CorrespondenceView; label: string }[] = [
  { id: "all", label: "All" },
  { id: "incoming", label: "Incoming" },
  { id: "outgoing", label: "Outgoing" },
  { id: "internal", label: "Internal" },
  { id: "awaiting", label: "Awaiting reply" },
  { id: "overdue", label: "Reply overdue" },
];

export default async function CorrespondencePage({ searchParams }: { searchParams: Promise<{ view?: string; q?: string }> }) {
  const [viewer, params] = await Promise.all([requireRegistryViewer(), searchParams]);
  requireCapability(viewer, "correspondence");
  const view = VIEWS.some((row) => row.id === params.view) ? (params.view as CorrespondenceView) : "all";
  const q = (params.q ?? "").slice(0, 80);
  const [rows, types] = await Promise.all([
    listCorrespondence(viewer, view, q),
    viewer.canGenerate
      ? prisma.registryReferenceType.findMany({
          where: { organizationId: viewer.organizationId, recordKind: "CORRESPONDENCE", isActive: true },
          select: { id: true, name: true },
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        })
      : [],
  ]);
  const names = await ownerNames(viewer.organizationId, rows.map((row) => row.assignedToUserId), []);
  const href = (id: string) => `/registry/correspondence?view=${id}${q ? `&q=${encodeURIComponent(q)}` : ""}`;

  return (
    <PageShell size="xl">
      <PageHeader
        title="Correspondence"
        description="Letters and e-mails received and sent, and the replies still due."
        actions={
          types.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {types.slice(0, 3).map((type) => (
                <Button key={type.id} size="sm" variant={type === types[0] ? "default" : "outline"} nativeButton={false} render={<Link href={`/registry/new?type=${type.id}`} />}>
                  <Plus />
                  {type.name}
                </Button>
              ))}
            </div>
          ) : null
        }
      />
      <WorkspaceEntityTabs ariaLabel="Correspondence views" tabs={VIEWS.map((row) => ({ id: row.id, label: row.label, href: href(row.id), current: row.id === view }))} />
      <form method="get" className="mt-4 flex max-w-md gap-2" role="search">
        <input type="hidden" name="view" value={view} />
        <span className="relative block flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input name="q" defaultValue={q} placeholder="Sender, recipient, their reference or subject" className="pl-9" />
        </span>
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>
      {types.length === 0 && rows.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">
          No correspondence yet. A Registry administrator can add a reference type of kind <strong>Correspondence</strong> (Settings → Registry) to start
          recording letters here.
        </p>
      ) : null}
      <div className="mt-4 overflow-x-auto rounded-xl border bg-card">
        <table className="phone-cards w-full min-w-[56rem] text-left text-sm" data-testid="correspondence-table">
          <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Reference</th>
              <th className="px-3 py-2 font-medium">Direction</th>
              <th className="px-3 py-2 font-medium">From / to</th>
              <th className="px-3 py-2 font-medium">Subject</th>
              <th className="px-3 py-2 font-medium">Received / sent</th>
              <th className="px-3 py-2 font-medium">Reply</th>
              <th className="px-3 py-2 font-medium">Handled by</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">
                  Nothing here.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.recordId} className="border-b align-top last:border-0">
                  <td className="px-3 py-2 font-mono text-xs">
                    <Link href={`/registry/${row.recordId}`} className="text-primary hover:underline">
                      {row.reference}
                    </Link>
                  </td>
                  <td data-label="Direction" className="px-3 py-2">{row.directionLabel}</td>
                  <td data-label="From / to" className="px-3 py-2">
                    {row.party ?? "—"}
                    {row.theirReference ? <span className="block font-mono text-xs text-muted-foreground">{row.theirReference}</span> : null}
                  </td>
                  <td data-label="Subject" className="px-3 py-2">{row.subject}</td>
                  <td data-label="Received / sent" className="px-3 py-2 text-xs">{row.transmittedOn ? formatDisplayDate(row.transmittedOn) : "—"}</td>
                  <td data-label="Reply" className="px-3 py-2 text-xs">
                    {!row.responseRequired ? (
                      <span className="text-muted-foreground">Not needed</span>
                    ) : row.respondedAt ? (
                      `Replied ${formatDisplayDate(row.respondedAt)}`
                    ) : (
                      <span className="inline-flex flex-wrap items-center gap-1">
                        Due {row.responseDueDate ? formatDisplayDate(row.responseDueDate) : "—"}
                        {row.overdue ? <Badge variant="destructive">Overdue</Badge> : null}
                      </span>
                    )}
                  </td>
                  <td data-label="Handled by" className="px-3 py-2 text-xs">{row.assignedToUserId ? names.user.get(row.assignedToUserId) ?? "Former user" : "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {rows.length >= 300 ? <p className="mt-2 text-xs text-muted-foreground">Showing the first 300. Search to narrow the list.</p> : null}
    </PageShell>
  );
}
