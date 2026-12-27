import {
  LeaveBalanceTransactionType,
  Prisma,
} from "@/generated/prisma/client";
import {
  applyLeaveApprove,
  applyLeaveCancelTaken,
  applyLeaveRelease,
  applyLeaveReserve,
  applyLeaveTakeDirect,
} from "@/src/modules/hr/lib/leave-balance-math";
import { leaveBalanceCycleKey } from "@/src/modules/hr/lib/leave-balance-cycle-key";
import { VACATION_LEAVE_TYPE_CODE } from "@/src/modules/hr/lib/vacation-forfeiture";

/** Transactions written by the contract-year conversion (see scripts). */
export const LEAVE_CONTRACT_YEAR_CONVERSION_REFERENCE_TYPE =
  "LEAVE_CONTRACT_YEAR_CONVERSION";

export type VacationSliceMovement =
  | "reserve"
  | "approve"
  | "release"
  | "cancelTaken"
  | "takeDirect";

type TransactionClient = Prisma.TransactionClient;
type LeaveDb = Pick<
  TransactionClient,
  | "leaveType"
  | "employeeLeaveBalance"
  | "leaveBalanceTransaction"
  | "employmentContract"
>;

/**
 * The balance of the other leave this request's days were last posted to
 * (follows a contract-year conversion). Null: nothing posted yet.
 */
export async function postedLinkedBalanceId(db: Pick<TransactionClient, "leaveBalanceTransaction">, leaveRequestId: string, linkedLeaveTypeId: string | null): Promise<string | null> {
  const posted = await db.leaveBalanceTransaction.findFirst({
    where: {
      referenceType: { in: ["LeaveRequest", LEAVE_CONTRACT_YEAR_CONVERSION_REFERENCE_TYPE] },
      referenceId: leaveRequestId,
      leaveType: linkedLeaveTypeId ? { id: linkedLeaveTypeId } : { OR: [{ category: "VACATION" }, { code: VACATION_LEAVE_TYPE_CODE }] },
      leaveBalance: { supersededAt: null },
    },
    orderBy: { createdAt: "desc" },
    select: { leaveBalanceId: true },
  });
  return posted?.leaveBalanceId ?? null;
}

const LINKED_TEXT: Record<VacationSliceMovement, string> = {
  reserve: "Days reserved for",
  approve: "Days taken for",
  release: "Reserved days given back from",
  cancelTaken: "Days given back from",
  takeDirect: "Days taken for",
};

/** Read persisted slice from a LeaveRequest (column may need prisma generate). */
export function readPersistedVacationSliceQuantity(request: {
  vacationSliceQuantity?: Prisma.Decimal | string | null;
}): Prisma.Decimal | string | null {
  return request.vacationSliceQuantity ?? null;
}

function positiveSliceQuantity(
  value: Prisma.Decimal | string | null | undefined,
): string | null {
  if (value == null) {
    return null;
  }

  const asString = typeof value === "string" ? value : value.toString();
  const parsed = Number(asString);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }

  return asString;
}

/**
 * Resolve the VACATION leave type for an organization (category first, else VAC).
 */
export async function resolveVacationLeaveTypeId(
  db: Pick<LeaveDb, "leaveType">,
  organizationId: string,
): Promise<{ id: string; code: string } | null> {
  const byCategory = await db.leaveType.findFirst({
    where: {
      organizationId,
      isActive: true,
      category: "VACATION",
    },
    select: {
      id: true,
      code: true,
    },
  });

  if (byCategory) {
    return byCategory;
  }

  return db.leaveType.findFirst({
    where: {
      organizationId,
      isActive: true,
      code: VACATION_LEAVE_TYPE_CODE,
    },
    select: {
      id: true,
      code: true,
    },
  });
}

/**
 * Find the contract-cycle vacation balance. Throws when the leave type or
 * balance is missing — callers must not invent a vacation balance.
 */
export async function findContractVacationLeaveBalance(
  db: LeaveDb,
  input: {
    organizationId: string;
    contractId: string;
    cycleStart: Date;
    cycleEnd: Date;
  },
): Promise<{
  id: string;
  leaveTypeId: string;
  reserved: Prisma.Decimal;
  taken: Prisma.Decimal;
  availableBalance: Prisma.Decimal;
}> {
  const vacationType = await resolveVacationLeaveTypeId(
    db,
    input.organizationId,
  );

  if (!vacationType) {
    throw new Error(
      "No vacation leave type is configured for this organization. Personal leave that draws from vacation cannot be posted.",
    );
  }

  const balance = await db.employeeLeaveBalance.findFirst({
    where: leaveBalanceCycleKey({
      contractId: input.contractId,
      leaveTypeId: vacationType.id,
      cycleStart: input.cycleStart,
      cycleEnd: input.cycleEnd,
    }),
    select: {
      id: true,
      leaveTypeId: true,
      reserved: true,
      taken: true,
      availableBalance: true,
    },
  });

  if (!balance) {
    throw new Error(
      "No vacation leave balance exists for this contract. Personal leave that draws from vacation cannot be posted.",
    );
  }

  return balance;
}

const movementFns = {
  reserve: applyLeaveReserve,
  approve: applyLeaveApprove,
  release: applyLeaveRelease,
  cancelTaken: applyLeaveCancelTaken,
  takeDirect: applyLeaveTakeDirect,
} as const;

