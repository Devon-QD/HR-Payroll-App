import type { Prisma } from "@/generated/prisma/client";

/**
 * The shared supplier for a typed supplier name: the register's supplier with
 * that name (ignoring case and outer spaces), or a new one. Null for no name.
 * Used by assets so one supplier register serves assets and stock.
 */
export async function supplierIdFor(tx: Prisma.TransactionClient, organizationId: string, typed: string | null | undefined): Promise<string | null> {
  const name = typed?.trim().replace(/\s+/g, " ");
  if (!name) return null;
  const found = await tx.inventorySupplier.findFirst({
    where: { organizationId, name: { equals: name, mode: "insensitive" } },
    orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  if (found) return found.id;
  const made = await tx.inventorySupplier.upsert({
    where: { organizationId_name: { organizationId, name } },
    create: { organizationId, name },
    update: {},
    select: { id: true },
  });
  return made.id;
}

/** Active supplier names, for suggestions where a supplier is typed. */
export async function listSupplierNames(organizationId: string): Promise<string[]> {
  const { prisma } = await import("@/lib/prisma");
  const rows = await prisma.inventorySupplier.findMany({ where: { organizationId, isActive: true }, orderBy: { name: "asc" }, select: { name: true }, take: 500 });
  return rows.map((r) => r.name);
}
