import type { Metadata } from "next";

import { MovementPage } from "@/src/modules/inventory/components/movement-page";

export const metadata: Metadata = { title: "Receive stock" };
export const dynamic = "force-dynamic";

export default function InventoryReceivePage({ searchParams }: { searchParams: Promise<{ item?: string; location?: string; order?: string }> }) {
  return <MovementPage kind="receive" searchParams={searchParams} />;
}
