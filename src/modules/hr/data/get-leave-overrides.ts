import { getKeptDaysByBalance } from "@/src/modules/hr/data/get-kept-leave";
import type { LeaveOverrideKind } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import { getProfileAssignments } from "@/src/modules/hr/data/get-leave-terms";
import { leaveTermsOn } from "@/src/modules/hr/lib/employment-profile";

export type LeaveOverrideRow = {
  id: string;
  kind: LeaveOverrideKind;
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
  /** Null on exceptions recorded before this was asked. */
  authorisedByName: string | null;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  documentName: string | null;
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
  /** Officers who may have authorised it: anyone with an account but this person. */
  officers: { id: string; name: string }[];
  /** Leave their employment profile does not offer today. Empty without a profile. */
  notOffered: { id: string; name: string }[];
  profileName: string | null;
  /** Live contracts and the leave types that have a waiting period. */
  waivable: { contractId: string; contractLabel: string; leaveTypeId: string; leaveTypeName: string; /** 0: only its events ask for service or notice. */ months: number }[];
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
        authorisedByUserId: true,
        effectiveFrom: true,
        effectiveTo: true,
        fileName: true,
        createdAt: true,
        leaveType: { select: { name: true } },
      },
    }),
    prisma.employeeLeaveBalance.findMany({
      where: { employeeId, supersededAt: null, leaveType: { requiresBalance: true } },
      orderBy: [{ cycleStart: "desc" }, { leaveType: { sortOrder: "asc" } }, { leaveType: { name: "asc" } }, { id: "asc" }],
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

  const userIds = [...new Set(rows.flatMap((row) => [row.recordedByUserId, row.authorisedByUserId]).filter((id): id is string => Boolean(id)))];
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

  const { organizationId } = await prisma.employee.findUniqueOrThrow({ where: { id: employeeId }, select: { organizationId: true } });
  // Leave for an event may ask for service or notice too, often with no balance.
  const [eventTypes, liveContracts] = await Promise.all([
    prisma.leaveType.findMany({
      where: { organizationId, isActive: true, eventVersions: { some: { status: "ACTIVATED", kinds: { some: { OR: [{ minimumServiceMonths: { not: null } }, { minimumDaysWorked: { not: null } }, { noticeDaysBeforeEvent: { not: null } }] } } } } },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }),
    prisma.employmentContract.findMany({ where: { employeeId, isCurrent: true, status: "ACTIVE" }, orderBy: { startDate: "desc" }, select: { id: true, contractNumber: true, startDate: true, endDate: true } }),
  ]);
  for (const contract of liveContracts) {
    for (const type of eventTypes) {
      const key = `${contract.id}:${type.id}`;
      if (!waivable.has(key)) waivable.set(key, { contractId: contract.id, contractLabel: contractLabel(contract), leaveTypeId: type.id, leaveTypeName: type.name, months: 0 });
    }
  }
  const [officers, types, assignments] = await Promise.all([
    prisma.user.findMany({ where: { organizationId, isActive: true, OR: [{ employeeId: null }, { employeeId: { not: employeeId } }] }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], select: { id: true, firstName: true, lastName: true } }),
    prisma.leaveType.findMany({ where: { organizationId, isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    getProfileAssignments(employeeId),
  ]);
  const terms = leaveTermsOn(assignments, todayIsoDate());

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
        authorisedByName: row.authorisedByUserId ? (userName.get(row.authorisedByUserId) ?? null) : null,
        effectiveFrom: row.effectiveFrom ? day(row.effectiveFrom) : null,
        effectiveTo: row.effectiveTo ? day(row.effectiveTo) : null,
        documentName: row.fileName,
        createdAt: row.createdAt.toISOString(),
      };
    }),
    balances: options,
    officers: officers.map((user) => ({ id: user.id, name: `${user.firstName} ${user.lastName}`.trim() })),
    notOffered: terms ? types.filter((type) => !terms.offered.has(type.id)) : [],
    profileName: terms?.profileName ?? null,
    waivable: [...waivable.values()],
  };
}
