"use server";

/**
 * Pay engine: a month's hours for a daily-paid or hourly-paid person.
 * One person enters and submits; somebody else approves. Approved hours are
 * what the pay run pays; changing them afterwards takes the approval away,
 * and the person's open pay run is worked out again either way.
 */
import { assertSessionRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { getPayRules } from "@/src/modules/payroll/data/get-pay-rules";
import { payRulesOn } from "@/src/modules/payroll/lib/pay-rules";
import { revalidatePath } from "next/cache";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { loadSheetContracts, monthBounds, postedRunFor } from "@/src/modules/payroll/data/get-time-sheets";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { HOURS_NOT_APPROVED, hoursNotApprovedReason } from "@/src/modules/payroll/lib/hours-pay";
import { checkSheetDays, type SheetDay } from "@/src/modules/payroll/lib/time-sheet-rules";
import { getOvertimeRules } from "@/src/modules/payroll/data/get-overtime-rules";
import { overtimeVersionOn } from "@/src/modules/payroll/lib/overtime-rules";
import { refreshRunTotals } from "@/src/modules/payroll/services/payroll-suspensions";
import { resolvePayrollOrganization } from "@/src/modules/payroll/lib/resolve-payroll-organization";
import { recalculateAfterTaxChange } from "@/src/modules/payroll/services/recalculate-after-tax-change";
import { isOwnRecord } from "@/src/modules/payroll/services/contract-salary";

type Result = { ok: boolean; message: string };
type Gate = { userId: string; organizationId: string; periodKey: string; employeeId: string };

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;

async function gate(input: { employeeId?: unknown; periodKey?: unknown }): Promise<Gate | Result> {
  const access = await requireActor("payroll.manage");
  if (!access.ok) return { ok: false, message: access.message };
  const periodKey = typeof input?.periodKey === "string" ? input.periodKey : "";
  const employeeId = typeof input?.employeeId === "string" ? input.employeeId : "";
  if (!PERIOD.test(periodKey) || !employeeId) return { ok: false, message: "Pick a person and a month." };
  const organization = await resolvePayrollOrganization({ actorUserId: access.actor.userId });
  const employee = await prisma.employee.findFirst({ where: { id: employeeId, organizationId: organization.id }, select: { id: true } });
  if (!employee) return { ok: false, message: "That person is not in this organisation." };
  const posted = await postedRunFor(organization.id, employeeId, periodKey);
  if (posted) return { ok: false, message: `This month was paid in ${posted}, which is posted. Hours can't change now; pay any difference through a correction run.` };
  return { userId: access.actor.userId, organizationId: organization.id, periodKey, employeeId };
}

const failed = (value: Gate | Result): value is Result => "ok" in value;

/** Open pay runs for the person are worked out again with the new hours. */
async function refreshPay(actor: Gate, reason: string) {
  await recalculateAfterTaxChange({
    organizationId: actor.organizationId,
    employeeId: actor.employeeId,
    taxYear: Number(actor.periodKey.slice(0, 4)),
    actorUserId: actor.userId,
    reason,
    effectiveFrom: new Date(`${actor.periodKey}-01T00:00:00.000Z`),
    metadata: await getAuditRequestMetadata(),
  });
}

/** The person's place on the month's regular runs that are still open. */
async function openSlips(tx: Prisma.TransactionClient, actor: Gate) {
  return tx.payslip.findMany({
    where: {
      organizationId: actor.organizationId,
      employeeId: actor.employeeId,
      payrollPeriod: { periodKey: actor.periodKey },
      payRun: { runKind: "REGULAR", status: { in: ["DRAFT", "APPROVED"] } },
    },
    select: { id: true, status: true, exclusionReason: true, payRun: { select: { id: true, status: true, runNumber: true } } },
  });
}

/** Approved hours can't be taken back while an approved run is paying them. */
async function approvedRunPaying(actor: Gate): Promise<string | null> {
  const slips = await openSlips(prisma, actor);
  return slips.find((slip) => slip.payRun.status === "APPROVED" && slip.status !== "EXCLUDED")?.payRun.runNumber ?? null;
}

/**
 * Hours taken back: the person steps out of the month's draft run, named
 * with the reason, so nobody else's pay waits for them.
 */
async function stepOutOfRuns(tx: Prisma.TransactionClient, actor: Gate): Promise<string[]> {
  const left: string[] = [];
  for (const slip of await openSlips(tx, actor)) {
    if (slip.status === "EXCLUDED" || slip.payRun.status !== "DRAFT") continue;
    await lockAdvisoryXact(tx, "pay-run", slip.payRun.id);
    const changed = await tx.payslip.updateMany({
      where: { id: slip.id, status: "DRAFT", payRun: { status: "DRAFT" } },
      data: { status: "EXCLUDED", excludedAt: new Date(), excludedByUserId: actor.userId, exclusionReason: hoursNotApprovedReason(actor.periodKey) },
    });
    if (changed.count > 0) {
      await refreshRunTotals(tx, slip.payRun.id);
      left.push(slip.payRun.runNumber);
    }
  }
  return left;
}

/** Hours approved: anyone who stepped out for them goes back on the draft run. */
async function stepBackIn(tx: Prisma.TransactionClient, actor: Gate): Promise<string[]> {
  const back: string[] = [];
  for (const slip of await openSlips(tx, actor)) {
    if (slip.status !== "EXCLUDED" || slip.payRun.status !== "DRAFT" || !HOURS_NOT_APPROVED.test(slip.exclusionReason ?? "")) continue;
    await lockAdvisoryXact(tx, "pay-run", slip.payRun.id);
    await tx.payslip.update({ where: { id: slip.id }, data: { status: "DRAFT", excludedAt: null, excludedByUserId: null, exclusionReason: null } });
    back.push(slip.payRun.runNumber);
  }
  return back;
}

function revalidate(actor: Gate) {
  revalidatePath("/payroll/hours");
  revalidatePath(`/payroll/hours/${actor.employeeId}`);
  revalidatePath("/payroll/runs");
}

async function audit(tx: Prisma.TransactionClient, actor: Gate, sheetId: string, action: "CREATE" | "UPDATE" | "DELETE" | "APPROVE", description: string, values?: Record<string, unknown>) {
  await recordAuditEvent(tx, {
    ...(await getAuditRequestMetadata()),
    userId: actor.userId,
    organizationId: actor.organizationId,
    moduleKey: "payroll",
    action,
    entityType: "TimeSheet",
    entityId: sheetId,
    description,
    newValues: { employeeId: actor.employeeId, periodKey: actor.periodKey, ...values },
  });
}

function parseDays(value: unknown): SheetDay[] | null {
  if (!Array.isArray(value)) return null;
  const days: SheetDay[] = [];
  for (const row of value) {
    if (typeof row !== "object" || row == null) return null;
    const { date, hours } = row as { date?: unknown; hours?: unknown };
    if (typeof date !== "string" || typeof hours !== "number") return null;
    days.push({ date, hours });
  }
  return days;
}

/** Saves the month's hours as typed. Saving approved hours takes the approval away. */
export async function saveTimeSheet(input: { employeeId: string; periodKey: string; days: SheetDay[]; confirmLong?: boolean }): Promise<Result> {
  const actor = await gate(input);
  if (failed(actor)) return actor;
  const days = parseDays(input?.days);
  if (!days) return { ok: false, message: "The hours could not be read. Reload the page." };
  const contracts = (await loadSheetContracts(actor.organizationId, [actor.employeeId], actor.periodKey)).get(actor.employeeId) ?? [];
  const [{ versions: overtime }, payRules] = await Promise.all([getOvertimeRules(actor.organizationId), getPayRules(actor.organizationId)]);
  const problem = checkSheetDays({
    periodKey: actor.periodKey,
    days,
    contracts,
    confirmLong: input?.confirmLong === true,
    unitsPerHour: overtimeVersionOn(overtime, `${actor.periodKey}-01`)?.unitsPerHour,
    longDayHours: payRulesOn(payRules.versions, `${actor.periodKey}-01`).longDayHours,
  });
  if (problem) return { ok: false, message: problem };
  const paying = await approvedRunPaying(actor);
  if (paying) return { ok: false, message: `${paying} is approved and pays these hours. Send it back to draft before changing them.` };
  const bounds = monthBounds(actor.periodKey)!;
  const worked = days.filter((day) => day.hours > 0);
  const total = worked.reduce((sum, day) => sum + day.hours, 0);
  let wasApproved = false;
  let leftRuns: string[] = [];
  await prisma.$transaction(async (tx) => {
    const before = await tx.timeSheet.findUnique({
      where: { employeeId_periodKey: { employeeId: actor.employeeId, periodKey: actor.periodKey } },
      select: { id: true, status: true },
    });
    wasApproved = before?.status === "APPROVED";
    const sheet = before
      ? await tx.timeSheet.update({
          where: { id: before.id },
          data: {
            status: "DRAFT",
            submittedById: null,
            submittedAt: null,
            approvedById: null,
            approvedAt: null,
            returnNote: before.status === "DRAFT" ? undefined : "Changed after it was submitted, so it needs approving again.",
          },
          select: { id: true },
        })
      : await tx.timeSheet.create({
          data: {
            organizationId: actor.organizationId,
            employeeId: actor.employeeId,
            periodKey: actor.periodKey,
            periodStart: bounds.periodStart,
            periodEnd: bounds.periodEnd,
          },
          select: { id: true },
        });
    await tx.timeEntry.deleteMany({ where: { timeSheetId: sheet.id } });
    if (worked.length > 0) {
      await tx.timeEntry.createMany({
        data: worked.map((day) => ({ timeSheetId: sheet.id, date: new Date(`${day.date}T00:00:00.000Z`), hours: new Prisma.Decimal(day.hours) })),
      });
    }
    if (wasApproved) leftRuns = await stepOutOfRuns(tx, actor);
    await audit(tx, actor, sheet.id, before ? "UPDATE" : "CREATE", `Hours for ${actor.periodKey} saved: ${total} h on ${worked.length} days.`, { days: worked, leftRuns });
  });
  revalidate(actor);
  return {
    ok: true,
    message: wasApproved
      ? `Hours saved. They were approved, so they need approving again before they're paid.${leftRuns.length > 0 ? ` Left out of ${leftRuns.join(", ")} until then.` : ""}`
      : "Hours saved.",
  };
}

/** Sends the month's hours for approval. */
export async function submitTimeSheet(input: { employeeId: string; periodKey: string }): Promise<Result> {
  const actor = await gate(input);
  if (failed(actor)) return actor;
  const sheet = await prisma.timeSheet.findUnique({ where: { employeeId_periodKey: { employeeId: actor.employeeId, periodKey: actor.periodKey } }, select: { id: true, status: true } });
  if (!sheet) return { ok: false, message: "Save the hours first." };
  if (sheet.status !== "DRAFT") return { ok: false, message: "These hours are already sent for approval." };
  await prisma.$transaction(async (tx) => {
    await tx.timeSheet.update({ where: { id: sheet.id }, data: { status: "SUBMITTED", submittedById: actor.userId, submittedAt: new Date(), returnNote: null } });
    await audit(tx, actor, sheet.id, "UPDATE", `Hours for ${actor.periodKey} sent for approval.`);
  });
  revalidate(actor);
  return { ok: true, message: "Sent for approval. Somebody else has to approve them." };
}

/** Approves submitted hours. Not the person who sent them, and not your own. */
export async function approveTimeSheet(input: { employeeId: string; periodKey: string }): Promise<Result> {
  const actor = await gate(input);
  if (failed(actor)) return actor;
  const sheet = await prisma.timeSheet.findUnique({ where: { employeeId_periodKey: { employeeId: actor.employeeId, periodKey: actor.periodKey } }, select: { id: true, status: true, submittedById: true } });
  if (!sheet || sheet.status !== "SUBMITTED") return { ok: false, message: "These hours are not waiting for approval." };
  if (sheet.submittedById === actor.userId) return { ok: false, message: "You sent these hours, so somebody else has to approve them." };
  if (await isOwnRecord(actor.userId, actor.employeeId)) return { ok: false, message: "Somebody else has to approve your own hours." };
  let backOn: string[] = [];
  await prisma.$transaction(async (tx) => {
    // Only a sheet still waiting is approved, so two approvals at once can't both count.
    const changed = await tx.timeSheet.updateMany({ where: { id: sheet.id, status: "SUBMITTED" }, data: { status: "APPROVED", approvedById: actor.userId, approvedAt: new Date() } });
    if (changed.count === 0) throw new Error("STALE");
    backOn = await stepBackIn(tx, actor);
    await audit(tx, actor, sheet.id, "APPROVE", `Hours for ${actor.periodKey} approved.`, { backOn });
  }).catch((error: unknown) => {
    if (error instanceof Error && error.message === "STALE") return;
    throw error;
  });
  await refreshPay(actor, "hours approved");
  revalidate(actor);
  return {
    ok: true,
    message: `Hours approved. Open pay runs for the month pay them${backOn.length > 0 ? `; back on ${backOn.join(", ")}` : ""}.`,
  };
}

/** Sends submitted hours back with a reason, or takes an approval away. */
export async function returnTimeSheet(input: { employeeId: string; periodKey: string; reason: string }): Promise<Result> {
  const actor = await gate(input);
  if (failed(actor)) return actor;
  const reason = typeof input?.reason === "string" ? input.reason.trim() : "";
  if (reason.length < 3) return { ok: false, message: "Say what needs changing." };
  if (reason.length > 500) return { ok: false, message: "Keep the reason under 500 characters." };
  const sheet = await prisma.timeSheet.findUnique({ where: { employeeId_periodKey: { employeeId: actor.employeeId, periodKey: actor.periodKey } }, select: { id: true, status: true } });
  if (!sheet || sheet.status === "DRAFT") return { ok: false, message: "These hours are already open for changes." };
  const wasApproved = sheet.status === "APPROVED";
  if (wasApproved) {
    const paying = await approvedRunPaying(actor);
    if (paying) return { ok: false, message: `${paying} is approved and pays these hours. Send it back to draft before reopening them.` };
  }
  let leftRuns: string[] = [];
  await prisma.$transaction(async (tx) => {
    await tx.timeSheet.update({
      where: { id: sheet.id },
      data: { status: "DRAFT", submittedById: null, submittedAt: null, approvedById: null, approvedAt: null, returnNote: reason },
    });
    if (wasApproved) leftRuns = await stepOutOfRuns(tx, actor);
    await audit(tx, actor, sheet.id, "UPDATE", `Hours for ${actor.periodKey} ${wasApproved ? "reopened" : "sent back"}: ${reason}`, { leftRuns });
  });
  revalidate(actor);
  return {
    ok: true,
    message: wasApproved
      ? `Hours reopened. They won't be paid until approved again.${leftRuns.length > 0 ? ` Left out of ${leftRuns.join(", ")} until then.` : ""}`
      : "Hours sent back for changes.",
  };
}

/** Deletes hours that are not approved. */
export async function deleteTimeSheet(input: { employeeId: string; periodKey: string }): Promise<Result> {
  const actor = await gate(input);
  if (failed(actor)) return actor;
  const deletion = await assertSessionRecordDeletionAllowed();
  if (!deletion.ok) return { ok: false, message: deletion.message };
  const sheet = await prisma.timeSheet.findUnique({ where: { employeeId_periodKey: { employeeId: actor.employeeId, periodKey: actor.periodKey } }, select: { id: true, status: true } });
  if (!sheet) return { ok: false, message: "There are no hours to delete." };
  if (sheet.status === "APPROVED") return { ok: false, message: "Reopen approved hours before deleting them." };
  await prisma.$transaction(async (tx) => {
    await tx.timeSheet.delete({ where: { id: sheet.id } });
    await audit(tx, actor, sheet.id, "DELETE", `Hours for ${actor.periodKey} deleted.`);
  });
  revalidate(actor);
  return { ok: true, message: "Hours deleted." };
}
