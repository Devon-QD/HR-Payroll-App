import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { LayoutDashboard } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { ClearLinks } from "@/src/core/dashboard/dashboard-spotlight";
import { DecideButton, DecisionQueue } from "@/src/core/dashboard/decision-queue";
import { formatDisplayDate } from "@/src/lib/format";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { canSubmitAssetDrafts, entersAnyAsset } from "@/src/modules/assets/authz/asset-draft-access";
import { AssetSectionTabs } from "@/src/modules/assets/components/asset-section-tabs";
import { getAssetOverview, getStockOverview } from "@/src/modules/assets/data/get-resource-overview";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import { assetsToLookAt, overviewSummary } from "@/src/modules/assets/lib/resource-overview";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getRequisitionTypeId } from "@/src/modules/inventory/data/get-reorder";
import { listRequests, requireRequestViewer, type RequestRow } from "@/src/modules/inventory/data/get-requests";
import { reorderDetail, reorderHref } from "@/src/modules/inventory/lib/reorder";
import { askedOn, requestAction, requestActionId, type RequestStep } from "@/src/modules/inventory/lib/request-actions";
import { CountTile } from "@/src/modules/payroll/components/count-tile";
import { todayIsoDate } from "@/src/lib/today";
import { RegisterCards } from "@/src/modules/assets/components/register-parts";
import { getRegisterCards } from "@/src/modules/assets/data/get-register-cards";
import { getRegisterSupplies } from "@/src/modules/assets/data/get-register-supplies";
import { getStockAccess } from "@/src/modules/inventory/data/inventory-access";
import { listOpenOrders } from "@/src/modules/inventory/data/get-on-order";
import { leftOf } from "@/src/modules/inventory/lib/on-order";
import { OrderWhy } from "@/src/modules/inventory/components/order-why";

export const metadata: Metadata = { title: "Resources" };

const LISTED = 6;

function Card({ title, testId, action, children }: { title: string; testId: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="rounded-xl border bg-card shadow-card" data-testid={testId}>
      <div className="flex min-h-13 flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
        <h2 className="text-base font-semibold text-heading">{title}</h2>
        {action}
      </div>
      <ul className="divide-y">{children}</ul>
    </section>
  );
}

const textLink = "text-sm font-medium text-primary underline-offset-4 hover:underline";

