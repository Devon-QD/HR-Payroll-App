import type { Metadata } from "next";

import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/src/components/app/collection";
import { EmptyState } from "@/src/components/app/states/states";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";
import { ConsumablesSetupFrame } from "@/src/modules/consumables/components/consumables-setup-frame";
import { SupplierDrawer } from "@/src/modules/consumables/components/supplier-drawer";
import { requireConsumablesManagePage } from "@/src/modules/consumables/data/consumables-access";
import { listSuppliers } from "@/src/modules/consumables/data/get-consumables";

export const metadata: Metadata = { title: "Suppliers" };
export const dynamic = "force-dynamic";

export default async function ConsumablesSuppliersPage() {
  const access = await requireConsumablesManagePage();
  const suppliers = await listSuppliers(access.organizationId, true);
  return (
    <ConsumablesSetupFrame access={access} current="suppliers" description="Who you buy supplies from. Their delivery time helps suggest when to reorder.">
      <div className="flex justify-end">
        <SupplierDrawer />
      </div>
      <DataTable
        caption="Suppliers"
        rows={suppliers}
        getRowId={(s) => s.id}
        empty={<EmptyState variant="dashed" description="No suppliers yet." />}
        columns={[
          {
            id: "name",
            header: "Supplier",
            card: "title",
            cell: (s) => (
              <span className="font-medium">
                {s.name} {s.isActive ? null : <Badge variant="secondary">Not used</Badge>}
              </span>
            ),
          },
          { id: "contact", header: "Contact", cell: (s) => [s.contactName, s.phone, s.email].filter(Boolean).join(" · ") || "—" },
          { id: "lead", header: "Delivers in", align: "end", cell: (s) => (s.leadTimeDays ? `${s.leadTimeDays} days` : "—") },
          {
            id: "actions",
            header: "",
            interactive: true,
            card: "hidden",
            cell: (s) => (
              <div className="flex justify-end gap-1">
                <SupplierDrawer supplier={s} />
                <RemoveRecordButton kind="supplier" id={s.id} name={s.name} iconOnly size="xs" />
              </div>
            ),
          },
        ]}
      />
    </ConsumablesSetupFrame>
  );
}
