import { prisma } from "@/lib/prisma";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

/** Agreements a contract can name: those offered, plus the one it already names. */
export async function getCollectiveAgreementOptions(includeId?: string | null) {
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return [];
  return prisma.collectiveAgreement.findMany({
    where: { organizationId, OR: [{ isActive: true }, ...(includeId ? [{ id: includeId }] : [])] },
    orderBy: { name: "asc" },
    select: { id: true, name: true, isActive: true },
  });
}
