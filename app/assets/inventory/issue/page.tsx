import type { Metadata } from "next";

import { MovementPage } from "@/src/modules/inventory/components/movement-page";

export const metadata: Metadata = { title: "Issue stock" };
export const dynamic = "force-dynamic";

export default function InventoryIssuePage({ searchParams }: { searchParams: Promise<{ item?: string; location?: string; asset?: string; employee?: string }> }) {
  return <MovementPage kind="issue" searchParams={searchParams} />;
}
