import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BellRing, ClipboardList, FilePlus2, Plus, Truck } from "lucide-react";

import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { PhonePageMenu } from "@/src/components/layout/phone-page-menu";
import { ClearLinks } from "@/src/core/dashboard/dashboard-spotlight";
import { DecisionQueue } from "@/src/core/dashboard/decision-queue";
import { todayIsoDate } from "@/src/lib/today";
import { RecordDraftQueue } from "@/src/modules/admin/components/record-draft-queue";
import { canSubmitAssetDrafts } from "@/src/modules/assets/authz/asset-draft-access";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { AssetCountFilters } from "@/src/modules/assets/components/asset-count-filters";
import { AttentionList } from "@/src/modules/assets/components/attention-list";
import { getAssetDrafts } from "@/src/modules/assets/data/asset-drafts";
import { getAttention } from "@/src/modules/assets/data/get-attention";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import { attentionCount, attentionViewFor } from "@/src/modules/assets/lib/attention";
import { OrdersView } from "@/src/modules/inventory/components/orders-view";
import { RequestsView } from "@/src/modules/inventory/components/requests-view";
import { requireRequestViewer } from "@/src/modules/inventory/data/get-requests";
import { getStockAccess } from "@/src/modules/inventory/data/inventory-access";
import { reorderHref } from "@/src/modules/inventory/lib/reorder";

export const metadata: Metadata = { title: "Needs attention" };
export const dynamic = "force-dynamic";

const TITLE = { all: "Needs attention", requests: "Stock requests", orders: "On order", entries: "New entries" } as const;

/** What waits for this person, most urgent first; and the requests, orders and new entries behind it. */
export default async function AttentionPage({ searchParams }: { searchParams: Promise<{ view?: string; order?: string; submitted?: string }> }) {
  const viewer = await requireRequestViewer();
  const [access, stock, params] = await Promise.all([getAssetAccess(), getStockAccess(), searchParams]);
  const attention = await getAttention(viewer, access, stock);
  const enters = access !== null && canSubmitAssetDrafts(access);
  const canReceive = stock?.can("inventory.receive") ?? false;
  const sees = Boolean(access?.can("view")) || stock !== null;
  const view = attentionViewFor(params.view, {
    all: sees,
    requests: viewer.canAsk || viewer.seesAll || attention.requests.length > 0,
    orders: stock !== null || attention.orders.length > 0,
    entries: enters,
  });
  if (!view) notFound();
  const drafts = view === "entries" && access ? await getAssetDrafts(access) : null;
  const waiting = attention.actions.length;
  const total = attentionCount(attention.items);
  const orders = params.order ? attention.orders.filter((order) => order.recordId === params.order) : attention.orders;
  const href = (key: string) => `/assets/attention?view=${key}`;
  const tabs = [
    ...(sees ? [{ key: "all", label: "Everything", count: total, href: "/assets/attention", active: view === "all", icon: BellRing, tone: "warning" as const, attention: true }] : []),
    ...(viewer.canAsk || viewer.seesAll ? [{ key: "requests", label: "Stock requests", count: waiting, href: href("requests"), active: view === "requests", icon: ClipboardList, tone: "info" as const }] : []),
    ...(stock || attention.orders.length ? [{ key: "orders", label: "On order", count: attention.orders.length, href: href("orders"), active: view === "orders", icon: Truck, tone: "info" as const }] : []),
    ...(enters ? [{ key: "entries", label: "New entries", count: attention.entries, href: href("entries"), active: view === "entries", icon: FilePlus2, tone: "info" as const }] : []),
  ];
  const description = {
    all: total ? `${total} ${total === 1 ? "thing needs" : "things need"} you. The most urgent comes first.` : "Nothing is waiting for you.",
    requests: waiting ? "Decide, then give out, from here. Oldest first." : "Ask for items from stock. Once approved, they are held for you, and you are told when they are ready.",
    orders: params.order ? "Receive what arrived. The rest stays on order until it comes." : "Approved orders with something still to arrive, the soonest needed first.",
    entries: "Equipment entered for the register. Someone other than the person who entered it approves it.",
  }[view];

  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PhonePageMenu />
      <PageHeader
        title={TITLE[view]}
        description={description}
        icon={BellRing}
        actions={
          view === "requests" && viewer.canAsk ? (
            <Button nativeButton={false} render={<Link href="/assets/inventory/requests/new" />}>
              <Plus />
              Ask for stock
            </Button>
          ) : view === "orders" && params.order ? (
            <Button variant="outline" nativeButton={false} render={<Link href={href("orders")} />}>
              All orders
            </Button>
          ) : view === "all" && attention.requisitionTypeId && attention.reorder.length > 1 ? (
            <Button variant="outline" nativeButton={false} render={<Link href={reorderHref(attention.requisitionTypeId, attention.reorder)} />}>
              Reorder all {attention.reorder.length}
            </Button>
          ) : undefined
        }
      />
      {tabs.length > 1 ? <AssetCountFilters items={tabs} variant="strip" ariaLabel="What needs attention" /> : null}
      <DecisionQueue actions={attention.actions}>
        {view === "all" ? (
          <div className="grid gap-4">
            {attention.items.length ? (
              <section aria-label="Needs attention" className="rounded-xl border bg-card shadow-card">
                <AttentionList items={attention.items} />
              </section>
            ) : (
              <HubEmptyState message="All clear. Nothing needs you right now." />
            )}
            {attention.clear.length ? <ClearLinks items={attention.clear} lead /> : null}
          </div>
        ) : view === "requests" ? (
          <RequestsView viewer={viewer} rows={attention.requests} />
        ) : view === "orders" ? (
          <OrdersView orders={orders} canReceive={canReceive} canOrder={attention.requisitionTypeId !== null} today={todayIsoDate()} />
        ) : drafts && access ? (
          // Each entry says for itself who may approve it: a register manager approves for their own registers.
          <RecordDraftQueue kind="ASSET" {...drafts} canApprove={false} viewerUserId={access.capabilities.userId} justSubmitted={params.submitted === "1"} />
        ) : null}
      </DecisionQueue>
    </PageShell>
  );
}
