import { APP_TIME_ZONE } from "@/src/lib/today";
import { randomUUID } from "node:crypto";

import { notFound } from "next/navigation";
import { ArrowLeftRight, PackageCheck, PackageMinus, Undo2, type LucideIcon } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { MovementForm } from "@/src/modules/inventory/components/movement-form";
import { requireInventoryPage, type InventoryAccess } from "@/src/modules/inventory/data/inventory-access";
import { getMovementOptions } from "@/src/modules/inventory/data/get-movements";
import { KIND_TITLE, type MovementKind } from "@/src/modules/inventory/lib/movements";

const ICON: Record<MovementKind, LucideIcon> = { receive: PackageCheck, issue: PackageMinus, transfer: ArrowLeftRight, return: Undo2 };
const DESCRIPTION: Record<MovementKind, string> = {
  receive: "Stock that has arrived. Scan or search each item, say how many and where it goes.",
  issue: "Stock handed out. Scan or search, choose who or what it is for, and see what is left.",
  transfer: "Stock moved from one store room, shelf or bin to another.",
  return: "Stock that came back unused, back into a store room.",
};

/** Who may record each movement (taking back: whoever issues or receives). */
export function canRecord(access: InventoryAccess, kind: MovementKind): boolean {
  if (kind === "receive") return access.can("inventory.receive");
  if (kind === "issue") return access.can("inventory.issue");
  if (kind === "transfer") return access.can("inventory.transfer");
  return access.can("inventory.issue") || access.can("inventory.receive");
}

export async function MovementPage({ kind, searchParams }: { kind: MovementKind; searchParams: Promise<{ item?: string; location?: string }> }) {
  const [access, params] = await Promise.all([requireInventoryPage(), searchParams]);
  if (!canRecord(access, kind)) notFound();
  const options = await getMovementOptions(access.organizationId, kind);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE }).format(new Date());
  return (
    <PageShell size="lg">
      <PageHeader title={KIND_TITLE[kind]} description={DESCRIPTION[kind]} icon={ICON[kind]} />
      <div className="mt-4">
        <MovementForm
          kind={kind}
          options={options}
          formKey={randomUUID()}
          today={today}
          showCost={access.can("inventory.cost.view")}
          initialItemId={params.item ?? null}
          initialLocationId={params.location ?? null}
        />
      </div>
    </PageShell>
  );
}
