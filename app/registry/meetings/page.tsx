import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { WorkspaceEntityTabs } from "@/src/components/layout/workspace-entity-tabs";
import { formatDisplayDate } from "@/src/lib/format";
import { requireCapability, requireRegistryViewer } from "@/src/modules/registry/data/registry-access";
import { MEETING_STATUS_LABELS } from "@/src/modules/registry/lib/registry-rules";
import { listMeetings } from "@/src/modules/registry/services/registry-governance";

export const metadata: Metadata = { title: "Meetings" };
export const dynamic = "force-dynamic";

export default async function MeetingsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const [viewer, params] = await Promise.all([requireRegistryViewer(), searchParams]);
  requireCapability(viewer, "meetings");
  const view = params.view === "past" ? "past" : "upcoming";
  const [rows, types] = await Promise.all([
    listMeetings(viewer, view),
    viewer.canGenerate
      ? prisma.registryReferenceType.findMany({
          where: { organizationId: viewer.organizationId, recordKind: "MEETING", isActive: true },
          select: { id: true, name: true },
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          take: 1,
        })
      : [],
  ]);
  return (
    <PageShell size="xl">
      <PageHeader
        title="Meetings"
        description="Board and committee meetings with the decisions taken at each."
        actions={
          types[0] ? (
            <Button size="sm" nativeButton={false} render={<Link href={`/registry/new?type=${types[0].id}`} />}>
              <Plus />
              {types[0].name}
            </Button>
          ) : null
        }
      />
      <WorkspaceEntityTabs
        ariaLabel="Meeting views"
        tabs={[
          { id: "upcoming", label: "Upcoming", href: "/registry/meetings", current: view === "upcoming" },
          { id: "past", label: "Past", href: "/registry/meetings?view=past", current: view === "past" },
        ]}
      />
      <div className="mt-4 overflow-x-auto rounded-xl border bg-card">
        <table className="phone-cards w-full min-w-[44rem] text-left text-sm" data-testid="meetings-table">
          <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Date</th>
              <th className="px-3 py-2 font-medium">Body</th>
              <th className="px-3 py-2 font-medium">Reference</th>
              <th className="px-3 py-2 font-medium">Subject</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 text-right font-medium">Decisions</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-muted-foreground">
                  {view === "upcoming" ? "No meetings coming up." : "No past meetings."}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.recordId} className="border-b last:border-0">
                  <td className="px-3 py-2 whitespace-nowrap">{formatDisplayDate(row.meetingDate)}</td>
                  <td data-label="Body" className="px-3 py-2">
                    {row.bodyName}
                    {row.meetingNumber ? <span className="text-muted-foreground"> · {row.meetingNumber}</span> : null}
                  </td>
                  <td data-label="Reference" className="px-3 py-2 font-mono text-xs">
                    <Link href={`/registry/${row.recordId}`} className="text-primary hover:underline">
                      {row.reference}
                    </Link>
                  </td>
                  <td data-label="Subject" className="px-3 py-2">{row.subject}</td>
                  <td data-label="Status" className="px-3 py-2">
                    <Badge variant="outline">{MEETING_STATUS_LABELS[row.status]}</Badge>
                  </td>
                  <td data-label="Decisions" className="px-3 py-2 text-right tabular-nums">{row.decisionCount}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </PageShell>
  );
}
