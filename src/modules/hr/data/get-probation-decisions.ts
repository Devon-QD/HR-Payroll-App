import { prisma } from "@/lib/prisma";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { formatAuthority, type ProbationOutcome } from "@/src/modules/hr/lib/probation-decision";
import { canSeeRecord, getRegistryViewer, hasWorkspaceAccess } from "@/src/modules/registry/data/registry-access";

export type ProbationDecisionRecord = {
  id: string;
  outcome: ProbationOutcome;
  decidedOn: string;
  previousProbationEndDate: string | null;
  newProbationEndDate: string | null;
  lastWorkingDay: string | null;
  reason: string | null;
  authorityType: string | null;
  authorityNumber: string | null;
  authorityDate: string | null;
  authorityLabel: string | null;
  /** Only when the viewer may open the Registry reference. */
  registryHref: string | null;
  decidedBy: string | null;
  closed: boolean;
  withdrawn: { on: string; by: string | null; reason: string | null } | null;
};

const iso = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;
const name = (user: { firstName: string; lastName: string } | null) =>
  user ? `${user.firstName} ${user.lastName}`.trim() : null;

/**
 * Decisions on a contract, newest first. HR only: callers check that the
 * viewer manages contracts, because reasons and planned last days are here.
 */
export async function getProbationDecisions(contractId: string): Promise<ProbationDecisionRecord[]> {
  const [organizationId, viewer] = await Promise.all([requireSessionOrganizationId(), getRegistryViewer()]);
  const rows = await prisma.employmentProbationDecision.findMany({
    where: { contractId, contract: { employee: { organizationId } } },
    orderBy: { createdAt: "desc" },
    include: {
      decidedBy: { select: { firstName: true, lastName: true } },
      voidedBy: { select: { firstName: true, lastName: true } },
      registryRecord: {
        select: {
          id: true,
          organizationId: true,
          createdByUserId: true,
          departmentId: true,
          confidentiality: true,
          deletedAt: true,
        },
      },
    },
  });
  const registry = viewer?.settings.enabled && hasWorkspaceAccess(viewer) ? viewer : null;
  return rows.map((row) => ({
    id: row.id,
    outcome: row.outcome as ProbationOutcome,
    decidedOn: iso(row.decidedOn)!,
    previousProbationEndDate: iso(row.previousProbationEndDate),
    newProbationEndDate: iso(row.newProbationEndDate),
    lastWorkingDay: iso(row.lastWorkingDay),
    reason: row.reason,
    authorityType: row.authorityType,
    authorityNumber: row.authorityNumber,
    authorityDate: iso(row.authorityDate),
    authorityLabel: formatAuthority(row),
    registryHref:
      registry && row.registryRecord && canSeeRecord(registry, row.registryRecord)
        ? `/registry/${row.registryRecord.id}`
        : null,
    decidedBy: name(row.decidedBy),
    closed: row.appliedAt !== null,
    withdrawn: row.voidedAt
      ? { on: iso(row.voidedAt)!, by: name(row.voidedBy), reason: row.voidReason }
      : null,
  }));
}
