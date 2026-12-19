import type { Metadata } from "next";

import { MovementPage } from "@/src/modules/inventory/components/movement-page";

export const metadata: Metadata = { title: "Move stock" };
export const dynamic = "force-dynamic";

export default function InventoryTransferPage({ searchParams }: { searchParams: Promise<{ item?: string; location?: string }> }) {
  return <MovementPage kind="transfer" searchParams={searchParams} />;
}
