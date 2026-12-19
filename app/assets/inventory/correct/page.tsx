import type { Metadata } from "next";

import { MovementPage } from "@/src/modules/inventory/components/movement-page";
import { CORRECTION_KINDS, isMovementKind } from "@/src/modules/inventory/lib/movements";

export const metadata: Metadata = { title: "Correct stock" };
export const dynamic = "force-dynamic";

type Search = Promise<{ kind?: string; item?: string; location?: string }>;

/** Corrections: count differences, damaged, expired and written-off stock (one page, a tab each). */
export default async function InventoryCorrectPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const kind = isMovementKind(params.kind) && CORRECTION_KINDS.includes(params.kind) ? params.kind : "adjust";
  return <MovementPage kind={kind} searchParams={Promise.resolve(params)} />;
}
