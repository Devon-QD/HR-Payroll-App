import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ScanBarcode } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { APP_TIME_ZONE } from "@/src/lib/today";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { NO_ASSET_WHERE } from "@/src/modules/assets/authz/asset-scope";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { QuickStockScreen, type CounterMode } from "@/src/modules/inventory/components/quick-stock-screen";
import { getTodaysTickets } from "@/src/modules/inventory/data/get-handouts";
import { getStockAccess } from "@/src/modules/inventory/data/inventory-access";
import { getQuickStockOptions } from "@/src/modules/inventory/data/get-quick-stock";
import { unionWithin } from "@/src/modules/inventory/lib/stock-registers";

export const metadata: Metadata = { title: "Quick issue and receive" };
export const dynamic = "force-dynamic";

/** The counter: whoever gives out equipment, stock, or both, sees only what they look after. */
export default async function QuickStockPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const capabilities = await getUserCapabilities();
  if (!capabilities) redirect("/login");
  const [enabled, stock, assets, params] = await Promise.all([isFeatureEnabled("assets"), getStockAccess(), getAssetAccess(), searchParams]);
  const organizationId = stock?.organizationId ?? assets?.organizationId;
  if (!enabled || !organizationId) notFound();
  const canIssue = stock?.can("inventory.issue") ?? false;
  const canReceive = stock?.can("inventory.receive") ?? false;
  const canAssign = assets?.can("assign") ?? false;
  if (!canIssue && !canReceive && !canAssign) notFound();

  const modes: CounterMode[] = [
    ...(canIssue || canAssign ? (["issue"] as const) : []),
    ...(canIssue || canReceive || canAssign ? (["return"] as const) : []),
    ...(canReceive ? (["receive"] as const) : []),
  ];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE }).format(new Date());
  const [options, tickets] = await Promise.all([
    getQuickStockOptions(organizationId, new Date(), {
      within: stock ? unionWithin(stock.within("inventory.issue"), stock.within("inventory.receive")) : [],
      visibleAssets: assets?.where("view") ?? NO_ASSET_WHERE,
      assignable: canAssign ? assets!.where("assign") : null,
      requests: canIssue && stock?.within("inventory.issue") === null,
    }),
    getTodaysTickets(organizationId, capabilities.userId, today),
  ]);
  return (
    <PageShell size="lg">
      <PageHeader
        title="Quick issue and receive"
        description="Give out equipment and supplies together. Scan or type an item, asset number, person or department."
        icon={ScanBarcode}
      />
      <QuickStockScreen
        options={options}
        today={today}
        modes={modes}
        initialMode={modes.find((mode) => mode === params.mode) ?? modes[0]}
        showCost={stock?.can("inventory.cost.view") ?? false}
        tickets={tickets}
      />
    </PageShell>
  );
}
