import type { Metadata } from "next";

import { MovementPage } from "@/src/modules/inventory/components/movement-page";

export const metadata: Metadata = { title: "Take back stock" };
export const dynamic = "force-dynamic";

export default function InventoryReturnPage({ searchParams }: { searchParams: Promise<{ item?: string; location?: string }> }) {
  return <MovementPage kind="return" searchParams={searchParams} />;
}
