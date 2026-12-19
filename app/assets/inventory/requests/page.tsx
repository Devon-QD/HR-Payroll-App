import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import { isoDateInTimeZone } from "@/src/lib/today";
import { RequestsFrame } from "@/src/modules/inventory/components/requests-frame";
import { listRequests, requireRequestViewer, type RequestRow } from "@/src/modules/inventory/data/get-requests";
import { REQUEST_STATUS_LABELS, REQUEST_STATUS_TONE } from "@/src/modules/inventory/lib/requests";

export const metadata: Metadata = { title: "Stock requests" };
export const dynamic = "force-dynamic";


function RequestTable({ caption, rows, empty }: { caption: string; rows: RequestRow[]; empty: string }) {
  return (
    <DataTable
      caption={caption}
      rows={rows}
      getRowId={(r) => r.id}
      rowHref={(r) => `/assets/inventory/requests/${r.id}`}
      rowLabel={(r) => `Open ${r.number}`}
      empty={<EmptyState variant="dashed" description={empty} />}
      columns={[
        {
          id: "request",
          header: "Request",
          cell: (r) => (
            <span className="flex flex-col">
              <span className="font-medium text-foreground">{r.items}</span>
              <span className="text-xs text-muted-foreground">
                {r.number} · {formatDisplayDate(isoDateInTimeZone(r.createdAt))}
              </span>
            </span>
          ),
        },
        { id: "for", header: "For", hideBelow: "sm", cell: (r) => r.forName },
        { id: "needed", header: "Needed by", hideBelow: "md", cell: (r) => (r.neededBy ? formatDisplayDate(r.neededBy.toISOString().slice(0, 10)) : "—") },
        { id: "status", header: "Status", card: "subtitle", cell: (r) => <Badge variant={REQUEST_STATUS_TONE[r.status]}>{REQUEST_STATUS_LABELS[r.status]}</Badge> },
      ]}
    />
  );
}

export default async function StockRequestsPage() {
  const viewer = await requireRequestViewer();
  const rows = await listRequests(viewer);
  if (!viewer.canAsk && !viewer.seesAll && rows.length === 0) notFound();
  const waiting = rows.filter((r) => r.waitingOnMe);
  const toIssue = viewer.canIssue ? rows.filter((r) => r.status === "APPROVED") : [];
  const mine = rows.filter((r) => r.mine);
  const others = viewer.seesAll ? rows.filter((r) => !r.mine && !r.waitingOnMe && !(viewer.canIssue && r.status === "APPROVED")) : [];

  return (
    <RequestsFrame
      viewer={viewer}
      title="Stock requests"
      description="Ask for items from stock. Once approved, they are held for you, and you are told when they are ready."
      actions={
        viewer.canAsk ? (
          <Button nativeButton={false} render={<Link href="/assets/inventory/requests/new" />}>
            <Plus />
            Ask for stock
          </Button>
        ) : undefined
      }
    >
      {waiting.length > 0 ? (
        <CalmCard title="Waiting for you">
          <RequestTable caption="Waiting for you" rows={waiting} empty="Nothing is waiting for you." />
        </CalmCard>
      ) : null}
      {viewer.canIssue ? (
        <CalmCard title="To issue">
          <RequestTable caption="To issue" rows={toIssue} empty="Nothing approved is waiting to be given out." />
        </CalmCard>
      ) : null}
      {viewer.canAsk || mine.length > 0 ? (
        <CalmCard title="Your requests">
          <RequestTable caption="Your requests" rows={mine} empty="You have not asked for anything yet." />
        </CalmCard>
      ) : null}
      {others.length > 0 ? (
        <CalmCard title="Other requests">
          <RequestTable caption="Other requests" rows={others} empty="No other requests." />
        </CalmCard>
      ) : null}
    </RequestsFrame>
  );
}
