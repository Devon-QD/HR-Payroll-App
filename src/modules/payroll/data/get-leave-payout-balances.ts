import { prisma } from "@/lib/prisma";
import { carriesIntoRenewal, findRenewal } from "@/src/modules/hr/services/contract-renewal";
import { loadOrganizationLeaveCounting } from "@/src/modules/hr/services/rolling-leave-cycles";
import { LEAVE_CYCLE_CLOSE_REFERENCE_TYPE } from "@/src/modules/hr/lib/leave-accrual";
import { LEAVE_PAYOUT_REFERENCE_TYPE, type PayoutBalance } from "@/src/modules/payroll/lib/leave-payout";

export type LeavePayoutCandidate = PayoutBalance & {
  balanceId: string;
  leaveTypeName: string;
  unit: "DAYS" | "HOURS";
  leaveYearBasis: string | null;
  /** These days go into the renewal instead, so they are not paid. */
  goesIntoRenewal: boolean;
};

export type ContractLeavePayout = {
  candidates: LeavePayoutCandidate[];
  /** Another contract follows this one (renewal in progress or signed). */
  followedByAnother: boolean;
};

const iso10 = (date: Date) => date.toISOString().slice(0, 10);
const NOT_A_CONTRACT = ["DRAFT", "CANCELLED"] as const;

/**
 * Leave balances that may be paid out on the last payslip of contracts that
 * end in the period (leave types marked "Pay out unused leave when the
 * contract ends"). Keyed by contract id; contracts with nothing are absent.
 */
export async function loadLeavePayoutBalances(input: {
  contracts: Array<{ id: string; employeeId: string; startDate: Date; endDate: Date | null; terminationDate: Date | null }>;
  periodStart: Date;
  periodEnd: Date;
}): Promise<Map<string, ContractLeavePayout>> {
  const inPeriod = (day: Date | null) => day != null && day >= input.periodStart && day <= input.periodEnd;
  const ending = input.contracts.filter((contract) => inPeriod(contract.terminationDate) || inPeriod(contract.endDate));
  const result = new Map<string, ContractLeavePayout>();
  if (ending.length === 0) return result;

  const balances = await prisma.employeeLeaveBalance.findMany({
    where: {
      contractId: { in: ending.map((contract) => contract.id) },
      supersededAt: null,
      leaveType: { payOutAtContractEnd: true },
      cycleStart: { lte: input.periodEnd },
      cycleEnd: { gte: input.periodStart },
    },
    select: {
      id: true,
      contractId: true,
      cycleStart: true,
      cycleEnd: true,
      entitlement: true,
      availableBalance: true,
      leaveYearBasis: true,
      leaveType: { select: { name: true, unit: true, organizationId: true, carryForwardAllowed: true, carryIntoRenewal: true } },
    },
  });
  if (balances.length === 0) return result;

  const [transactions, later] = await Promise.all([
    prisma.leaveBalanceTransaction.findMany({
      where: {
        leaveBalanceId: { in: balances.map((balance) => balance.id) },
        referenceType: { in: [LEAVE_CYCLE_CLOSE_REFERENCE_TYPE, LEAVE_PAYOUT_REFERENCE_TYPE] },
      },
      select: { leaveBalanceId: true, referenceType: true, transactionType: true, quantity: true },
    }),
    prisma.employmentContract.findMany({
      where: {
        employeeId: { in: [...new Set(ending.map((contract) => contract.employeeId))] },
        status: { notIn: [...NOT_A_CONTRACT] },
      },
      select: { id: true, employeeId: true, startDate: true },
    }),
  ]);

  for (const contract of ending) {
    const followedByAnother = later.some(
      (other) => other.employeeId === contract.employeeId && other.id !== contract.id && other.startDate > contract.startDate,
    );
    const mine = balances.filter((balance) => balance.contractId === contract.id);
    const carrying = mine.find((balance) => carriesIntoRenewal(balance.leaveType));
    const renewed = carrying ? await findRenewal(prisma, contract.id, (await loadOrganizationLeaveCounting(prisma, carrying.leaveType.organizationId)).serviceBreakDays) : null;
    const candidates: LeavePayoutCandidate[] = mine
      .map((balance) => {
        const own = transactions.filter((row) => row.leaveBalanceId === balance.id);
        return {
          balanceId: balance.id,
          leaveTypeName: balance.leaveType.name,
          unit: balance.leaveType.unit,
          leaveYearBasis: balance.leaveYearBasis,
          goesIntoRenewal: renewed != null && carriesIntoRenewal(balance.leaveType),
          cycleStart: iso10(balance.cycleStart),
          cycleEnd: iso10(balance.cycleEnd),
          entitlement: Number(balance.entitlement.toString()),
          available: Number(balance.availableBalance.toString()),
          closeExpired: own
            .filter((row) => row.referenceType === LEAVE_CYCLE_CLOSE_REFERENCE_TYPE && row.transactionType === "EXPIRY")
            .reduce((sum, row) => sum + Number(row.quantity.toString()), 0),
          paidQuantity: own.some((row) => row.referenceType === LEAVE_PAYOUT_REFERENCE_TYPE)
            ? own
                .filter((row) => row.referenceType === LEAVE_PAYOUT_REFERENCE_TYPE)
                .reduce((sum, row) => sum - Number(row.quantity.toString()), 0)
            : null,
        };
      });
    if (candidates.length > 0) result.set(contract.id, { candidates, followedByAnother });
  }
  return result;
}
