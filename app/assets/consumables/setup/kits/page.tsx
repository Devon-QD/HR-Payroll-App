import type { Metadata } from "next";

import { Badge } from "@/components/ui/badge";
import { prisma } from "@/lib/prisma";
import { DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";
import { ConsumablesSetupFrame } from "@/src/modules/consumables/components/consumables-setup-frame";
import { KitDrawer } from "@/src/modules/consumables/components/kit-editor";
import { requireConsumablesManagePage } from "@/src/modules/consumables/data/consumables-access";

export const metadata: Metadata = { title: "Supply kits" };
export const dynamic = "force-dynamic";

export default async function ConsumablesKitsPage() {
  const access = await requireConsumablesManagePage();
  const [kits, items] = await Promise.all([
    prisma.consumableKit.findMany({
      where: { organizationId: access.organizationId },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        description: true,
        forNewStarters: true,
        isActive: true,
        lines: { select: { itemId: true, quantity: true, item: { select: { name: true } } } },
        _count: { select: { movements: true } },
      },
    }),
    prisma.consumableItem.findMany({
      where: { organizationId: access.organizationId, isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, colour: true, unit: true },
    }),
  ]);
  return (
    <ConsumablesSetupFrame
      access={access}
      current="kits"
      description="Sets of supplies issued together. A kit for new starters shows on their joining list until it is handed out."
    >
      <div className="flex justify-end">
        <KitDrawer items={items} />
      </div>
      <DataTable
        caption="Kits"
        rows={kits}
        getRowId={(k) => k.id}
        empty={<EmptyState variant="dashed" description="No kits yet." />}
        columns={[
          {
            id: "name",
            header: "Kit",
            card: "title",
            cell: (k) => (
              <span>
                <span className="font-medium">{k.name}</span>{" "}
                {k.forNewStarters ? <Badge variant="info">New starters</Badge> : null} {k.isActive ? null : <Badge variant="secondary">Not used</Badge>}
                {k.description ? <span className="block text-xs text-muted-foreground">{k.description}</span> : null}
              </span>
            ),
          },
          { id: "items", header: "Items", cell: (k) => k.lines.map((l) => `${l.quantity} × ${l.item.name}`).join(", ") },
          { id: "issued", header: "Issued", align: "end", cell: (k) => k._count.movements },
          {
            id: "actions",
            header: "",
            interactive: true,
            card: "hidden",
            cell: (k) => (
              <div className="flex justify-end gap-1">
                <KitDrawer kit={{ ...k, lines: k.lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity })) }} items={items} />
                <RemoveRecordButton kind="consumableKit" id={k.id} name={k.name} iconOnly size="xs" />
              </div>
            ),
          },
        ]}
      />
    </ConsumablesSetupFrame>
  );
}
