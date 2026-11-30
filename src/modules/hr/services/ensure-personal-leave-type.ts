import type { Prisma } from "@/generated/prisma/client";
import { LeaveTypeCategory } from "@/generated/prisma/client";

type DbClient = Prisma.TransactionClient | typeof import("@/lib/prisma").prisma;

/**
 * Ensure the org has an active PERSONAL leave type so contract personalDays
 * can create a requestable balance. Idempotent.
 */
export async function ensurePersonalLeaveType(
  organizationId: string,
  db: DbClient,
): Promise<{ id: string; code: string; name: string }> {
  const existing = await db.leaveType.findFirst({
    where: {
      organizationId,
      OR: [
        { code: { equals: "PERSONAL", mode: "insensitive" } },
        { code: { equals: "PERS", mode: "insensitive" } },
        { category: LeaveTypeCategory.PERSONAL },
      ],
      isActive: true,
    },
    select: { id: true, code: true, name: true },
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
  });

  if (existing) {
    return existing;
  }

  return db.leaveType.create({
    data: {
      organizationId,
      code: "PERSONAL",
      name: "Personal Leave",
      description:
        "Personal leave drawn from vacation entitlement when the contract year sets a personal allowance.",
      category: LeaveTypeCategory.PERSONAL,
      isPaid: true,
      requiresBalance: true,
      requiresDocument: false,
      minimumNoticeDays: 0,
      allowsHalfDay: true,
      carryForwardAllowed: false,
      sortOrder: 15,
      isSystem: true,
      isActive: true,
    },
    select: { id: true, code: true, name: true },
  });
}
