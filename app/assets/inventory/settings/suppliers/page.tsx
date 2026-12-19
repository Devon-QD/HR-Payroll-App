import type { Metadata } from "next";

import { CalmCard } from "@/src/components/record/detail";
import { SupplierForm, SupplierRowEditor } from "@/src/modules/inventory/components/settings-forms";
import { requireSettingsPage, SettingsFrame } from "@/src/modules/inventory/components/settings-frame";
import { listSuppliers } from "@/src/modules/inventory/data/get-inventory";

export const metadata: Metadata = { title: "Inventory suppliers" };
export const dynamic = "force-dynamic";

export default async function InventorySuppliersPage() {
  const access = await requireSettingsPage("suppliers");
  const suppliers = await listSuppliers(access.organizationId);
  return (
    <SettingsFrame access={access} current="suppliers" description="Who you buy stock and equipment from, and how long they usually take to deliver. Assets share this list: a supplier typed on an asset is added here.">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <CalmCard title="Suppliers" meta={<span className="text-xs text-muted-foreground">{suppliers.length}</span>}>
          {suppliers.length === 0 ? <p className="text-sm text-muted-foreground">No suppliers yet.</p> : null}
          {suppliers.map(({ _count, ...s }) => (
            <SupplierRowEditor key={s.id} supplier={s} itemCount={_count.items} assetCount={_count.assets} />
          ))}
        </CalmCard>
        <CalmCard title="Add a supplier">
          <SupplierForm />
        </CalmCard>
      </div>
    </SettingsFrame>
  );
}
