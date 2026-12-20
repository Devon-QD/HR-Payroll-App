import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";

/**
 * Which audit rows the signed-in person may see in the audit trail and its
 * export: their own organisation's rows. Rows written before entries carried
 * an organisation (organizationId is null) are history the owner relies on:
 * system administrators always see them, and so does everyone who can open
 * the audit trail while the install holds only one organisation (nothing to
 * keep apart).
 *
 * With no signed-in user nothing matches (fail closed).
 */
export function auditOrganizationWhere(input: {
  organizationId: string | null;
  isSystemAdmin: boolean;
  singleOrganization?: boolean;
}): Prisma.AuditEventWhereInput {
  if (!input.organizationId) {
    return { id: { in: [] } };
  }
  if (input.singleOrganization || input.isSystemAdmin) {
    return {
      OR: [{ organizationId: input.organizationId }, { organizationId: null }],
    };
  }
  return { organizationId: input.organizationId };
}

export async function getAuditOrganizationScope(): Promise<Prisma.AuditEventWhereInput> {
  const [user, capabilities, organizationCount] = await Promise.all([
    getCurrentUser(),
    getUserCapabilities(),
    prisma.organization.count(),
  ]);
  return auditOrganizationWhere({
    organizationId: user?.organizationId ?? null,
    isSystemAdmin: capabilities?.isSystemAdmin === true,
    singleOrganization: organizationCount <= 1,
  });
}
