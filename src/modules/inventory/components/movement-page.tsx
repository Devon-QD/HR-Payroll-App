import { APP_TIME_ZONE } from "@/src/lib/today";
import { randomUUID } from "node:crypto";

import { notFound } from "next/navigation";
import { ArrowLeftRight, CalendarX, PackageCheck, PackageMinus, PackageX, ScanBarcode, SlidersHorizontal, Trash2, Undo2, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";

import { WorkspaceEntityTabs } from "@/src/components/layout/workspace-entity-tabs";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { MovementForm } from "@/src/modules/inventory/components/movement-form";
import { requireInventoryPage, type InventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { getMovementOptions } from "@/src/modules/inventory/data/get-movements";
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

/** Who may record each movement (taking back: whoever issues or receives). */
export function canRecord(access: InventoryAccess, kind: MovementKind): boolean {
  if (kind === "receive") return access.can("inventory.receive");
  if (kind === "issue") return access.can("inventory.issue");
  if (kind === "transfer") return access.can("inventory.transfer");
  if (kind === "return") return access.can("inventory.issue") || access.can("inventory.receive");
  return access.can("inventory.adjust");
}

export async function MovementPage({ kind, searchParams }: { kind: MovementKind; searchParams: Promise<{ item?: string; location?: string; asset?: string; employee?: string }> }) {
  const [access, params] = await Promise.all([requireInventoryPage(), searchParams]);
  if (!canRecord(access, kind)) notFound();
  const [options, assetAccess] = await Promise.all([getMovementOptions(access.organizationId, kind), kind === "issue" || kind === "return" ? getAssetAccess() : null]);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE }).format(new Date());
  return (
    <PageShell size="lg">
      <PageHeader
        title={KIND_TITLE[kind]}
        description={DESCRIPTION[kind]}
        icon={ICON[kind]}
        actions={
          kind === "issue" || kind === "receive" ? (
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
