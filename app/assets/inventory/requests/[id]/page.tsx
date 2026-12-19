import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import Link from "@/src/components/app/link";
import { DataTable } from "@/src/components/app/collection";
import { CalmCard, DetailItem, DetailList } from "@/src/components/record/detail";
import { formatDisplayDate, formatDisplayDateTime } from "@/src/lib/format";
import { isoDateInTimeZone } from "@/src/lib/today";
import { GovernedRequestSection } from "@/src/modules/governance/components/governed-request-section";
import { RequestActions } from "@/src/modules/inventory/components/request-forms";
import { RequestsFrame } from "@/src/modules/inventory/components/requests-frame";
import { getRequestDetail, requireRequestViewer } from "@/src/modules/inventory/data/get-requests";
import { REQUEST_STATUS_LABELS, REQUEST_STATUS_TONE } from "@/src/modules/inventory/lib/requests";

export const metadata: Metadata = { title: "Stock request" };
export const dynamic = "force-dynamic";

export default async function StockRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const [viewer, { id }] = await Promise.all([requireRequestViewer(), params]);
  const r = await getRequestDetail(viewer, id);
  if (!r) notFound();
  const route = r.governed ? "Its Workflow Studio route decides it." : "Whoever issues stock decides it.";

  return (
    <RequestsFrame viewer={viewer} title={`Stock request ${r.number}`} description={`For ${r.forName}. ${route}`}>
      <CalmCard
        title="The request"
        meta={<Badge variant={REQUEST_STATUS_TONE[r.status]} data-testid="request-status">{REQUEST_STATUS_LABELS[r.status]}</Badge>}
      >
        <DetailList columns={3}>
          <DetailItem label="For" value={r.forName} />
          <DetailItem label="Asked by" value={r.requestedBy ? `${r.requestedBy}, ${formatDisplayDateTime(r.createdAt)}` : formatDisplayDateTime(r.createdAt)} />
          <DetailItem label="Needed by" value={r.neededBy ? formatDisplayDate(r.neededBy.toISOString().slice(0, 10)) : null} empty="Not given" />
          <DetailItem label="Collect from" value={r.from ?? "Anywhere that has it"} />
          {r.decidedBy ? <DetailItem label={r.status === "REJECTED" ? "Declined by" : "Decided by"} value={`${r.decidedBy}${r.decidedAt ? `, ${formatDisplayDateTime(r.decidedAt)}` : ""}`} /> : null}
          {r.decisionNote ? <DetailItem label="Note" value={r.decisionNote} /> : null}
          {r.reason ? <DetailItem label="What it is for" value={r.reason} span="full" /> : null}
        </DetailList>
        <div className="mt-4">
          <RequestActions requestId={r.id} number={r.number} forName={r.forName} may={r.may} />
        </div>
      </CalmCard>

      <CalmCard title="Items">
        <DataTable
          caption="Items"
          rows={r.lines}
          getRowId={(l) => l.id}
          columns={[
            {
              id: "item",
              header: "Item",
              cell: (l) => (
                <span className="flex flex-col">
                  {viewer.inventory ? (
                    <Link href={`/assets/inventory/items/${l.itemId}`} className="font-medium text-foreground underline-offset-2 hover:underline">
                      {l.name}
                    </Link>
                  ) : (
                    <span className="font-medium text-foreground">{l.name}</span>
                  )}
                  <span className="text-xs text-muted-foreground">{l.sku}</span>
                </span>
              ),
            },
            { id: "asked", header: "Asked for", align: "end", cell: (l) => l.asked },
            { id: "held", header: "Held", align: "end", hideBelow: "sm", cell: (l) => (l.held ? <span title={l.heldAt.join(", ")}>{l.held}</span> : "—") },
            { id: "issued", header: "Given out", align: "end", cell: (l) => l.issued ?? "—" },
            {
              id: "waiting",
              header: "Waiting",
              align: "end",
              hideBelow: "md",
              cell: (l) => (r.status === "APPROVED" && l.waiting > 0 ? <span className="text-warning-ink">{l.waitingLabel} ({l.availableNow} free now)</span> : "—"),
            },
          ]}
        />
      </CalmCard>

      {r.workflow ? <GovernedRequestSection workflow={r.workflow} people={[]} /> : null}

      {r.movements.length > 0 ? (
        <CalmCard title="Stock movements">
          <ul className="divide-y text-sm" data-testid="request-movements">
            {r.movements.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 py-2">
                {viewer.inventory ? (
                  <Link href={`/assets/inventory/movements/${m.id}`} className="font-medium underline-offset-2 hover:underline">
                    {m.number}
                  </Link>
                ) : (
                  <span className="font-medium">{m.number}</span>
                )}
                <span className="text-muted-foreground">
                  {m.label} · {formatDisplayDate(isoDateInTimeZone(m.at))}
                </span>
              </li>
            ))}
          </ul>
        </CalmCard>
      ) : null}
    </RequestsFrame>
  );
}
