import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { leaveIsLostAtContractEnd } from "@/src/modules/hr/lib/leave-year";
import { loadOrganizationLeaveCounting } from "@/src/modules/hr/services/rolling-leave-cycles";
import { continuesFrom } from "@/src/modules/hr/lib/leave-service";
import { contractLastDay, NOT_A_CONTRACT_YET } from "@/src/modules/hr/services/leave-service";

type Db = Prisma.TransactionClient | typeof prisma;

const iso = (value: Date) => value.toISOString().slice(0, 10);

/**
 * The contract that renews this one: it starts later, within the break the
 * Leave year settings allow. A longer break is a new period of employment.
 * `agreed`: false while it is a draft or waiting for approval.
 */
export async function findRenewal(db: Db, contractId: string, breakDays: number): Promise<{ id: string; startDate: Date; agreed: boolean } | null> {
  const contract = await db.employmentContract.findUnique({ where: { id: contractId }, select: { employeeId: true, startDate: true, endDate: true, terminationDate: true } });
  const lastDay = contract && contractLastDay(contract);
  if (!contract || !lastDay) return null;
  const next = await db.employmentContract.findMany({
    where: { employeeId: contract.employeeId, id: { not: contractId }, startDate: { gt: contract.startDate }, status: { not: "CANCELLED" } },
    orderBy: { startDate: "asc" },
    select: { id: true, startDate: true, status: true },
  });
  const renewals = next
    .filter((row) => continuesFrom(iso(lastDay), iso(row.startDate), breakDays))
    .map((row) => ({ id: row.id, startDate: row.startDate, agreed: !(NOT_A_CONTRACT_YET as readonly string[]).includes(row.status) }));
  return renewals.find((row) => row.agreed) ?? renewals[0] ?? null;
}

/** Leave types whose unused days go into a renewal: carry-over must be on too. */
export const carriesIntoRenewal = (type: { carryForwardAllowed: boolean; carryIntoRenewal: boolean }) => type.carryForwardAllowed && type.carryIntoRenewal;

/** Unused days that would really be lost at the contract's end: none that go into an agreed renewal. */
export async function daysLostAtContractEnd(
  db: Db,
  input: { contractId: string; organizationId: string; available: number; leaveYearBasis: string | null; leaveType: { carryForwardAllowed: boolean; carryIntoRenewal: boolean; carryForwardLimit: { toString(): string } | null } },
): Promise<number> {
  if (input.available <= 0 || !leaveIsLostAtContractEnd(input.leaveYearBasis) || !carriesIntoRenewal(input.leaveType)) return input.available;
  const { serviceBreakDays } = await loadOrganizationLeaveCounting(db, input.organizationId);
  if (!(await findRenewal(db, input.contractId, serviceBreakDays))?.agreed) return input.available;
  return Math.round((input.available - renewalCarry(input.available, input.leaveType.carryForwardLimit)) * 100) / 100;
}

/** The days of `available` that would go into an agreed renewal, within the carry-over limit. */
export function renewalCarry(available: number, limit: { toString(): string } | null | undefined): number {
  const most = limit == null ? null : Number(limit.toString());
  return Math.max(0, most == null || !Number.isFinite(most) ? available : Math.min(available, Math.max(0, most)));
}
