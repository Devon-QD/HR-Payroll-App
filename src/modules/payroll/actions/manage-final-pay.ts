"use server";

/** Final pay for a leaver: choose, send, approve. The checks are in services/final-pay. */
import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { ConcurrentChangeError } from "@/src/lib/db-concurrency";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireRecentMfa } from "@/src/modules/auth/data/require-recent-mfa";
import { parseLoanChoice } from "@/src/modules/payroll/lib/final-pay";
import { parseEarlyExitGratuity } from "@/src/modules/payroll/lib/gratuity-early-exit";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";
import {
  addFinalPayLine,
  approveFinalPay,
  chooseFinalPayGratuity,
  chooseFinalPayLoan,
  finishWithoutFinalPay,
  removeFinalPayLine,
  returnFinalPay,
  sendFinalPay,
  undoFinalPayApproval,
  type FinalPayActor,
  type FinalPayResult,
} from "@/src/modules/payroll/services/final-pay";
import { GratuityNotWorkedOut } from "@/src/modules/payroll/services/work-out-gratuity";

export type FinalPayActionResult = FinalPayResult & {
  /** Where to confirm who you are, when that is what stopped it. */
  verifyHref?: string;
};

const PREPARE = ["payroll.manage"] as const;
const APPROVE = ["payroll.pay_runs.approve", "payroll.view", "payroll.setup", "payroll.manage"] as const;
const text = (value: unknown, max = 500) => (typeof value === "string" ? value.trim().slice(0, max) : "");

async function act(permissions: readonly string[], caseId: unknown, work: (actor: FinalPayActor, caseId: string) => Promise<FinalPayResult>): Promise<FinalPayActionResult> {
  const gate = await requireActor(...permissions);
  if (!gate.ok) return { ok: false, message: gate.message };
  const id = text(caseId, 60);
  if (!id) return { ok: false, message: "Something went wrong opening this final pay. Refresh the page and try again." };
  const organization = await resolvePayrollOrganization({ actorUserId: gate.actor.userId });
  try {
    const result = await work(
      { organizationId: organization.id, userId: gate.actor.userId, employeeId: gate.actor.employeeId, permissions: gate.actor.permissions, audit: await getAuditRequestMetadata() },
      id,
    );
    if (result.ok) {
      revalidatePath("/payroll", "layout");
      revalidatePath("/people", "layout");
      revalidatePath("/notifications");
      revalidatePath("/");
    }
    return result;
  } catch (error) {
    if (error instanceof ConcurrentChangeError || error instanceof GratuityNotWorkedOut) return { ok: false, message: error.message };
    throw error;
  }
}

export async function chooseGratuityForFinalPay(caseId: string, choice: string) {
  const parsed = parseEarlyExitGratuity(choice);
  if (!parsed) return { ok: false, message: "Choose one of the two." };
  return act(PREPARE, caseId, (actor, id) => chooseFinalPayGratuity(actor, id, parsed));
}

export async function chooseLoanForFinalPay(caseId: string, input: { itemId: string; choice: string; agreement: string }) {
  const choice = parseLoanChoice(input?.choice);
  if (!choice) return { ok: false, message: "Choose how much to take." };
  return act(PREPARE, caseId, (actor, id) => chooseFinalPayLoan(actor, id, { itemId: text(input.itemId, 60), choice, agreement: text(input.agreement, 300) || null }));
}

export async function addLineToFinalPay(caseId: string, input: { kind: string; label: string; amount: string; isTaxable: boolean }) {
  const kind = input?.kind === "DEDUCTION" ? ("DEDUCTION" as const) : ("EARNING" as const);
  const raw = text(input?.amount, 30).replaceAll(",", "");
  return act(PREPARE, caseId, (actor, id) => addFinalPayLine(actor, id, { kind, label: text(input?.label, 80), amount: raw ? Number(raw) : Number.NaN, isTaxable: input?.isTaxable === true }));
}

export async function removeLineFromFinalPay(caseId: string, lineId: string) {
  return act(PREPARE, caseId, (actor, id) => removeFinalPayLine(actor, id, text(lineId, 60)));
}

export async function sendFinalPayForApproval(caseId: string) {
  return act(PREPARE, caseId, sendFinalPay);
}

export async function takeBackFinalPay(caseId: string) {
  return act(PREPARE, caseId, (actor, id) => returnFinalPay(actor, id, { reason: null, asApprover: false }));
}

export async function finishFinalPayAlreadyPaid(caseId: string) {
  return act(PREPARE, caseId, finishWithoutFinalPay);
}

export async function sendBackFinalPay(caseId: string, reason: string) {
  return act(APPROVE, caseId, (actor, id) => returnFinalPay(actor, id, { reason: text(reason), asApprover: true }));
}

export async function approveFinalPayAction(caseId: string): Promise<FinalPayActionResult> {
  // Approving pay needs a check of who you are in the last 15 minutes, as for pay runs.
  const stepUp = await requireRecentMfa({ next: `/payroll/final-pay/${text(caseId, 60)}` });
  if (!stepUp.ok) return { ok: false, message: stepUp.message, verifyHref: stepUp.href };
  return act(APPROVE, caseId, approveFinalPay);
}

export async function undoFinalPayApprovalAction(caseId: string) {
  return act(APPROVE, caseId, undoFinalPayApproval);
}
