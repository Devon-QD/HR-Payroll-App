import { Button } from "@/components/ui/button";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AlertTriangle, Boxes, CalendarClock, ChevronRight, LayoutDashboard, Layers, PackageOpen, PackageX, TrendingDown, UserRound, UserRoundMinus, Wrench } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import Link from "@/src/components/app/link";
import { EmptyState } from "@/src/components/app/states/states";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { AssetCountFilters, type AssetCountFilter } from "@/src/modules/assets/components/asset-count-filters";
import { AssetSectionTabs } from "@/src/modules/assets/components/asset-section-tabs";
import { getAssetOverview, getStockOverview, mergeAttention, type AttentionRow } from "@/src/modules/assets/data/get-resource-overview";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export const metadata: Metadata = { title: "Resources" };

const BADGE: Record<AttentionRow["tone"], "destructive" | "warning" | "info"> = { danger: "destructive", warning: "warning", info: "info" };

export default async function ResourceOverviewPage() {
  const [capabilities, enabled, organizationId] = await Promise.all([getUserCapabilities(), isFeatureEnabled("assets"), getSessionOrganizationId()]);
  if (!capabilities) redirect("/login");
  if (!enabled || !organizationId) notFound();
  const assetAccess = await getAssetAccess();
  const hasAssets = Boolean(assetAccess?.can("view"));
  const hasStock = capabilities.can("inventory.view");
  if (!hasAssets && !hasStock) notFound();

  const [assets, stock] = await Promise.all([
    hasAssets && assetAccess ? getAssetOverview(organizationId, assetAccess) : Promise.resolve(null),
    hasStock ? getStockOverview(organizationId) : Promise.resolve(null),
  ]);
  const attention = mergeAttention(stock?.list ?? [], assets?.assets ?? [], assets?.maintenance ?? [], assets?.leavers ?? []);

  const assetFigures: AssetCountFilter[] = assets
    ? [
        { key: "all", tone: "default", icon: Layers, label: "Registered assets", count: assets.figures.total, href: "/assets", active: false },
        { key: "assigned", tone: "info", icon: UserRound, label: "Assigned", count: assets.figures.assigned, href: "/assets?status=ASSIGNED", active: false },
        { key: "available", tone: "success", icon: PackageOpen, label: "Available", count: assets.figures.available, href: "/assets?status=AVAILABLE", active: false },
        { key: "repair", tone: "warning", icon: Wrench, label: "In repair", count: assets.figures.inRepair, href: "/assets?status=IN_REPAIR", active: false, attention: true },
        { key: "attention", tone: "warning", icon: AlertTriangle, label: "Need attention", count: assets.figures.attention, href: "/assets?attention=required", active: false, attention: true, hint: "Warranty expired or ending within 90 days, or a loan overdue" },
        { key: "maintenance", tone: "warning", icon: CalendarClock, label: "Maintenance due", count: assets.figures.maintenanceDue, href: "#overview-attention", active: false, attention: true, hint: "Overdue or due within 30 days" },
        { key: "leaving", tone: "info", icon: UserRoundMinus, label: "With leavers", count: assets.figures.leaving, href: "/people/lifecycle", active: false, attention: true, hint: "Held by people who are leaving" },
      ]
    : [];
  const stockFigures: AssetCountFilter[] = stock
    ? [
        { key: "items", tone: "default", icon: Boxes, label: "Stock items", count: stock.figures.items, href: "/assets/inventory", active: false },
        { key: "restock", tone: "warning", icon: AlertTriangle, label: "Need restocking", count: stock.figures.restock, href: "/assets/inventory?status=attention", active: false, attention: true },
        { key: "low", tone: "info", icon: TrendingDown, label: "Getting low", count: stock.figures.low, href: "/assets/inventory?status=low", active: false },
        { key: "out", tone: "danger", icon: PackageX, label: "Out of stock", count: stock.figures.out, href: "/assets/inventory?status=out", active: false, attention: true },
      ]
    : [];

  // The everyday jobs, one click from the overview (only those this person may do).
  const quick = [
    capabilities.can("inventory.issue") || capabilities.can("inventory.receive") ? { href: "/assets/inventory/quick", label: "Quick issue and receive" } : null,
    capabilities.can("assets.manage") ? { href: "/assets/new", label: "Register an asset" } : null,
    capabilities.can("inventory.receive") ? { href: "/assets/inventory/receive", label: "Receive stock" } : null,
    capabilities.can("inventory.issue") ? { href: "/assets/inventory/issue", label: "Issue stock" } : null,
    capabilities.can("inventory.request") && capabilities.employeeId ? { href: "/assets/inventory/requests/new", label: "Ask for stock" } : null,
    hasStock ? { href: "/assets/inventory/requests", label: "Stock requests" } : null,
    hasAssets ? { href: "/reports/assets/spending", label: "Spending report" } : null,
  ].filter((q): q is { href: string; label: string } => q !== null);

  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PageHeader title="Resources" description="Assets and stock in one place: what you have, and what needs someone." icon={LayoutDashboard} />
      {quick.length > 0 ? (
        <nav aria-label="Quick actions" className="mb-4 flex flex-wrap gap-2" data-testid="overview-quick-actions">
          {quick.map((q, i) => (
            <Button key={q.href} size="sm" variant={i === 0 ? "default" : "outline"} nativeButton={false} render={<Link href={q.href} />}>
              {q.label}
            </Button>
          ))}
        </nav>
      ) : null}
      {hasAssets && assetAccess ? <AssetSectionTabs access={assetAccess} current="overview" /> : null}

      <div className="grid gap-5" data-testid="resource-overview">
        {assets ? (
          <section aria-labelledby="overview-assets" className="grid gap-2" data-testid="overview-assets">
            <h2 id="overview-assets" className="text-sm font-semibold text-muted-foreground">Assets</h2>
            <AssetCountFilters items={assetFigures} variant="strip" ariaLabel="Asset figures" />
          </section>
        ) : null}
        {stock ? (
          <section aria-labelledby="overview-stock" className="grid gap-2" data-testid="overview-stock">
            <h2 id="overview-stock" className="text-sm font-semibold text-muted-foreground">Inventory</h2>
            <AssetCountFilters items={stockFigures} variant="strip" ariaLabel="Stock figures" />
          </section>
        ) : null}

        <section aria-labelledby="overview-attention" className="rounded-xl border bg-card" data-testid="overview-attention">
          <h2 id="overview-attention" className="border-b px-4 py-3 text-base font-semibold">Needs attention</h2>
          {attention.length === 0 ? (
            <div className="p-4">
              <EmptyState title="Nothing needs attention" description="Stock is above its reorder points, warranties are current, no loans are overdue and no maintenance is due." />
            </div>
          ) : (
            <ul className="divide-y">
              {attention.map((row) => (
                <li key={row.key}>
                  <Link href={row.href} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{row.title}</span>
                      <span className="block truncate text-sm text-muted-foreground">{row.detail}</span>
                    </span>
                    <Badge variant={BADGE[row.tone]}>{row.badge}</Badge>
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </PageShell>
  );
}
