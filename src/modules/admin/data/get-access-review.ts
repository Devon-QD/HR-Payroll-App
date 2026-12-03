import "server-only";

import { prisma } from "@/lib/prisma";
import {
  type AccessReviewRow,
  isReviewDue,
  reviewUser,
  sortReviewRows,
} from "@/src/modules/admin/lib/access-review";

export const ACCESS_REVIEW_AUDIT_ACTION = "ACCESS_REVIEW";

export type AccessReviewData = {
  rows: AccessReviewRow[];
  lastReview: { at: string; by: string | null; note: string | null } | null;
  due: boolean;
};

export async function getLastAccessReview(organizationId: string) {
  return prisma.auditEvent.findFirst({
    where: { organizationId, action: ACCESS_REVIEW_AUDIT_ACTION },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true, userId: true, description: true, newValues: true },
  });
}

/** Every active account in the organisation, with its roles and review flags. */
export async function getAccessReview(organizationId: string, now = new Date()): Promise<AccessReviewData> {
  const [users, last] = await Promise.all([
    // board-allowed: the access review covers every account that can sign in
    prisma.user.findMany({
      where: { organizationId, isActive: true },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        lastLoginAt: true,
        createdAt: true,
        employee: { select: { employmentStatus: true, isArchived: true, terminationDate: true } },
        mfaFactors: { where: { status: "ACTIVE" }, select: { id: true } },
        roles: {
          where: { status: "ACTIVE", revokedAt: null },
          select: {
            effectiveFrom: true,
            effectiveUntil: true,
            role: {
              select: {
                code: true,
                name: true,
                permissions: { select: { permission: { select: { code: true } } } },
              },
            },
          },
        },
      },
    }),
    getLastAccessReview(organizationId),
  ]);

  const rows = users.map((user) => {
    const employee = user.employee;
    const employeeLeft = Boolean(
      employee &&
        (employee.isArchived ||
          employee.employmentStatus === "TERMINATED" ||
          employee.employmentStatus === "RETIRED" ||
          (employee.terminationDate && employee.terminationDate < now)),
    );
    const current = user.roles.filter((row) => row.effectiveFrom <= now);
    return reviewUser(
      {
        id: user.id,
        name: `${user.firstName} ${user.lastName}`.trim() || user.email,
        email: user.email,
        lastLoginAt: user.lastLoginAt,
        createdAt: user.createdAt,
        mfaActive: user.mfaFactors.length > 0,
        employeeLeft,
        roles: current.map((row) => ({ code: row.role.code, name: row.role.name, effectiveUntil: row.effectiveUntil })),
        permissions: current
          .filter((row) => !row.effectiveUntil || row.effectiveUntil >= now)
          .flatMap((row) => row.role.permissions.map((grant) => grant.permission.code)),
      },
      now,
    );
  });

  let lastReview: AccessReviewData["lastReview"] = null;
  if (last) {
    const reviewer = last.userId
      ? await prisma.user.findUnique({ where: { id: last.userId }, select: { firstName: true, lastName: true } })
      : null;
    const note = (last.newValues as { note?: string } | null)?.note ?? null;
    lastReview = {
      at: last.createdAt.toISOString(),
      by: reviewer ? `${reviewer.firstName} ${reviewer.lastName}` : null,
      note,
    };
  }

  return { rows: sortReviewRows(rows), lastReview, due: isReviewDue(last?.createdAt ?? null, now) };
}
