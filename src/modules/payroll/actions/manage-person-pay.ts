"use server";

/** Salary, back pay and whether this payroll pays a person at all. */
import { assertSessionRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";
import { addToDraftRun } from "@/src/modules/payroll/services/add-to-draft-run";
import { decideBackPay, prepareBackPay, withdrawBackPayDecision } from "@/src/modules/payroll/services/back-pay";
import { setContractSalary, setPayrollStanding, type PayrollResult } from "@/src/modules/payroll/services/contract-salary";
import { deleteNisBenefit, saveNisBenefit } from "@/src/modules/payroll/services/nis-benefit";

const text = (value: unknown, max = 500) => (typeof value === "string" ? value.trim().slice(0, max) : "");
/** Null for empty; NaN, which every service refuses, for anything not a number. */
const amount = (value: unknown) => {
  const raw = text(value, 30).replaceAll(",", "");
  return raw ? Number(raw) : null;
};

async function payrollActor() {
  const gate = await requireActor("payroll.manage");
  if (!gate.ok) return gate;
  const organization = await resolvePayrollOrganization({ actorUserId: gate.actor.userId });
  return { ok: true as const, actor: { userId: gate.actor.userId, organizationId: organization.id, defaultCurrency: organization.defaultCurrency, audit: await getAuditRequestMetadata() } };
}

function refresh(employeeId?: string) {
  if (employeeId) {
    revalidatePath(`/payroll/employees/${employeeId}`);
    revalidatePath(`/people/employees/${employeeId}`, "layout");
  }
  revalidatePath("/payroll", "layout");
  revalidatePath("/people/lifecycle", "layout");
  revalidatePath("/");
}

export async function saveContractSalary(input: { employeeId: string; contractId: string; salary: string; from: string; approvedOn: string; reference: string }): Promise<PayrollResult> {
  const gate = await payrollActor();
  if (!gate.ok) return { ok: false, message: gate.message };
  const [employeeId, contractId] = [text(input?.employeeId, 60), text(input?.contractId, 60)];
  const result = await setContractSalary(gate.actor, {
    employeeId,
    contractId,
    salary: amount(input?.salary) ?? Number.NaN,
    from: text(input?.from, 10),
    approvedOn: text(input?.approvedOn, 10) || null,
    reference: text(input?.reference, 200) || null,
  });
  if (!result.ok) return result;
  // The salary is saved. Draft runs, the onboarding task and notices follow it.
  try {
    const { syncPayrollReadinessAfterContractActivate } = await import("@/src/modules/hr/services/sync-payroll-readiness-after-activate");
    await syncPayrollReadinessAfterContractActivate({ employeeId, contractId, organizationId: gate.actor.organizationId, actorUserId: gate.actor.userId });
  } catch (error) {
    console.error("[salary] could not update what depends on it:", error);
  }
  refresh(employeeId);
  return result;
}

export async function savePayrollStanding(input: { employeeId: string; paidHere: boolean; note: string }): Promise<PayrollResult> {
  const gate = await payrollActor();
  if (!gate.ok) return { ok: false, message: gate.message };
  const result = await setPayrollStanding(gate.actor, { employeeId: text(input?.employeeId, 60), paidHere: input?.paidHere === true, note: text(input?.note, 300) });
  if (result.ok) refresh(text(input.employeeId, 60));
  return result;
}

export async function prepareBackPayRun(input: { employeeId: string; periodId: string }): Promise<PayrollResult & { payRunId?: string }> {
  const gate = await payrollActor();
  if (!gate.ok) return { ok: false, message: gate.message };
  const result = await prepareBackPay(gate.actor, { employeeId: text(input?.employeeId, 60), periodId: text(input?.periodId, 60) });
  if (result.ok) refresh(text(input.employeeId, 60));
  return result;
}

export async function saveBackPayDecision(input: { employeeId: string; periodId: string; outcome: string; amount: string; paidOn: string; note: string }): Promise<PayrollResult> {
  const gate = await payrollActor();
  if (!gate.ok) return { ok: false, message: gate.message };
  const result = await decideBackPay(gate.actor, {
    employeeId: text(input?.employeeId, 60),
    periodId: text(input?.periodId, 60),
    outcome: text(input?.outcome, 20),
    amount: amount(input?.amount),
    paidOn: text(input?.paidOn, 10) || null,
    note: text(input?.note),
  });
  if (result.ok) refresh(text(input.employeeId, 60));
  return result;
}

export async function takeBackBackPayDecision(input: { employeeId: string; decisionId: string }): Promise<PayrollResult> {
  const gate = await payrollActor();
  if (!gate.ok) return { ok: false, message: gate.message };
  const result = await withdrawBackPayDecision(gate.actor, text(input?.decisionId, 60));
  if (result.ok) refresh(text(input.employeeId, 60));
  return result;
}

export async function addPersonToRun(input: { payRunId: string; employeeId: string }): Promise<PayrollResult> {
  const gate = await payrollActor();
  if (!gate.ok) return { ok: false, message: gate.message };
  const result = await addToDraftRun(gate.actor, { payRunId: text(input?.payRunId, 60), employeeId: text(input?.employeeId, 60) });
  if (result.ok) refresh();
  return result;
}

export async function saveLeaveNisBenefit(input: { employeeId: string; leaveRequestId: string; amount: string; note: string }): Promise<PayrollResult> {
  const gate = await payrollActor();
  if (!gate.ok) return { ok: false, message: gate.message };
  const result = await saveNisBenefit(gate.actor, { leaveRequestId: text(input?.leaveRequestId, 60), amount: amount(input?.amount), note: text(input?.note, 300) || null });
  if (result.ok) refresh(text(input.employeeId, 60));
  return result;
}

export async function deleteLeaveNisBenefit(input: { employeeId: string; leaveRequestId: string }): Promise<PayrollResult> {
  const gate = await payrollActor();
  if (!gate.ok) return { ok: false, message: gate.message };
  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return { ok: false, message: deletion.message };
  const result = await deleteNisBenefit(gate.actor, text(input?.leaveRequestId, 60));
  if (result.ok) refresh(text(input.employeeId, 60));
  return result;
}