const transactionTypes: Record<
  VacationSliceMovement,
  LeaveBalanceTransactionType
> = {
  reserve: LeaveBalanceTransactionType.REQUEST_RESERVED,
  approve: LeaveBalanceTransactionType.LEAVE_TAKEN,
  release: LeaveBalanceTransactionType.REQUEST_RELEASED,
  cancelTaken: LeaveBalanceTransactionType.REVERSAL,
  takeDirect: LeaveBalanceTransactionType.LEAVE_TAKEN,
};

/**
 * Apply the same reserve/approve/release/cancel/takeDirect movement to the
 * vacation balance for a persisted vacationSliceQuantity only. No-op when
 * the slice is null or not positive.
 *
 * Prefer `vacationLeaveBalanceId` when known (create/validate); otherwise
 * resolve by contract cycle.
 */
export async function applyVacationSliceBalanceMovement(input: {
  transaction: TransactionClient;
  movement: VacationSliceMovement;
  vacationSliceQuantity: Prisma.Decimal | string | null | undefined;
  employeeId: string;
  contractId: string;
  organizationId: string;
  cycleStart?: Date;
  cycleEnd?: Date;
  leaveRequestId: string;
  requestNumber: string | null;
  actorUserId: string;
  effectiveDate: Date;
  /** Optional: skip lookup when validate/create already resolved the id. */
  vacationLeaveBalanceId?: string | null;
  description: string;
}): Promise<void> {
  const quantity = positiveSliceQuantity(input.vacationSliceQuantity);

  if (!quantity) {
    return;
  }

  // Null = vacation (personal leave); else the leave this type is linked to.
  const { linkedLeaveTypeId } = await input.transaction.leaveRequest.findUniqueOrThrow({ where: { id: input.leaveRequestId }, select: { linkedLeaveTypeId: true } });

  let cycleStart = input.cycleStart;
  let cycleEnd = input.cycleEnd;

  // The vacation balance this request's slice was last posted to (leave-year
  // and contract-year cycles; follows a contract-year conversion).
  let postedBalanceId: string | null = null;
  if (!input.vacationLeaveBalanceId && (!cycleStart || !cycleEnd)) {
    postedBalanceId = await postedLinkedBalanceId(input.transaction, input.leaveRequestId, linkedLeaveTypeId);
  }

  if (linkedLeaveTypeId && !input.vacationLeaveBalanceId && !postedBalanceId) {
    throw new Error("We couldn't find the balance this leave's days came from. Ask HR to check the balance.");
  }

  if (!postedBalanceId && !input.vacationLeaveBalanceId && (!cycleStart || !cycleEnd)) {
    const contract = await input.transaction.employmentContract.findUnique({
      where: { id: input.contractId },
      select: { startDate: true, endDate: true },
    });

    if (!contract?.endDate) {
      throw new Error(
        "The employment contract for this leave request has no end date.",
      );
    }

    cycleStart = contract.startDate;
    cycleEnd = contract.endDate;
  }

  const knownBalanceId = input.vacationLeaveBalanceId ?? postedBalanceId;
  const balance = knownBalanceId
    ? await input.transaction.employeeLeaveBalance.findUnique({
        where: { id: knownBalanceId },
        select: {
          id: true,
          leaveTypeId: true,
          reserved: true,
          taken: true,
          availableBalance: true,
        },
      })
    : await findContractVacationLeaveBalance(input.transaction, {
        organizationId: input.organizationId,
        contractId: input.contractId,
        cycleStart: cycleStart!,
        cycleEnd: cycleEnd!,
      });

  if (!balance) {
    throw new Error(
      linkedLeaveTypeId ? "The leave balance these days came from no longer exists." : "The vacation leave balance for this personal leave request no longer exists.",
    );
  }

  const snapshot = {
    reserved: balance.reserved.toString(),
    taken: balance.taken.toString(),
    availableBalance: balance.availableBalance.toString(),
  };

  const next = movementFns[input.movement](snapshot, quantity);

  const balanceResult = await input.transaction.employeeLeaveBalance.updateMany(
    {
      where: {
        id: balance.id,
        reserved: balance.reserved,
        taken: balance.taken,
        availableBalance: balance.availableBalance,
      },
      data: {
        reserved: new Prisma.Decimal(next.reserved),
        taken: new Prisma.Decimal(next.taken),
        availableBalance: new Prisma.Decimal(next.availableBalance),
        lastCalculatedAt: new Date(),
      },
    },
  );

  if (balanceResult.count !== 1) {
    throw new Error(
      "Someone else changed this leave balance at the same time. Refresh the page and try again.",
    );
  }

  await input.transaction.leaveBalanceTransaction.create({
    data: {
      employeeId: input.employeeId,
      contractId: input.contractId,
      leaveTypeId: balance.leaveTypeId,
      leaveBalanceId: balance.id,
      transactionType: transactionTypes[input.movement],
      quantity: new Prisma.Decimal(quantity),
      balanceBefore: balance.availableBalance,
      balanceAfter: new Prisma.Decimal(next.availableBalance),
      effectiveDate: input.effectiveDate,
      referenceType: "LeaveRequest",
      referenceId: input.leaveRequestId,
      description: linkedLeaveTypeId ? `${LINKED_TEXT[input.movement]} leave request${input.requestNumber ? ` ${input.requestNumber}` : ""}.` : input.description,
      createdByUserId: input.actorUserId,
    },
  });
}
