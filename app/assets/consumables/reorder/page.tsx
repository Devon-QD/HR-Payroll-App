import type { Metadata } from "next";
import { ShoppingCart } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { WorkspaceEntityTabs } from "@/src/components/layout/workspace-entity-tabs";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { AssetSectionTabs } from "@/src/modules/assets/components/asset-section-tabs";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import { formatMoney } from "@/src/modules/consumables/components/consumables-ui";
import { ReorderBuilder } from "@/src/modules/consumables/components/reorder-builder";
import { consumablesNavAccess, requireConsumablesView } from "@/src/modules/consumables/data/consumables-access";
import { getConsumablesSettings } from "@/src/modules/consumables/data/consumables-settings";
import { getReorderList, listOrders, type OrderListRow } from "@/src/modules/consumables/data/get-orders";
import { isOrderLate, ORDER_STATUS_LABELS, ORDER_STATUS_TONE } from "@/src/modules/consumables/lib/order-rules";

export const metadata: Metadata = { title: "Reorder supplies" };
export const dynamic = "force-dynamic";

const todayTT = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Port_of_Spain" }).format(new Date());

export default async function ReorderPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const [access, params] = await Promise.all([requireConsumablesView(), searchParams]);
  const tab = params.tab === "orders" || params.tab === "closed" || !access.canManage ? (params.tab === "closed" ? "closed" : "orders") : "list";
  const [reorder, open, closed, settings] = await Promise.all([
    tab === "list" ? getReorderList(access.organizationId) : Promise.resolve(null),
    listOrders(access.organizationId, access.capabilities.userId, { open: true }),
    tab === "closed" ? listOrders(access.organizationId, access.capabilities.userId, { open: false }) : Promise.resolve([]),
    getConsumablesSettings(access.organizationId),
  ]);
  const toApprove = open.filter((o) => o.status === "SUBMITTED" && !o.mine).length;
  const today = todayTT();

  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PageHeader
        title="Reorder"
        description="What has reached its reorder point, and the orders on their way. Orders over the approval limit need a second person."
        icon={ShoppingCart}
      />
      <AssetSectionTabs access={consumablesNavAccess(access)} current="consumables" />
      <WorkspaceEntityTabs
        ariaLabel="Reorder views"
        className="-mt-3 border-b-0 pb-0 sm:-mt-5"
        tabs={[
          ...(access.canManage
            ? [{ id: "list", href: "/assets/consumables/reorder", label: reorder ? `To order (${reorder.lines.length})` : "To order", current: tab === "list" }]
            : []),
          { id: "orders", href: "/assets/consumables/reorder?tab=orders", label: `Open orders (${open.length})`, current: tab === "orders" },
          { id: "closed", href: "/assets/consumables/reorder?tab=closed", label: "Closed", current: tab === "closed" },
        ]}
      />
      <div className="mt-5">
        {tab === "list" && reorder ? (
          <ReorderBuilder data={reorder} autoApproveUpTo={settings.autoApproveUpTo} />
        ) : (
          <>
            {tab === "orders" && toApprove ? (
              <p className="mb-3 rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning-ink">
                {toApprove} order{toApprove === 1 ? "" : "s"} waiting for you to approve.
              </p>
            ) : null}
            <OrdersTable rows={tab === "closed" ? closed : open} today={today} />
          </>
        )}
      </div>
    </PageShell>
  );
}

function OrdersTable({ rows, today }: { rows: OrderListRow[]; today: string }) {
  return (
    <DataTable
      caption="Orders"
      rows={rows}
      getRowId={(r) => r.id}
      rowHref={(r) => `/assets/consumables/orders/${r.id}`}
      rowLabel={(r) => `Open order ${r.number}`}
      empty={<EmptyState variant="dashed" description="No orders here." />}
      columns={[
        { id: "number", header: "Order", card: "title", mono: true, cell: (r) => r.number },
        { id: "supplier", header: "Supplier", cell: (r) => r.supplierName },
        { id: "store", header: "Store", hideBelow: "lg", cell: (r) => r.storeName },
        {
          id: "status",
          header: "Status",
          card: "badges",
          cell: (r) => (
            <span className="flex flex-wrap gap-1">
              <Badge variant={ORDER_STATUS_TONE[r.status]}>{ORDER_STATUS_LABELS[r.status]}</Badge>
              {isOrderLate(r.status, r.expectedOn, today) ? <Badge variant="destructive">Late</Badge> : null}
            </span>
          ),
        },
        { id: "expected", header: "Expected", hideBelow: "md", cell: (r) => (r.expectedOn ? formatDisplayDate(r.expectedOn) : "—") },
        { id: "items", header: "Items", align: "end", hideBelow: "md", cell: (r) => `${r.units} (${r.lineCount} line${r.lineCount === 1 ? "" : "s"})` },
        { id: "total", header: "Total", align: "end", cellClassName: "tabular-nums", cell: (r) => formatMoney(r.total) },
        {
          id: "by",
          header: "Asked for by",
          hideBelow: "xl",
          cell: (r) => (
            <span>
              {r.requestedBy ?? "—"}
              {r.submittedAt ? <span className="block text-xs text-muted-foreground">{formatDisplayDate(r.submittedAt)}</span> : null}
            </span>
          ),
        },
      ]}
    />
  );
}

