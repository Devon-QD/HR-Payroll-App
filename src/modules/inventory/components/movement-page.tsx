import { APP_TIME_ZONE } from "@/src/lib/today";
import { randomUUID } from "node:crypto";

import { notFound } from "next/navigation";
import { ArrowLeftRight, CalendarX, PackageCheck, PackageMinus, PackageX, ScanBarcode, SlidersHorizontal, Trash2, Truck, Undo2, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";

import { WorkspaceEntityTabs } from "@/src/components/layout/workspace-entity-tabs";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { MovementForm } from "@/src/modules/inventory/components/movement-form";
import { requireStockPage, type InventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import type { InventoryPermission } from "@/src/modules/inventory/lib/permissions";
import { unionWithin, type Within } from "@/src/modules/inventory/lib/stock-registers";
import { listOpenOrders, type OpenOrderLine } from "@/src/modules/inventory/data/get-on-order";
import { leftOf } from "@/src/modules/inventory/lib/on-order";
import { arrivedMark, orderArrivals } from "@/src/modules/inventory/services/order-receipts";
import { getMovementOptions } from "@/src/modules/inventory/data/get-movements";
import { NO_ASSET_WHERE } from "@/src/modules/assets/authz/asset-scope";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { KIND_TITLE, type MovementKind } from "@/src/modules/inventory/lib/movements";

const ICON: Record<MovementKind, LucideIcon> = {
  receive: PackageCheck,
  issue: PackageMinus,
  transfer: ArrowLeftRight,
  return: Undo2,
  adjust: SlidersHorizontal,
  damaged: PackageX,
  expired: CalendarX,
  writeoff: Trash2,
};
const DESCRIPTION: Record<MovementKind, string> = {
  receive: "Stock that has arrived. Scan or search each item, say how many and where it goes.",
  issue: "Stock handed out. Scan or search, choose who or what it is for, and see what is left.",
  transfer: "Stock moved from one store room, shelf or bin to another.",
  return: "Stock that came back unused, back into a store room.",
  adjust: "When the shelf and the system disagree: add or take away stock, with the reason. For a whole shelf or store, start a stocktake instead.",
  damaged: "Stock that can't be used because it was damaged. It leaves stock, with the reason.",
  expired: "Stock past its date. It leaves stock, with the batch where items track batches.",
  writeoff: "Stock that is lost or otherwise gone. It leaves stock, with the reason.",
};

const CORRECTION_TABS: { kind: MovementKind; label: string }[] = [
  { kind: "adjust", label: "Correct" },
  { kind: "damaged", label: "Damaged" },
  { kind: "expired", label: "Expired" },
  { kind: "writeoff", label: "Write off" },
];

/** Who may record each movement (taking back: whoever issues or receives), for one category when given. */
export function canRecord(access: InventoryAccess, kind: MovementKind, categoryId?: string): boolean {
  const may = (permission: InventoryPermission) => (categoryId ? access.canFor(permission, categoryId) : access.can(permission));
  if (kind === "receive") return may("inventory.receive");
  if (kind === "issue") return may("inventory.issue");
  if (kind === "transfer") return may("inventory.transfer");
  if (kind === "return") return may("inventory.issue") || may("inventory.receive");
  return may("inventory.adjust");
}

/** The categories the movement is limited to for this person (null = all stock). */
function recordWithin(access: InventoryAccess, kind: MovementKind): Within {
  if (kind === "receive") return access.within("inventory.receive");
  if (kind === "issue") return access.within("inventory.issue");
  if (kind === "return") return unionWithin(access.within("inventory.issue"), access.within("inventory.receive"));
  return access.within(kind === "transfer" ? "inventory.transfer" : "inventory.adjust");
}

/** Still to come, one row for each item. */
function comingByItem(lines: readonly OpenOrderLine[]) {
  const out = new Map<string, { itemId: string; quantity: number; unitPrice: number }>();
  for (const line of lines) {
    const left = leftOf(line);
    if (!line.itemId || left <= 0) continue;
    const at = out.get(line.itemId);
    if (at) at.quantity = Math.round((at.quantity + left) * 1000) / 1000;
    else out.set(line.itemId, { itemId: line.itemId, quantity: left, unitPrice: line.unitPrice });
  }
  return [...out.values()];
}

export async function MovementPage({ kind, searchParams }: { kind: MovementKind; searchParams: Promise<{ item?: string; location?: string; asset?: string; employee?: string; order?: string }> }) {
  const [access, params] = await Promise.all([requireStockPage(), searchParams]);
  if (!canRecord(access, kind)) notFound();
  const [options, assetAccess] = await Promise.all([getMovementOptions(access.organizationId, kind, { within: recordWithin(access, kind), visibleAssets: access.assets?.where("view") ?? NO_ASSET_WHERE }), kind === "issue" || kind === "return" ? getAssetAccess() : null]);
  const within = recordWithin(access, kind);
  const orders = kind === "receive" ? await listOpenOrders(access.organizationId, { within, equipment: false, recordId: params.order }) : [];
  const open = params.order ? orders[0] : undefined;
  if (params.order && !open) notFound();
  const order = open ? { recordId: open.recordId, reference: open.reference, supplier: open.supplier, seen: arrivedMark(await orderArrivals(open.recordId)), lines: comingByItem(open.lines) } : null;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE }).format(new Date());
  return (
    <PageShell size="lg">
      <PageHeader
        title={KIND_TITLE[kind]}
        description={DESCRIPTION[kind]}
        icon={ICON[kind]}
        actions={
          kind === "receive" && !order && orders.length > 0 ? (
            <Button nativeButton={false} render={<Link href="/assets/attention?view=orders" />}>
              <Truck data-icon="inline-start" />
              Receive an order
            </Button>
          ) : kind === "issue" || kind === "receive" ? (
            <Button variant="outline" nativeButton={false} render={<Link href={`/assets/inventory/quick${kind === "receive" ? "?mode=receive" : ""}`} />}>
              <ScanBarcode data-icon="inline-start" />
              Quick screen
            </Button>
          ) : undefined
        }
      />
      {CORRECTION_TABS.some((t) => t.kind === kind) ? (
        <WorkspaceEntityTabs
          ariaLabel="Kind of correction"
          className="-mt-3 border-b-0 pb-0 sm:-mt-5"
          tabs={CORRECTION_TABS.map((t) => ({
            id: t.kind,
            label: t.label,
            current: t.kind === kind,
            href: `/assets/inventory/correct?kind=${t.kind}${params.item ? `&item=${encodeURIComponent(params.item)}` : ""}`,
          }))}
        />
      ) : null}
      <div className="mt-4">
        <MovementForm
          kind={kind}
          options={options}
          key={kind}
          order={order}
          formKey={randomUUID()}
          today={today}
          showCost={access.can("inventory.cost.view")}
          initialItemId={params.item ?? null}
          initialLocationId={params.location ?? null}
          initialAssetId={kind === "issue" ? (params.asset ?? null) : null}
          initialEmployeeId={kind === "issue" ? (params.employee ?? null) : null}
          canAddTypes={Boolean(assetAccess?.canEverywhere("configure_categories"))}
          canSetUpFields={access.can("inventory.settings")}
        />
      </div>
    </PageShell>
  );
}
