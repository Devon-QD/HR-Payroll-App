import { getKeptDaysByBalance } from "@/src/modules/hr/data/get-kept-leave";
import { prisma } from "@/lib/prisma";

export type LeaveOverrideRow = {
  id: string;
  kind: "MOVE_TO_CONTRACT" | "WAIVE_WAITING_PERIOD" | "KEEP_AT_CONTRACT_END";
  /** KEEP_AT_CONTRACT_END: kept days not yet moved to the next contract. */
  stillToMove: number | null;
  leaveTypeName: string;
  quantity: string | null;
  takenOffSource: string | null;
  fromLabel: string | null;
  toLabel: string | null;
  contractLabel: string;
  reason: string;
  authority: string;
  recordedByName: string | null;
  createdAt: string;
};

export type LeaveOverrideBalanceOption = {
  id: string;
  leaveTypeId: string;
  leaveTypeName: string;
  contractId: string;
  label: string;
  available: string;
  lost: string;
  /** On a contract that is still live (a place days can be moved to). */
  isLive: boolean;
  /** Days already kept on approval and not moved yet. */
  kept: number;
};

export type LeaveOverridePanelData = {
  overrides: LeaveOverrideRow[];
  balances: LeaveOverrideBalanceOption[];
  /** Live contracts and the leave types that have a waiting period. */
  waivable: { contractId: string; contractLabel: string; leaveTypeId: string; leaveTypeName: string; months: number }[];
};

function day(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function contractLabel(contract: { contractNumber: string | null; startDate: Date; endDate: Date | null }): string {
  const period = `${day(contract.startDate)} – ${contract.endDate ? day(contract.endDate) : "open-ended"}`;
  return contract.contractNumber ? `${contract.contractNumber} (${period})` : `Contract ${period}`;
}

/** Leave balances → Overrides: what was recorded, and what can be chosen. */
export async function getLeaveOverridePanelData(employeeId: string): Promise<LeaveOverridePanelData> {
  const [rows, balances] = await Promise.all([
    prisma.leaveOverride.findMany({
      where: { employeeId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        kind: true,
        contractId: true,
        fromBalanceId: true,
        toBalanceId: true,
        quantity: true,
        takenOffSource: true,
        reason: true,
        authority: true,
        recordedByUserId: true,
        createdAt: true,
        leaveType: { select: { name: true } },
      },
    }),
    prisma.employeeLeaveBalance.findMany({
      where: { employeeId, supersededAt: null, leaveType: { requiresBalance: true } },
      orderBy: [{ cycleStart: "desc" }],
      select: {
        id: true,
        leaveTypeId: true,
        contractId: true,
        cycleStart: true,
        cycleEnd: true,
        availableBalance: true,
        expired: true,
        leaveType: { select: { name: true, waitBeforeUseMonths: true, isActive: true } },
        contract: {
          select: { id: true, contractNumber: true, startDate: true, endDate: true, isCurrent: true, status: true },
        },
      },
    }),
  ]);

  const kept = await getKeptDaysByBalance(balances.map((balance) => balance.id));
  const balanceLabel = new Map<string, string>();
  const options: LeaveOverrideBalanceOption[] = balances.map((balance) => {
    const label = `${balance.leaveType.name}, ${day(balance.cycleStart)} – ${day(balance.cycleEnd)}${
      balance.contract.contractNumber ? ` (${balance.contract.contractNumber})` : ""
    }`;
    balanceLabel.set(balance.id, label);
    return {
      id: balance.id,
      leaveTypeId: balance.leaveTypeId,
      leaveTypeName: balance.leaveType.name,
      contractId: balance.contractId,
      label,
      available: balance.availableBalance.toString(),
      lost: balance.expired.toString(),
      isLive: balance.contract.isCurrent && balance.contract.status === "ACTIVE",
      kept: kept.get(balance.id) ?? 0,
    };
  });

  const contracts = new Map<string, (typeof balances)[number]["contract"]>();
  for (const balance of balances) contracts.set(balance.contractId, balance.contract);
  const missing = rows.map((row) => row.contractId).filter((id) => !contracts.has(id));
  if (missing.length > 0) {
    const extra = await prisma.employmentContract.findMany({
      where: { id: { in: missing } },
      select: { id: true, contractNumber: true, startDate: true, endDate: true, isCurrent: true, status: true },
    });
    for (const contract of extra) contracts.set(contract.id, contract);
  }

  const userIds = [...new Set(rows.map((row) => row.recordedByUserId).filter((id): id is string => Boolean(id)))];
  const users = userIds.length
    ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, firstName: true, lastName: true } })
    : [];
  const userName = new Map(users.map((user) => [user.id, `${user.firstName} ${user.lastName}`.trim()]));

  const waivable = new Map<string, LeaveOverridePanelData["waivable"][number]>();
  for (const balance of balances) {
    const months = balance.leaveType.waitBeforeUseMonths ?? 0;
    if (months <= 0 || !balance.leaveType.isActive) continue;
    if (!(balance.contract.isCurrent && balance.contract.status === "ACTIVE")) continue;
    const key = `${balance.contractId}:${balance.leaveTypeId}`;
    if (waivable.has(key)) continue;
    waivable.set(key, {
      contractId: balance.contractId,
      contractLabel: contractLabel(balance.contract),
      leaveTypeId: balance.leaveTypeId,
      leaveTypeName: balance.leaveType.name,
      months,
    });
  }

  return {
    overrides: rows.map((row) => {
      const contract = contracts.get(row.contractId);
      return {
        id: row.id,
        kind: row.kind,
        stillToMove:
          row.kind === "KEEP_AT_CONTRACT_END" && row.fromBalanceId ? (kept.get(row.fromBalanceId) ?? 0) : null,
        leaveTypeName: row.leaveType.name,
        quantity: row.quantity?.toString() ?? null,
        takenOffSource: row.takenOffSource?.toString() ?? null,
        fromLabel: row.fromBalanceId ? (balanceLabel.get(row.fromBalanceId) ?? "A balance no longer shown") : null,
        toLabel: row.toBalanceId ? (balanceLabel.get(row.toBalanceId) ?? "A balance no longer shown") : null,
        contractLabel: contract ? contractLabel(contract) : "Contract no longer on file",
        reason: row.reason,
        authority: row.authority,
        recordedByName: row.recordedByUserId ? (userName.get(row.recordedByUserId) ?? null) : null,
        createdAt: row.createdAt.toISOString(),
      };
    }),
    balances: options,
    waivable: [...waivable.values()],
  };
}
