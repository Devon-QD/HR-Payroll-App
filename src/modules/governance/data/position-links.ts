/**
 * What in governance depends on a position. None of these are foreign keys, so
 * the database would not stop a delete that leaves a route pointing nowhere.
 * Ended records count too: they are history, and history names its position.
 */
import { prisma } from "@/lib/prisma";

export async function countPositionLinks(organizationId: string, positionId: string): Promise<number> {
  const [rules, authorities, members, decisions, versions] = await Promise.all([
    prisma.governanceRule.count({ where: { organizationId, OR: [{ targetPositionId: positionId }, { scopeType: "POSITION", scopeId: positionId }] } }),
    prisma.signingAuthority.count({ where: { organizationId, OR: [{ holderType: "POSITION", holderId: positionId }, { scopeType: "POSITION", scopeId: positionId }] } }),
    prisma.authorityGroupMember.count({ where: { positionId, group: { organizationId } } }),
    prisma.workflowDecision.count({ where: { actorPositionId: positionId } }),
    prisma.approvalPolicyVersion.findMany({ where: { organizationId, processKey: { startsWith: "template:" } }, select: { config: true } }),
  ]);
  return rules + authorities + members + decisions + versions.filter((v) => JSON.stringify(v.config).includes(`"${positionId}"`)).length;
}
