import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ClipboardCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import "@/components/ui/nx-icon-badge.css";
import Link from "@/src/components/app/link";
import { EmptyState } from "@/src/components/app/states/states";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { PhonePageMenu } from "@/src/components/layout/phone-page-menu";
import { WorkspaceEntityTabs } from "@/src/components/layout/workspace-entity-tabs";
import { formatDisplayDate } from "@/src/lib/format";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { EquipmentChecksView } from "@/src/modules/assets/components/equipment-checks-view";
import { StockCountsView } from "@/src/modules/inventory/components/stock-counts-view";
import { countHref, getCountList, type CountListRow } from "@/src/modules/assets/data/get-count-list";
import { NO_REGISTER } from "@/src/modules/assets/data/get-asset-registers";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import { everyText } from "@/src/modules/assets/lib/count-due";
import { RegisterIcon } from "@/src/modules/assets/lib/register-icon";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getStockAccess, type InventoryAccess } from "@/src/modules/inventory/data/inventory-access";

export const metadata: Metadata = { title: "Counts" };
export const dynamic = "force-dynamic";

const things = (count: number) => `${count} ${count === 1 ? "thing" : "things"}`;

const WHAT = {
  selfServe: { name: "what staff take", how: "Type what is left. Done in one step.", action: "Count" },
  supplies: { name: "supplies", how: "Someone else approves the result.", action: "Start" },
  equipment: { name: "equipment", how: "Tick or scan each one, room by room.", action: "Check" },
} as const;

function Row({ row, primary }: { row: CountListRow; primary: boolean }) {
  const what = WHAT[row.kind];
  const progress = row.kind === "equipment" ? `${row.done} of ${row.total} seen` : row.done ? `${row.done} of ${things(row.total)} counted` : things(row.total);
  const rooms = row.kind === "equipment" && row.places.length + (row.noPlace ? 1 : 0) > 1;
  return (
    <li className="px-4 py-3" data-testid="count-row">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="nx-icon-badge size-9 shrink-0" data-tone="default" aria-hidden>
          <RegisterIcon code={row.code} className="size-4" />
        </span>
        <span className="min-w-0 flex-1 basis-44">
          <span className="block font-medium break-words text-heading">
            {row.register}: {what.name}
          </span>
          <span className="block text-sm text-muted-foreground">
            {everyText(row.every)} · {progress}
          </span>
        </span>
        <span className="min-w-0 flex-1 basis-44 text-sm text-muted-foreground">{row.due ? what.how : `Next on ${formatDisplayDate(row.dueOn)}`}</span>
        <Button size="sm" variant={primary ? "default" : "outline"} className="min-w-18 max-md:h-10" nativeButton={false} aria-label={`${what.action} ${row.register}: ${what.name}`} render={<Link href={countHref(row)} />}>
          {what.action}
        </Button>
      </div>
      {rooms ? (
        <details className="mt-2 sm:ml-12">
          <summary className="cursor-pointer text-sm font-medium text-primary">Choose a room</summary>
          <ul className="mt-1 divide-y text-sm">
            {row.places.map((place) => (
              <li key={place.id} className="flex items-center gap-3 py-1.5">
                <Link href={`/assets/locations/${place.id}/check`} className="min-w-0 flex-1 break-words underline-offset-4 hover:underline">
                  {place.name}
                </Link>
                <span className="shrink-0 text-muted-foreground">{place.left} to see</span>
              </li>
            ))}
            {row.noPlace ? (
              <li className="flex items-center gap-3 py-1.5">
                <Link href={row.registerId === NO_REGISTER ? "/assets" : `/assets?register=${encodeURIComponent(row.registerId)}`} className="min-w-0 flex-1 underline-offset-4 hover:underline">
                  No place recorded
                </Link>
                <span className="shrink-0 text-muted-foreground">{row.noPlace} to see</span>
              </li>
            ) : null}
          </ul>
        </details>
      ) : null}
    </li>
  );
}

function Card({ title, testId, children }: { title: string; testId: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="rounded-xl border bg-card shadow-card" data-testid={testId}>
      <h2 className="border-b px-4 py-3 text-base font-semibold text-heading">{title}</h2>
      <ul className="divide-y">{children}</ul>
    </section>
  );
}

const DESCRIPTION = {
  due: "What is due, in one list. Each line opens the right kind of count.",
  supplies: "Count what is on the shelves. Differences are explained and approved, then the stock is set to the count.",
  equipment: "Formal checks of the equipment. The register changes only when a check is settled.",
} as const;
type View = keyof typeof DESCRIPTION;
const TAB: Record<View, string> = { due: "What is due", supplies: "Stock counts", equipment: "Equipment checks" };

