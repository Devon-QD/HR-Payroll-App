import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ScanBarcode } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { APP_TIME_ZONE } from "@/src/lib/today";
import { QuickStockScreen } from "@/src/modules/inventory/components/quick-stock-screen";
import { NO_ASSET_WHERE } from "@/src/modules/assets/authz/asset-scope";
import { unionWithin } from "@/src/modules/inventory/lib/stock-registers";
import { requireStockPage } from "@/src/modules/inventory/data/inventory-access";
import { getQuickStockOptions } from "@/src/modules/inventory/data/get-quick-stock";

export const metadata: Metadata = { title: "Quick issue and receive" };
export const dynamic = "force-dynamic";

export default async function QuickStockPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const [access, params] = await Promise.all([requireStockPage(), searchParams]);
  const canIssue = access.can("inventory.issue");
  const canReceive = access.can("inventory.receive");
  if (!canIssue && !canReceive) notFound();
  const options = await getQuickStockOptions(access.organizationId, new Date(), {
    within: unionWithin(access.within("inventory.issue"), access.within("inventory.receive")),
    visibleAssets: access.assets?.where("view") ?? NO_ASSET_WHERE,
  });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE }).format(new Date());
  const initialMode = (params.mode === "receive" && canReceive) || !canIssue ? "receive" : "issue";
  return (
    <PageShell size="lg">
      <PageHeader
        title="Quick issue and receive"
        description="Type a model number, item, machine, person or department. Choose the exact machine a toner goes into."
        icon={ScanBarcode}
      />
      <QuickStockScreen options={options} today={today} canIssue={canIssue} canReceive={canReceive} showCost={access.can("inventory.cost.view")} initialMode={initialMode} />
    </PageShell>
  );
}
