import type { Metadata } from "next";
import { ClipboardCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { AssetSectionTabs } from "@/src/modules/assets/components/asset-section-tabs";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import { StartCountForm } from "@/src/modules/consumables/components/count-sheet";
import { consumablesNavAccess, requireConsumablesView } from "@/src/modules/consumables/data/consumables-access";
import { listCounts } from "@/src/modules/consumables/data/get-counts";
import { listStores } from "@/src/modules/consumables/data/stock-facts";
import { COUNT_STATUS_LABELS } from "@/src/modules/consumables/lib/count-rules";

export const metadata: Metadata = { title: "Stock counts" };
export const dynamic = "force-dynamic";

const TONE: Record<string, "warning" | "info" | "success" | "secondary"> = { OPEN: "info", SUBMITTED: "warning", APPROVED: "success", CANCELLED: "secondary" };

export default async function CountsPage() {
  const access = await requireConsumablesView();
  const [counts, stores] = await Promise.all([listCounts(access.organizationId), listStores(access.organizationId)]);
  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PageHeader
        title="Stock counts"
        description="Count what is really on a store's shelves. Someone else approves, and any difference becomes a correction with its reason."
        icon={ClipboardCheck}
      />
      <AssetSectionTabs access={consumablesNavAccess(access)} current="consumables" />
      {access.canManage ? (
        <div className="mb-4">
          <StartCountForm stores={stores} />
        </div>
      ) : null}
      <DataTable
        caption="Stock counts"
        rows={counts}
        getRowId={(c) => c.id}
        rowHref={(c) => `/assets/consumables/counts/${c.id}`}
        rowLabel={(c) => `Open the count of ${c.storeName}`}
        empty={<EmptyState variant="dashed" description="No counts yet." />}
        columns={[
          { id: "store", header: "Store", card: "title", cell: (c) => c.storeName },
          { id: "status", header: "Status", card: "badges", cell: (c) => <Badge variant={TONE[c.status] ?? "secondary"}>{COUNT_STATUS_LABELS[c.status] ?? c.status}</Badge> },
          { id: "progress", header: "Counted", align: "end", cell: (c) => `${c.counted} of ${c.lines}` },
          { id: "diff", header: "Differences", align: "end", cell: (c) => (c.differences ? <Badge variant="warning">{c.differences}</Badge> : "0") },
          {
            id: "started",
            header: "Started",
            card: "subtitle",
            cell: (c) => (
              <span>
                {formatDisplayDate(c.startedAt)}
                {c.startedBy ? <span className="block text-xs text-muted-foreground">{c.startedBy}</span> : null}
              </span>
            ),
          },
        ]}
      />
    </PageShell>
  );
}
