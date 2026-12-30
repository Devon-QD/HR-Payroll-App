import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { DEFAULT_POLICY, DUPLICATE_POLICIES, FALLBACK_STEPS, PENDING_POLICIES, type FallbackStep, type GovernancePolicy } from "@/src/modules/governance/lib/model";

export const GOVERNANCE_SETTING_CODE = "workflow.governance";
type Db = Prisma.TransactionClient | typeof prisma;

export function parseGovernancePolicy(value: unknown): GovernancePolicy {
  const v = (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
  const flag = (key: keyof GovernancePolicy) => (typeof v[key] === "boolean" ? (v[key] as boolean) : (DEFAULT_POLICY[key] as boolean));
  const pick = <T extends string>(key: string, options: readonly T[], fallback: T) => (options.includes(v[key] as T) ? (v[key] as T) : fallback);
  const order = Array.isArray(v.fallback) ? [...new Set(v.fallback.filter((s): s is FallbackStep => FALLBACK_STEPS.includes(s as FallbackStep)))] : DEFAULT_POLICY.fallback;
  const limit = Number(v.maxSimultaneousAbsences);
  return {
    requireExplicitAuthority: flag("requireExplicitAuthority"),
    superiorsHoldAuthority: flag("superiorsHoldAuthority"),
    fallback: order.includes("PRIMARY") ? order : ["PRIMARY", ...order],
    duplicateOfficer: pick("duplicateOfficer", DUPLICATE_POLICIES, DEFAULT_POLICY.duplicateOfficer),
    pendingOnChange: pick("pendingOnChange", PENDING_POLICIES, DEFAULT_POLICY.pendingOnChange),
    returnToPrimary: flag("returnToPrimary"),
    coverageBeforeFinalApproval: flag("coverageBeforeFinalApproval"),
    maxSimultaneousAbsences: v.maxSimultaneousAbsences != null && Number.isInteger(limit) && limit > 0 ? limit : null,
    enforceStaffing: flag("enforceStaffing"),
    approveReportingChanges: flag("approveReportingChanges"),
    approveWorkflowChanges: flag("approveWorkflowChanges"),
    topDecider: typeof v.topDecider === "string" && v.topDecider ? v.topDecider.slice(0, 100) : null,
  };
}

export async function getGovernancePolicy(organizationId: string, db: Db = prisma): Promise<GovernancePolicy> {
  const row = await db.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: GOVERNANCE_SETTING_CODE } },
    select: { value: true },
  });
  return parseGovernancePolicy(row?.value);
}

export async function saveGovernancePolicy(tx: Prisma.TransactionClient, organizationId: string, policy: GovernancePolicy): Promise<void> {
  const value = policy as unknown as Prisma.InputJsonValue;
  await tx.domainSetting.upsert({
    where: { organizationId_settingCode: { organizationId, settingCode: GOVERNANCE_SETTING_CODE } },
    update: { value, version: { increment: 1 } },
    create: { organizationId, settingCode: GOVERNANCE_SETTING_CODE, moduleKey: "workflow", name: "Authority and approval policy", dataType: "JSON", value },
  });
}
