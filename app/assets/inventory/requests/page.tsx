import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { CalmCard } from "@/src/components/record/detail";
import { DecideButton, DecisionQueue } from "@/src/core/dashboard/decision-queue";
import type { NeedsYouAction } from "@/src/core/dashboard/get-needs-you-actions";
import { formatDisplayDate } from "@/src/lib/format";
import { isoDateInTimeZone } from "@/src/lib/today";
import { RequestsFrame } from "@/src/modules/inventory/components/requests-frame";
import { getRequestStock } from "@/src/modules/inventory/data/get-request-stock";
import type { RequestLineStock } from "@/src/modules/inventory/lib/request-stock";
import { listRequests, requireRequestViewer, type RequestRow } from "@/src/modules/inventory/data/get-requests";
import { REQUEST_STATUS_LABELS, REQUEST_STATUS_TONE } from "@/src/modules/inventory/lib/requests";

export const metadata: Metadata = { title: "Stock requests" };
export const dynamic = "force-dynamic";

const askedOn = (r: RequestRow) => formatDisplayDate(isoDateInTimeZone(r.createdAt));

const TONE = { ok: "", low: "text-warning-ink", short: "font-medium text-destructive" } as const;

/** Decide and Give out are separate runs of the panel's list, so each id says which. */
const actionId = (r: RequestRow, step: "decide" | "give out") => `${step === "decide" ? "stockreq" : "stockissue"}-${r.id}`;

function toAction(r: RequestRow, step: "decide" | "give out"): NeedsYouAction {
  return {
    id: actionId(r, step),
    title: step === "decide" ? `${r.forName} asks for stock` : `Give out ${r.forName}'s stock`,
    reason: `${r.items} · asked ${askedOn(r)}`,
    href: `/assets/inventory/requests/${r.id}`,
    urgency: "medium",
    category: "assets",
    actionLabel: step === "decide" ? "Decide" : "Give out",
    employeeId: r.employeeId,
    personName: r.forName,
  };
}

/** One cell line per item asked for, so the columns read across. */
function PerLine({ lines, pick }: { lines: RequestLineStock[]; pick: (line: RequestLineStock) => React.ReactNode }) {
  return (
    <span className="flex flex-col gap-1">
      {lines.map((line, index) => (
        <span key={index}>{pick(line)}</span>
      ))}
    </span>
  );
}

/** Requests waiting on this person, with the stock there is beside what is asked for. */
function ActTable({ step, rows, stock, empty }: { step: "decide" | "give out"; rows: RequestRow[]; stock: Map<string, RequestLineStock[]>; empty: string }) {
  const of = (r: RequestRow) => stock.get(r.id) ?? [];
  return (
    <DataTable
      caption={step === "decide" ? "To decide" : "To give out"}
      rows={rows}
      getRowId={(r) => r.id}
      rowHref={(r) => `/assets/inventory/requests/${r.id}`}
      rowLabel={(r) => `Open ${r.number}`}
      empty={<EmptyState variant="dashed" description={empty} />}
      fixedLayout
      columns={[
        {
          id: "for",
          header: "Person",
          headerClassName: "w-[22%]",
          cell: (r) => (
            <span className="flex flex-col">
              <span className="font-medium text-foreground">{r.forName}</span>
              <span className="text-xs text-muted-foreground">
                {r.number} · {askedOn(r)}
              </span>
              {r.neededBy ? <span className="text-xs text-muted-foreground">Needed by {formatDisplayDate(r.neededBy.toISOString().slice(0, 10))}</span> : null}
            </span>
          ),
        },
        { id: "asked", header: "Asked for", cell: (r) => <PerLine lines={of(r)} pick={(line) => `${line.asked} · ${line.name}`} /> },
        step === "decide"
          ? { id: "free", header: "Free now", hideBelow: "lg", headerClassName: "w-[15%]", cell: (r) => <PerLine lines={of(r)} pick={(line) => line.free} /> }
          : { id: "held", header: "Held", headerClassName: "w-[15%]", cell: (r) => <PerLine lines={of(r)} pick={(line) => line.held ?? <span className="text-warning-ink">Nothing yet</span>} /> },
        step === "decide"
          ? { id: "after", header: "Left after", headerClassName: "w-[22%]", cell: (r) => <PerLine lines={of(r)} pick={(line) => <span className={TONE[line.tone]}>{line.after}</span>} /> }
          : { id: "free", header: "Free now", hideBelow: "lg", headerClassName: "w-[22%]", cell: (r) => <PerLine lines={of(r)} pick={(line) => line.free} /> },
        {
          id: "act",
          header: <span className="sr-only">{step === "decide" ? "Decide" : "Give out"}</span>,
          label: "",
          align: "end",
          interactive: true,
          headerClassName: "w-28",
          cell: (r) => <DecideButton id={actionId(r, step)} name={r.forName} label={step === "decide" ? "Decide" : "Give out"} />,
        },
      ]}
    />
  );
}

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
  const waiting = rows.filter((r) => r.waitingOnMe).reverse();
  const toIssue = viewer.canIssue ? rows.filter((r) => r.status === "APPROVED").reverse() : [];
  const mine = rows.filter((r) => r.mine);
  const others = viewer.seesAll ? rows.filter((r) => !r.mine && !r.waitingOnMe && !(viewer.canIssue && r.status === "APPROVED")) : [];

  const stock = await getRequestStock(viewer.organizationId, [...waiting, ...toIssue].map((r) => r.id));

  return (
    <DecisionQueue actions={[...waiting.map((r) => toAction(r, "decide")), ...toIssue.map((r) => toAction(r, "give out"))]}>
      <RequestsFrame
        viewer={viewer}
        title="Stock requests"
        description={
          waiting.length + toIssue.length > 0
            ? "Decide, then give out, from here. Oldest first."
            : "Ask for items from stock. Once approved, they are held for you, and you are told when they are ready."
        }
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
          <CalmCard title={`To decide (${waiting.length})`} data-testid="stock-to-decide">
            <ActTable step="decide" rows={waiting} stock={stock} empty="Nothing is waiting for you." />
          </CalmCard>
        ) : null}
        {viewer.canIssue ? (
          <CalmCard title={`To give out (${toIssue.length})`} data-testid="stock-to-give-out">
            <ActTable step="give out" rows={toIssue} stock={stock} empty="Nothing approved is waiting to be given out." />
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
    </DecisionQueue>
  );
}
