import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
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

/** Leave type ids whose waiting period HR waived for this contract (override). */
export async function getWaivedWaitingPeriodLeaveTypeIds(contractId: string, db: Db = prisma): Promise<Set<string>> {
  const rows = await db.leaveOverride.findMany({
    where: { contractId, kind: "WAIVE_WAITING_PERIOD" },
    select: { leaveTypeId: true },
  });
  return new Set(rows.map((row) => row.leaveTypeId));
}
