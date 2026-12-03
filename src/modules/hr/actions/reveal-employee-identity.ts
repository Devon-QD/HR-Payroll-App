"use server";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  canRevealEmployeeIdentity,
  isRevealableIdentityField,
  redactIdentityForAudit,
} from "@/src/modules/hr/lib/redact-identity";

export type RevealIdentityResult =
  | { ok: true; value: string }
  | { ok: false; message: string };

const FIELD_LABEL = {
  nisNumber: "NIS number",
  birNumber: "BIR number",
  idNumber: "ID number",
} as const;

/**
 * Reveal one masked identity value (NIS, BIR, ID number) on an employee
 * record. Same viewers as before masking; every reveal writes an audit event
 * (the audit row itself keeps only the last four).
 */
export async function revealEmployeeIdentity(
  employeeId: string,
  field: string,
): Promise<RevealIdentityResult> {
  const session = await requireActor();
  if (!session.ok) {
    return { ok: false, message: session.message };
  }
  const capabilities = session.actor;
  if (typeof employeeId !== "string" || !employeeId || !isRevealableIdentityField(field)) {
    return { ok: false, message: "This value cannot be revealed." };
  }

  const allowed = canRevealEmployeeIdentity({
    isOwnProfile: capabilities.employeeId === employeeId,
    canViewOwnProfile: capabilities.can("people.profile.view_own"),
    canManagePeople: capabilities.can("people.manage"),
    canViewPayroll: capabilities.canAny("payroll.view", "payroll.manage"),
  });
  const organizationId = await getSessionOrganizationId();
  if (!allowed || !organizationId) {
    return { ok: false, message: "You do not have access to this value." };
  }

  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, organizationId },
    select: { id: true, employeeNumber: true, nisNumber: true, birNumber: true, idNumber: true },
  });
  const value = employee?.[field]?.trim();
  if (!employee || !value) {
    return { ok: false, message: "Nothing to reveal." };
  }

  const metadata = await getAuditRequestMetadata();
  await recordAuditEvent(prisma, {
    userId: capabilities.userId,
    organizationId,
    moduleKey: "hr",
    action: "REVEAL",
    entityType: "Employee",
    entityId: employee.id,
    description: `Revealed ${FIELD_LABEL[field]} on employee ${employee.employeeNumber}`,
    newValues: { field, value: redactIdentityForAudit(value) },
    ...metadata,
  });

  return { ok: true, value };
}