/** What is due to be counted, and every stock count and equipment check so far. */
export default async function CountsPage({ searchParams }: { searchParams: Promise<{ view?: string; register?: string; sort?: string; order?: string }> }) {
  const capabilities = await getUserCapabilities();
  if (!capabilities) redirect("/login");
  const [enabled, assets, stock, params] = await Promise.all([isFeatureEnabled("assets"), getAssetAccess(), getStockAccess(), searchParams]);
  const organizationId = stock?.organizationId ?? assets?.organizationId;
  if (!enabled || !organizationId) notFound();
  const counts = stock?.can("inventory.stocktake") ?? false;
  const shelves = counts || (stock?.can("inventory.stocktake.approve") ?? false);
  const checks = Boolean(assets?.can("edit") || assets?.can("verify"));
  // Same rule as before: counters, or anyone who sees the whole register.
  const campaigns = Boolean(assets?.canEverywhere("verify") || assets?.canEverywhere("view"));
  const views: View[] = [...(shelves || checks ? (["due"] as const) : []), ...(shelves ? (["supplies"] as const) : []), ...(campaigns ? (["equipment"] as const) : [])];
  const view = views.find((key) => key === params.view) ?? views[0];
  if (!view) notFound();
  const mayCheck = Boolean(assets?.canEverywhere("verify"));

  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PhonePageMenu />
      <PageHeader
        title="Counts"
        description={DESCRIPTION[view]}
        icon={ClipboardCheck}
        actions={
          view === "due" && assets?.canEverywhere("manage_permissions") ? (
            <Button variant="outline" nativeButton={false} render={<Link href="/assets/access" />}>
              How often
            </Button>
          ) : view === "supplies" && counts ? (
            <Button nativeButton={false} render={<Link href="/assets/inventory/stocktakes/quick" />}>
              Quick count
            </Button>
          ) : view === "equipment" && mayCheck ? (
            <Button nativeButton={false} render={<Link href="/assets/verifications/new" />}>
              New check
            </Button>
          ) : undefined
        }
      />
      {views.length > 1 ? <WorkspaceEntityTabs ariaLabel="Counts" tabs={views.map((key) => ({ id: key, label: TAB[key], href: key === views[0] ? "/assets/count" : `/assets/count?view=${key}`, current: key === view }))} /> : null}
      {view === "due" ? <DueView organizationId={organizationId} stock={stock} assets={assets} /> : null}
      {view === "supplies" && stock ? <StockCountsView access={stock} register={params.register} /> : null}
      {view === "equipment" ? <EquipmentChecksView canManage={mayCheck} params={params} /> : null}
    </PageShell>
  );
}

async function DueView({ organizationId, stock, assets }: { organizationId: string; stock: InventoryAccess | null; assets: AssetAccess | null }) {
  const list = await getCountList(organizationId, stock, assets);
  return (
    <div className="grid gap-4" data-testid="count-list">
      {list.started.length > 0 ? (
        <Card title="Started" testId="count-started">
          {list.started.map((one) => (
            <li key={one.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
              <span className="min-w-0 flex-1 basis-44">
                <span className="block font-medium break-words text-heading">{one.title}</span>
                <span className="block text-sm text-muted-foreground">
                  {one.done} of {one.total} done
                </span>
              </span>
              {one.waiting ? <Badge variant="info">Waiting for approval</Badge> : null}
              <Button size="sm" variant="outline" className="max-md:h-10" nativeButton={false} aria-label={`${one.waiting ? "Open" : "Continue"} ${one.title}`} render={<Link href={one.href} />}>
                {one.waiting ? "Open" : "Continue"}
              </Button>
            </li>
          ))}
        </Card>
      ) : null}
      {list.due.length > 0 ? (
        <Card title="Due now" testId="count-due">
          {list.due.map((row, index) => (
            <Row key={`${row.registerId}:${row.kind}`} row={row} primary={index === 0} />
          ))}
        </Card>
      ) : (
        <EmptyState variant="dashed" description="Nothing is due to be counted." />
      )}
      {list.later.length > 0 ? (
        <Card title="Coming up" testId="count-later">
          {list.later.map((row) => (
            <Row key={`${row.registerId}:${row.kind}`} row={row} primary={false} />
          ))}
        </Card>
      ) : null}
    </div>
  );
}
