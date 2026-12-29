import type { Prisma } from "@/generated/prisma/client";

/** Receipts that count against an order: a reversed receipt or a discarded entry does not. */
export const STANDING_RECEIPTS = {
  OR: [{ transaction: { status: "POSTED", reversedBy: null } }, { draft: { status: { not: "DISCARDED" as const } } }],
} satisfies Prisma.InventoryOrderReceiptWhereInput;
