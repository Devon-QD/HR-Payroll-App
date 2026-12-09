"use server";

import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { parseSuspensionInput } from "@/src/modules/payroll/lib/payroll-suspension";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";
import {
  createPayrollSuspension,
  endPayrollSuspension,
} from "@/src/modules/payroll/services/payroll-suspensions";

export type PayrollSuspensionActionResult = {
  status: "success" | "error";
  message: string;
  field?: "fromMonth" | "toMonth" | "reason";
};

function revalidateSuspensionPaths(employeeId: string) {
  revalidatePath(`/payroll/employees/${employeeId}`);
  revalidatePath("/payroll");
  revalidatePath("/payroll/runs");
}

/** Schedule "no pay" months for one employee (payroll.manage). */
export async function suspendEmployeePayroll(input: {
  employeeId: string;
  fromMonth: string;
  toMonth: string;
  reason: string;
}): Promise<PayrollSuspensionActionResult> {
  const actor = await requireActor("payroll.manage");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }
  const parsed = parseSuspensionInput(input);
  if (!parsed.ok) {
    return { status: "error", message: parsed.message, field: parsed.field };
  }
  const organization = await resolvePayrollOrganization({
    actorUserId: actor.actor.userId,
  });
  const result = await createPayrollSuspension({
    organizationId: organization.id,
    employeeId: input.employeeId,
    startsOn: parsed.startsOn,
    endsOn: parsed.endsOn,
    reason: parsed.reason,
    actorUserId: actor.actor.userId,
    audit: await getAuditRequestMetadata(),
  });
  if (!result.ok) {
    return { status: "error", message: result.message };
  }
  revalidateSuspensionPaths(input.employeeId);
  return { status: "success", message: result.message };
}

/** End (or cancel) a suspension; pay runs include the employee again. */
export async function endEmployeePayrollSuspension(input: {
  employeeId: string;
  suspensionId: string;
}): Promise<PayrollSuspensionActionResult> {
  const actor = await requireActor("payroll.manage");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }
  const organization = await resolvePayrollOrganization({
    actorUserId: actor.actor.userId,
  });
  const result = await endPayrollSuspension({
    organizationId: organization.id,
    suspensionId: input.suspensionId,
    actorUserId: actor.actor.userId,
    audit: await getAuditRequestMetadata(),
  });
  if (!result.ok) {
    return { status: "error", message: result.message };
  }
  revalidateSuspensionPaths(input.employeeId);
  return { status: "success", message: result.message };
}
