import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { todayIsoDate } from "@/src/lib/today";
import {
  DEFAULT_LEAVE_RULES,
  LEAVE_RULES_SETTING_CODE,
  parseLeaveRulesSettings,
  type LeaveRulesSettings,
} from "@/src/modules/hr/lib/leave-rules";

type Db = Prisma.TransactionClient | typeof prisma;

/** Settings → Leave → Leave rules (DomainSetting `leave.rules`). */
export async function getLeaveRules(organizationId: string, db: Db = prisma): Promise<LeaveRulesSettings> {
  const setting = await db.domainSetting.findFirst({
    where: { organizationId, settingCode: LEAVE_RULES_SETTING_CODE },
    select: { value: true },
  });
  return setting ? parseLeaveRulesSettings(setting.value) : { ...DEFAULT_LEAVE_RULES };
}

/**
 * Leave type ids whose waiting period HR waived for this contract (override).
 * With `leaveStart`, only waivers for leave starting that day; without, every
 * one that has not ended yet, for showing what can be asked for.
 */
export async function getWaivedWaitingPeriodLeaveTypeIds(contractId: string, db: Db = prisma, leaveStart?: Date): Promise<Set<string>> {
  const day = leaveStart ?? new Date(`${todayIsoDate()}T00:00:00.000Z`);
  const rows = await db.leaveOverride.findMany({
    where: {
      contractId,
      kind: "WAIVE_WAITING_PERIOD",
      AND: [
        { OR: [{ effectiveTo: null }, { effectiveTo: { gte: day } }] },
        ...(leaveStart ? [{ OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: day } }] }] : []),
      ],
    },
    select: { leaveTypeId: true },
  });
  return new Set(rows.map((row) => row.leaveTypeId));
}
