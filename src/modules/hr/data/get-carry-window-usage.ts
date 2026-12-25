import { LeaveDayPortion } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { LEAVE_TAKEN_STATUSES } from "@/src/modules/hr/lib/leave-day-clash";

export type CarryWindowBalance = {
  id: string;
  taken: { toString(): string };
  reserved: { toString(): string };
  /** The day carried-over leave is lost. */
  expiresOn: Date;
};

/**
 * Days taken or booked before the carry-over window closes, per balance: the
 * balance's taken and reserved days, less those booked for the closing day or
 * later. Leave without dates (entered by hand) counts as used in the window.
 */
export async function getCarryWindowUsage(balances: CarryWindowBalance[]): Promise<Map<string, number>> {
  const result = new Map(
    balances.map((balance) => [balance.id, Number(balance.taken.toString()) + Number(balance.reserved.toString())]),
  );
  if (balances.length === 0) return result;
  const earliest = new Date(Math.min(...balances.map((balance) => balance.expiresOn.getTime())));
  const expiresOn = new Map(balances.map((balance) => [balance.id, balance.expiresOn]));
  const days = await prisma.leaveRequestDay.findMany({
    where: {
      leaveDate: { gte: earliest },
      OR: [{ portion: null }, { portion: LeaveDayPortion.ORDINARY }],
      leaveRequest: { leaveBalanceId: { in: [...expiresOn.keys()] }, status: { in: [...LEAVE_TAKEN_STATUSES] } },
    },
    select: { leaveDate: true, quantity: true, leaveRequest: { select: { leaveBalanceId: true } } },
  });
  for (const day of days) {
    const id = day.leaveRequest.leaveBalanceId;
    const closes = id ? expiresOn.get(id) : undefined;
    if (!id || !closes || day.leaveDate < closes) continue;
    result.set(id, Math.max(0, (result.get(id) ?? 0) - Number(day.quantity.toString())));
  }
  return result;
}
