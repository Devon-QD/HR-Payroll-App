import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PackageOpen } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { APP_TIME_ZONE } from "@/src/lib/today";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { getAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import { AddAnything } from "@/src/modules/assets/components/add-anything";
import { getAddOptions } from "@/src/modules/assets/data/get-add-choices";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getStockAccess } from "@/src/modules/inventory/data/inventory-access";

export const metadata: Metadata = { title: "Add" };
export const dynamic = "force-dynamic";

/** One place to add what came in, equipment or supplies. What is picked decides the rest. */
export default async function AddPage({ searchParams }: { searchParams: Promise<{ q?: string; register?: string }> }) {
  const capabilities = await getUserCapabilities();
  if (!capabilities) redirect("/login");
  const [enabled, assets, stock, params] = await Promise.all([isFeatureEnabled("assets"), getAssetAccess(), getStockAccess(), searchParams]);
  const organizationId = stock?.organizationId ?? assets?.organizationId;
  if (!enabled || !organizationId) notFound();
  const options = await getAddOptions(organizationId, assets, stock);
  if (!options.canEquipment && !options.canReceive && !options.canNewItem) notFound();
  return (
    <PageShell size="lg">
      <PageHeader title="Add" description="Type or scan what came in, equipment or supplies. The kind decides the rest." icon={PackageOpen} />
      <AddAnything
        options={options}
        start={(params.q ?? "").slice(0, 80)}
        registerId={params.register ?? null}
        today={new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE }).format(new Date())}
      />
    </PageShell>
  );
}
