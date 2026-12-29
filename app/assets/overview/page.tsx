import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { LayoutDashboard } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import Link from "@/src/components/app/link";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { PhonePageMenu } from "@/src/components/layout/phone-page-menu";
import { ClearLinks } from "@/src/core/dashboard/dashboard-spotlight";
import { DecisionQueue } from "@/src/core/dashboard/decision-queue";
import { canSubmitAssetDrafts } from "@/src/modules/assets/authz/asset-draft-access";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { AttentionList } from "@/src/modules/assets/components/attention-list";
import { RegisterList } from "@/src/modules/assets/components/register-parts";
import { getAssetRegisters, NO_REGISTER } from "@/src/modules/assets/data/get-asset-registers";
import { getAttention, getEquipmentCost } from "@/src/modules/assets/data/get-attention";
import { countRegisterSupplies } from "@/src/modules/assets/data/get-register-supplies";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";
import { attentionCount } from "@/src/modules/assets/lib/attention";
import { money } from "@/src/modules/inventory/components/inventory-ui";
import { requireRequestViewer } from "@/src/modules/inventory/data/get-requests";
import { getStockAccess } from "@/src/modules/inventory/data/inventory-access";

export const metadata: Metadata = { title: "Resources" };
export const dynamic = "force-dynamic";

const LISTED = 6;
const textLink = "text-sm font-medium text-primary underline-offset-4 hover:underline";

function Figure({ label, value, note, href, warn = false }: { label: string; value: ReactNode; note: string; href: string; warn?: boolean }) {
  return (
    <Link href={href} className="block min-w-0 rounded-xl border bg-card px-4 py-3 shadow-card transition-colors hover:bg-muted/50" data-testid="overview-figure">
      <span className="block text-sm text-muted-foreground">{label}</span>
      <span className={cn("block text-2xl font-semibold break-words tabular-nums", warn ? "text-warning-ink" : "text-heading")}>{value}</span>
      <span className="block text-xs text-muted-foreground">{note}</span>
    </Link>
  );
}

/** Resources at a glance: how much there is, what needs someone first, and the way into each register. */
export default async function ResourceOverviewPage() {
  const viewer = await requireRequestViewer();
  const [access, stock] = await Promise.all([getAssetAccess(), getStockAccess()]);
  const views = access?.can("view") ? access : null;
  if (!views && !stock) notFound();
  const [attention, registers, held, cost] = await Promise.all([getAttention(viewer, access, stock), views ? getAssetRegisters(views, undefined) : null, countRegisterSupplies(stock), getEquipmentCost(views)]);
  const { equipment, supplies, repairsLate } = attention.figures;
  const total = attentionCount(attention.items);
  const canGive = (stock?.can("inventory.issue") ?? false) || (access?.can("assign") ?? false);
  const canAdd = (stock?.can("inventory.receive") ?? false) || (access !== null && canSubmitAssetDrafts(access));
  const canCount = (stock?.can("inventory.stocktake") ?? false) || Boolean(access?.can("edit"));

  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PhonePageMenu />
      <PageHeader
        title="Resources"
        description={total ? `${total} ${total === 1 ? "thing needs" : "things need"} you.` : "Nothing is waiting for you."}
        icon={LayoutDashboard}
        actions={
          <nav aria-label="Quick actions" className="flex flex-wrap gap-2" data-testid="overview-quick-actions">
            {canGive ? (
              <Button nativeButton={false} render={<Link href="/assets/inventory/quick" />}>
                Give out
              </Button>
            ) : null}
            {canAdd ? (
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
      <DecisionQueue actions={attention.actions}>
        <div className="grid gap-4" data-testid="resource-overview">
          <div className="grid grid-cols-2 gap-3 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none">
            {equipment ? <Figure label="Equipment" value={equipment.total} note={`${equipment.assigned} with someone`} href={supplies ? "/assets?part=equipment" : "/assets"} /> : null}
            {supplies ? <Figure label="Kinds of supplies" value={supplies.items} note={supplies.restock ? `${supplies.restock} low or out` : "None low"} href="/assets?part=supplies" /> : null}
            {equipment ? <Figure label="Out for repair" value={equipment.inRepair} note={repairsLate ? `${repairsLate} ${repairsLate === 1 ? "is" : "are"} late` : "None late"} href="/assets?status=IN_REPAIR" warn={equipment.inRepair > 0} /> : null}
            {cost !== null ? <Figure label="What equipment cost" value={money(cost)} note="Where a cost is recorded" href="/assets?part=equipment" /> : null}
          </div>
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <section aria-label="Needs attention" className="rounded-xl border bg-card shadow-card" data-testid="overview-attention">
              <div className="flex min-h-13 flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
                <h2 className="text-base font-semibold text-heading">Needs attention</h2>
                {attention.items.length ? (
                  <Link href="/assets/attention" className={textLink}>
                    See all {attention.items.length}
                  </Link>
                ) : null}
              </div>
              {attention.items.length ? <AttentionList items={attention.items.slice(0, LISTED)} /> : <p className="px-4 py-6 text-sm text-muted-foreground">All clear. Nothing needs you right now.</p>}
            </section>
            <RegisterList registers={(registers?.tabs ?? []).map((tab) => ({ id: tab.id, code: tab.code, name: tab.name, equipment: tab.count, supplies: tab.id === NO_REGISTER ? 0 : (held.get(tab.id) ?? 0) }))} />
          </div>
          {attention.clear.length ? <ClearLinks items={attention.clear} lead /> : null}
        </div>
      </DecisionQueue>
    </PageShell>
  );
}
