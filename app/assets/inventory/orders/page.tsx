import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PackageCheck, Truck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { entersAnyAsset } from "@/src/modules/assets/authz/asset-draft-access";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { CloseOrderLine } from "@/src/modules/inventory/components/close-order-line";
import { listOpenOrders, type OpenOrder, type OpenOrderLine } from "@/src/modules/inventory/data/get-on-order";
import { getRequisitionTypeId } from "@/src/modules/inventory/data/get-reorder";
import { getStockAccess } from "@/src/modules/inventory/data/inventory-access";
import { quantityLabel } from "@/src/modules/inventory/lib/levels";
import { leftOf } from "@/src/modules/inventory/lib/on-order";

export const metadata: Metadata = { title: "On order" };
export const dynamic = "force-dynamic";

/** Approved orders still to arrive: receive all or part of each, supplies and equipment together. */
export default async function OnOrderPage({ searchParams }: { searchParams: Promise<{ order?: string }> }) {
  if (!(await getUserCapabilities())) redirect("/login");
  const [enabled, stock, assets, params, typeId] = await Promise.all([isFeatureEnabled("assets"), getStockAccess(), getAssetAccess(), searchParams, getRequisitionTypeId()]);
  const equipment = assets !== null && entersAnyAsset(assets);
  const organizationId = stock?.organizationId ?? assets?.organizationId;
  if (!enabled || !organizationId || (!stock && !equipment)) notFound();
  const canReceive = stock?.can("inventory.receive") ?? false;
  const orders = await listOpenOrders(organizationId, {
    within: stock ? stock.within(canReceive ? "inventory.receive" : "inventory.view") : [],
    equipment,
    recordId: params.order,
  });
  const today = todayIsoDate();
  return (
    <PageShell size="lg">
      <PageHeader
        title="On order"
        description={params.order ? "Receive what arrived. The rest stays on order until it comes." : "Approved orders with something still to arrive, the soonest needed first."}
        icon={Truck}
        actions={
          params.order ? (
            <Button variant="outline" nativeButton={false} render={<Link href="/assets/inventory/orders" />}>
              All orders
            </Button>
          ) : null
        }
      />
      {orders.length === 0 ? (
        <HubEmptyState message={typeId ? "Nothing is on order. Reorder low stock from Overview; once the requisition is approved, it waits here until it arrives." : "Nothing is on order. Orders come from approved requisitions in the Registry. Ask a Registry manager to switch on the Requisition type if you don't have it."} />
      ) : (
        <div className="mt-4 grid gap-4" data-testid="open-orders">
          {orders.map((order) => (
            <Order key={order.recordId} order={order} canReceive={canReceive} today={today} />
          ))}
        </div>
      )}
    </PageShell>
  );
}

function Order({ order, canReceive, today }: { order: OpenOrder; canReceive: boolean; today: string }) {
  const supplies = order.lines.some((l) => !l.isEquipment && leftOf(l) > 0);
  const late = order.neededBy !== null && order.neededBy < today && order.lines.some((l) => leftOf(l) > 0);
  return (
    <section className="rounded-xl border bg-card" data-testid="open-order" aria-label={`Order ${order.reference}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-3">
        <div className="min-w-0 flex-1 basis-56">
          <h2 className="font-semibold break-words text-heading">
            <Link href={`/registry/approvals/${order.recordId}`} className="underline-offset-4 hover:underline">
              {order.reference}
            </Link>
          </h2>
          <p className="text-sm text-muted-foreground">
            {[order.supplier, order.requestedBy ? `asked for by ${order.requestedBy}` : null, order.neededBy ? `needed by ${formatDisplayDate(order.neededBy)}` : null].filter(Boolean).join(" · ") || "Approved"}
          </p>
        </div>
        {late ? <Badge variant="warning">Late</Badge> : null}
        {canReceive && supplies ? (
          <Button className="max-md:h-11 max-md:w-full" nativeButton={false} render={<Link href={`/assets/inventory/receive?order=${order.recordId}`} />}>
            <PackageCheck data-icon="inline-start" />
            Receive supplies
          </Button>
        ) : null}
      </div>
      <ul className="divide-y">
        {order.lines.map((line) => (
          <Line key={line.id} line={line} canReceive={canReceive} />
        ))}
      </ul>
    </section>
  );
}

function Line({ line, canReceive }: { line: OpenOrderLine; canReceive: boolean }) {
  const left = leftOf(line);
  const n = (quantity: number) => quantityLabel(quantity, line.unit);
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3" data-testid="order-line">
      <span className="min-w-0 flex-1 basis-56">
        <span className="block font-medium break-words text-heading">{line.name}</span>
        <span className="block text-sm text-muted-foreground">
          {line.closed ? `${n(line.arrived)} of ${n(line.ordered)} arrived. The rest is not coming.` : left > 0 ? `${n(left)} to come${line.arrived > 0 ? ` · ${n(line.arrived)} of ${n(line.ordered)} arrived` : ""}` : `All arrived${line.arrived > line.ordered ? ` · ${n(line.arrived - line.ordered)} more than ordered` : ""}`}
          {line.toCheck > 0 ? ` · ${n(line.toCheck)} waiting for a second person` : ""}
        </span>
      </span>
      {line.isEquipment && left > 0 ? (
        <span className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" className="max-md:h-10" nativeButton={false} render={<Link href={`/assets/receive?order=${line.id}`} />}>
            Enter serial numbers
          </Button>
          <Button size="sm" variant="ghost" className="max-md:h-10" nativeButton={false} render={<Link href={`/assets/new?order=${line.id}`} />}>
            Enter one
          </Button>
        </span>
      ) : null}
      {(line.isEquipment || canReceive) && (line.closed || left > 0) ? <CloseOrderLine lineId={line.id} name={line.name} closed={line.closed} /> : null}
    </li>
  );
}