/** Resources: what to order first, then who is waiting, then the assets to look at. */
export default async function ResourceOverviewPage() {
  const [capabilities, enabled, organizationId] = await Promise.all([getUserCapabilities(), isFeatureEnabled("assets"), getSessionOrganizationId()]);
  if (!capabilities) redirect("/login");
  if (!enabled || !organizationId) notFound();
  const [assetAccess, stockAccess] = await Promise.all([getAssetAccess(), getStockAccess()]);
  const hasAssets = Boolean(assetAccess?.can("view"));
  // From a stock role, for everything; or from a register, for the stock it looks after.
  const hasStock = stockAccess !== null;
  if (!hasAssets && !hasStock) notFound();

  const canIssue = (stockAccess?.can("inventory.issue") ?? false) || (assetAccess?.can("assign") ?? false);
  const canReceive = stockAccess?.can("inventory.receive") ?? false;
  const canCount = (stockAccess?.can("inventory.stocktake") ?? false) || Boolean(assetAccess?.can("edit"));
  const equipment = assetAccess !== null && entersAnyAsset(assetAccess);
  const [assets, stock, requests, requisitionTypeId, orders] = await Promise.all([
    hasAssets && assetAccess ? getAssetOverview(organizationId, assetAccess) : null,
    stockAccess ? getStockOverview(organizationId, stockAccess.within("inventory.view")) : null,
    hasStock ? requireRequestViewer().then(listRequests) : null,
    hasStock ? getRequisitionTypeId() : null,
    hasStock || equipment ? listOpenOrders(organizationId, { within: stockAccess ? stockAccess.within("inventory.view") : [], equipment }) : [],
  ]);

  const cards = hasAssets && assetAccess ? await getRegisterCards(assetAccess, stockAccess, await getRegisterSupplies(stockAccess)) : [];

  const reorder = stock?.reorder ?? [];
  // Oldest first, as on Stock requests.
  const toDecide = (requests ?? []).filter((r) => r.waitingOnMe).reverse();
  const toIssue = (requests ?? []).filter((r) => r.status === "APPROVED" && r.handles).reverse();
  const waiting: { request: RequestRow; step: RequestStep }[] = [
    ...toDecide.map((request) => ({ request, step: "decide" as const })),
    ...toIssue.map((request) => ({ request, step: "give out" as const })),
  ];
  const look = assets ? assetsToLookAt(assets.figures, todayIsoDate()) : { rows: [], clear: [] };
  const clear = [
    ...(stock && reorder.length === 0 ? [{ id: "stock", label: "No stock to reorder", href: "/assets/inventory" }] : []),
    ...(requests && waiting.length === 0 ? [{ id: "requests", label: "No requests waiting for you", href: "/assets/inventory/requests" }] : []),
    ...look.clear,
  ];

  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PageHeader
        title="Resources"
        description={overviewSummary({ reorder: reorder.length, decide: toDecide.length, giveOut: toIssue.length })}
        icon={LayoutDashboard}
        actions={
          <nav aria-label="Quick actions" className="flex flex-wrap gap-2" data-testid="overview-quick-actions">
            {canIssue ? (
              <Button nativeButton={false} render={<Link href="/assets/inventory/quick" />}>
                Give out
              </Button>
            ) : null}
            {canReceive || (assetAccess && canSubmitAssetDrafts(assetAccess)) ? (
              <Button variant="outline" nativeButton={false} render={<Link href="/assets/add" />}>
                Add
              </Button>
            ) : null}
            {canCount ? (
              <Button variant="outline" nativeButton={false} render={<Link href="/assets/count" />}>
                Count
              </Button>
            ) : null}
          </nav>
        }
      />
      {hasAssets && assetAccess ? <AssetSectionTabs access={assetAccess} current="overview" /> : null}

      <DecisionQueue actions={waiting.map(({ request, step }) => requestAction(request, step))}>
        <div className="grid gap-4" data-testid="resource-overview">
          <RegisterCards cards={cards} />
          {reorder.length > 0 ? (
            <Card
              title={`Reorder ${reorder.length}`}
              testId="overview-reorder"
              action={
                requisitionTypeId && reorder.length > 1 ? (
                  <Button size="sm" variant="outline" nativeButton={false} render={<Link href={reorderHref(requisitionTypeId, reorder)} />}>
                    {reorder.length === 2 ? "Reorder both" : `Reorder all ${reorder.length}`}
                  </Button>
                ) : null
              }
            >
              {reorder.slice(0, LISTED).map((item) => (
                <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                  <span className="min-w-0 flex-1 basis-48">
                    <Link href={`/assets/inventory?item=${item.id}`} className="block font-medium break-words text-heading underline-offset-4 hover:underline">
                      {item.name}
                    </Link>
                    <span className="block text-sm text-muted-foreground">{reorderDetail(item)}</span>
                    <OrderWhy advice={item.advice} />
                  </span>
                  <Badge variant={item.stock === "reorder" ? "warning" : "destructive"}>{item.stock === "out" ? "Out of stock" : item.stock === "critical" ? "Critical" : "Low"}</Badge>
                  {requisitionTypeId ? (
                    <Button size="sm" className="max-md:h-10" nativeButton={false} aria-label={`Reorder ${item.name}`} render={<Link href={reorderHref(requisitionTypeId, [item])} />}>
                      {item.suggested ? `Reorder ${item.suggested}` : "Reorder"}
                    </Button>
                  ) : null}
                </li>
              ))}
              {reorder.length > LISTED ? (
                <li className="px-4 py-3">
                  <Link href="/assets/inventory?status=attention" className={textLink}>
                    See all {reorder.length}
                  </Link>
                </li>
              ) : null}
            </Card>
          ) : null}

          {orders.length > 0 ? (
            <Card title={`On order ${orders.length}`} testId="overview-orders" action={<Link href="/assets/inventory/orders" className={textLink}>See all</Link>}>
              {orders.slice(0, LISTED).map((order) => {
                const coming = order.lines.filter((line) => leftOf(line) > 0);
                return (
                  <li key={order.recordId} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                    <span className="min-w-0 flex-1 basis-48">
                      <span className="block font-medium break-words text-heading">{coming.length === 1 ? coming[0]!.name : `${coming[0]!.name} and ${coming.length - 1} more`}</span>
                      <span className="block text-sm break-words text-muted-foreground">
                        {[order.reference, order.supplier, order.neededBy ? `needed by ${formatDisplayDate(order.neededBy)}` : null].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    {canReceive || equipment ? (
                      <Button size="sm" variant="outline" className="max-md:h-10" nativeButton={false} aria-label={`Receive ${order.reference}`} render={<Link href={`/assets/inventory/orders?order=${order.recordId}`} />}>
                        Receive
                      </Button>
                    ) : null}
                  </li>
                );
              })}
            </Card>
          ) : null}

          <div className="grid items-start gap-4 lg:grid-cols-2">
            {waiting.length > 0 ? (
              <Card title="Requests" testId="overview-requests" action={<Link href="/assets/inventory/requests" className={textLink}>See all</Link>}>
                {waiting.slice(0, LISTED).map(({ request, step }) => (
                  <li key={requestActionId(request, step)} className="flex items-center gap-3 px-4 py-3">
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium break-words text-heading">{request.forName}</span>
                      <span className="block text-sm break-words text-muted-foreground">
                        {request.items} · {step === "decide" ? `asked ${askedOn(request)}` : "approved"}
                      </span>
                    </span>
                    <DecideButton id={requestActionId(request, step)} name={request.forName} label={step === "decide" ? "Decide" : "Give out"} />
                  </li>
                ))}
              </Card>
            ) : null}
            {look.rows.length > 0 ? (
              <Card title="Assets to look at" testId="overview-assets" action={<Link href="/assets" className={textLink}>Open register</Link>}>
                {look.rows.map((row) => (
                  <li key={row.id} className="flex items-center gap-3 px-4 py-3">
                    <CountTile tone={row.tone} count={row.count} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-heading">{row.title}</span>
                      <span className="block text-sm text-muted-foreground">{row.detail}</span>
                    </span>
                    <Link href={row.href} aria-label={`${row.action}: ${row.title}`} className={`${textLink} shrink-0`}>
                      {row.action}
                    </Link>
                  </li>
                ))}
              </Card>
            ) : null}
          </div>

          {assets && assets.repairs.length > 0 ? (
            <div id="out-for-repair" className="scroll-mt-24">
              <Card title="Out for repair" testId="overview-repairs">
                {assets.repairs.slice(0, LISTED).map((row) => (
                  <li key={row.key} className="flex items-center gap-3 px-4 py-3">
                    <Link href={row.href} className="min-w-0 flex-1 underline-offset-4 hover:underline">
                      <span className="block font-medium break-words text-heading">{row.title}</span>
                      <span className="block text-sm text-muted-foreground">{row.detail}</span>
                    </Link>
                    {row.badge ? <Badge variant="destructive">{row.badge}</Badge> : null}
                  </li>
                ))}
                {assets.repairs.length > LISTED ? (
                  <li className="px-4 py-3">
                    <Link href="/assets?status=IN_REPAIR" className={textLink}>{`See all ${assets.repairs.length}`}</Link>
                  </li>
                ) : null}
              </Card>
            </div>
          ) : null}

          {/* Due soon, one by one: each opens its asset. */}
          {assets && assets.maintenance.length > 0 ? (
            <Card title="Maintenance due" testId="overview-maintenance">
              {assets.maintenance.slice(0, LISTED).map((row) => (
                <li key={row.key} className="flex items-center gap-3 px-4 py-3">
                  <Link href={row.href} className="min-w-0 flex-1 underline-offset-4 hover:underline">
                    <span className="block font-medium text-heading">{row.title}</span>
                    <span className="block text-sm text-muted-foreground">{row.detail}</span>
                  </Link>
                  <Badge variant={row.tone === "warning" ? "warning" : "info"}>{row.tone === "warning" ? "Overdue" : "Due soon"}</Badge>
                </li>
              ))}
            </Card>
          ) : null}

          {clear.length > 0 ? <ClearLinks items={clear} lead /> : null}
        </div>
      </DecisionQueue>
    </PageShell>
  );
}
