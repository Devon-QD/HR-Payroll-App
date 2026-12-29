import { randomUUID } from "node:crypto";

import type { Metadata } from "next";
import { PackagePlus } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { ItemForm } from "@/src/modules/inventory/components/item-form";
import { requireInventoryPage } from "@/src/modules/inventory/data/inventory-access";
import { getItemFormOptions } from "@/src/modules/inventory/data/get-inventory";

export const metadata: Metadata = { title: "New inventory item" };
export const dynamic = "force-dynamic";

export default async function NewInventoryItemPage({ searchParams }: { searchParams: Promise<{ name?: string; category?: string }> }) {
  const access = await requireInventoryPage("inventory.items.manage");
  const [options, params] = await Promise.all([getItemFormOptions(access.organizationId), searchParams]);
  return (
    <PageShell size="lg">
      <PageHeader title="Add an item" description="Something you keep in stock: toner, paper, cleaning supplies, parts." icon={PackagePlus} />
      <div className="mt-4">
        <ItemForm
          options={options}
          canSetLevels={access.can("inventory.thresholds.manage")}
          canReceive={access.can("inventory.receive")}
          formKey={randomUUID()}
          start={{ name: (params.name ?? "").slice(0, 120), categoryId: options.categories.some((c) => c.id === params.category) ? params.category! : "" }}
        />
      </div>
    </PageShell>
  );
}
