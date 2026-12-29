import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { CalmCard } from "@/src/components/record/detail";
import { DecideButton } from "@/src/core/dashboard/decision-queue";
import { formatDisplayDate } from "@/src/lib/format";
import { isoDateInTimeZone } from "@/src/lib/today";
import { getRequestStock } from "@/src/modules/inventory/data/get-request-stock";
import type { RequestRow, RequestViewer } from "@/src/modules/inventory/data/get-requests";
import { askedOn, requestActionId } from "@/src/modules/inventory/lib/request-actions";
import type { RequestLineStock } from "@/src/modules/inventory/lib/request-stock";
import { REQUEST_STATUS_LABELS, REQUEST_STATUS_TONE } from "@/src/modules/inventory/lib/requests";

const TONE = { ok: "", low: "text-warning-ink", short: "font-medium text-destructive" } as const;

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
          cell: (r) => <DecideButton id={requestActionId(r, step)} name={r.forName} label={step === "decide" ? "Decide" : "Give out"} />,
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

/** Requests waiting on this person, oldest first. */
export function requestsToAct(viewer: RequestViewer, rows: readonly RequestRow[]): { waiting: RequestRow[]; toIssue: RequestRow[] } {
  return {
    waiting: rows.filter((r) => r.waitingOnMe).reverse(),
    toIssue: viewer.canIssue ? rows.filter((r) => r.status === "APPROVED" && r.handles).reverse() : [],
  };
}

/** Stock requests: to decide, to give out, this person's own, and everyone else's. Inside a DecisionQueue. */
export async function RequestsView({ viewer, rows }: { viewer: RequestViewer; rows: RequestRow[] }) {
  const { waiting, toIssue } = requestsToAct(viewer, rows);
  const mine = rows.filter((r) => r.mine);
  const others = viewer.seesAll ? rows.filter((r) => !r.mine && !r.waitingOnMe && !(r.handles && r.status === "APPROVED")) : [];
  const stock = await getRequestStock(viewer.organizationId, [...waiting, ...toIssue].map((r) => r.id));
  return (
    <div className="grid gap-5">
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
    </div>
  );
}
