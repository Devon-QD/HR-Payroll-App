/**
 * Puts an approved final pay on the draft pay run for the month of the last
 * day, as ordinary pay lines, and takes it off again. Loan choices need no
 * line: the loan's own line follows the choice (recurring-payroll-balances).
 */
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { statusBeforeApproval } from "@/src/modules/payroll/lib/gratuity-undo";
import { parseExtraLines } from "@/src/modules/payroll/lib/final-pay";

type Tx = Prisma.TransactionClient;

export const FINAL_PAY_LINE_NOTE = "Final pay";
const GRATUITY_CODES = ["GRATUITY", "GRATUITY_TAX"] as const;

export type PayLine = {
  lineType: "EARNING" | "DEDUCTION";
  code: "OTHER_EARNING" | "OTHER_DEDUCTION" | "GRATUITY" | "GRATUITY_TAX";
  label: string;
  amount: number;
  isTaxable: boolean;
  notes: string | null;
};

/** The lines a final pay adds: gratuity and its tax, then anything added by hand. */
export function finalPayLines(input: { gratuity: { gross: number; tax: number } | null; extraLines: unknown }): PayLine[] {
  const lines: PayLine[] = [];
  if (input.gratuity && input.gratuity.gross > 0) {
    lines.push({ lineType: "EARNING", code: "GRATUITY", label: "Contract gratuity", amount: input.gratuity.gross, isTaxable: false, notes: null });
    if (input.gratuity.tax > 0) {
      lines.push({ lineType: "DEDUCTION", code: "GRATUITY_TAX", label: "Gratuity tax withholding", amount: input.gratuity.tax, isTaxable: false, notes: null });
    }
  }
  for (const line of parseExtraLines(input.extraLines)) {
    lines.push({
      lineType: line.kind,
      code: line.kind === "EARNING" ? "OTHER_EARNING" : "OTHER_DEDUCTION",
      label: line.label,
      amount: line.amount,
      isTaxable: line.isTaxable,
      notes: FINAL_PAY_LINE_NOTE,
    });
  }
  return lines;
}

/** Off the run it was put on. Its gratuity goes back to approved, waiting for a run. */
export async function takeFinalPayOffRun(tx: Tx, finalPay: { id: string; employeeId: string; payRunId: string | null; placedLineIds: string[] }): Promise<void> {
  if (!finalPay.payRunId) return;
  const scheduled = await tx.employeeGratuitySettlement.findMany({
    where: { payRunId: finalPay.payRunId, employeeId: finalPay.employeeId, status: "SCHEDULED" },
    select: { id: true, payslipId: true },
  });
  if (scheduled.length > 0) {
    await tx.payrollLineItem.deleteMany({
      where: { payRunId: finalPay.payRunId, employeeId: finalPay.employeeId, code: { in: [...GRATUITY_CODES] } },
    });
    await tx.employeeGratuitySettlement.updateMany({
      where: { id: { in: scheduled.map((row) => row.id) } },
      data: { status: "APPROVED", scheduledAt: null, payRunId: null, payslipId: null },
    });
  }
  await tx.payrollLineItem.deleteMany({ where: { id: { in: finalPay.placedLineIds }, payRunId: finalPay.payRunId } });
  await tx.finalPay.update({ where: { id: finalPay.id }, data: { payRunId: null, payslipId: null, placedLineIds: [] } });
}

/**
 * Every approved final pay whose last day falls in this run's month and that
 * is not on it yet. Returns the people whose lines changed; the caller works
 * their payslips out again.
 */
export async function placeFinalPaysOnRun(run: {
  id: string;
  runKind?: string;
  payrollPeriod: { periodStart: Date; periodEnd: Date };
}): Promise<string[]> {
  if (run.runKind === "CORRECTION") return [];
  const day = (value: Date) => new Date(`${value.toISOString().slice(0, 10)}T00:00:00.000Z`);
  const waiting = await prisma.finalPay.findMany({
    where: {
      status: "APPROVED",
      OR: [{ payRunId: null }, { payRunId: { not: run.id } }],
      employee: { payslips: { some: { payRunId: run.id, status: "DRAFT", baseSalary: { gt: 0 } } } },
      offboardingCase: {
        status: { not: "CANCELLED" },
        lastWorkingDate: { gte: day(run.payrollPeriod.periodStart), lte: day(run.payrollPeriod.periodEnd) },
      },
    },
    select: { id: true },
  });
  const changed: string[] = [];
  for (const { id } of waiting) {
    const employeeId = await prisma.$transaction(async (tx) => {
      await lockAdvisoryXact(tx, "pay-run", run.id);
      const [finalPay, current, slip] = await Promise.all([
        tx.finalPay.findUnique({ where: { id }, include: { payRun: { select: { status: true } }, offboardingCase: { select: { lastWorkingDate: true } } } }),
        tx.payRun.findUnique({ where: { id: run.id }, select: { status: true } }),
        tx.payslip.findFirst({ where: { payRunId: run.id, status: "DRAFT", employee: { finalPays: { some: { id } } } }, select: { id: true } }),
      ]);
      if (!finalPay || finalPay.status !== "APPROVED" || finalPay.payRunId === run.id || !slip) return null;
      if (!current || !["DRAFT", "APPROVED"].includes(current.status)) return null;
      // On another run: moved only while that one is still open.
      if (finalPay.payRun && !["DRAFT", "APPROVED"].includes(finalPay.payRun.status)) return null;
      await takeFinalPayOffRun(tx, finalPay);

      const settlement = await tx.employeeGratuitySettlement.findFirst({
        where: { employeeId: finalPay.employeeId, status: "APPROVED", contract: contractOnLastDay(finalPay.offboardingCase.lastWorkingDate!) },
        select: { id: true, grossAmount: true, taxAmount: true, updatedAt: true },
      });
      if (settlement && Number(settlement.grossAmount) > 0) {
        // Taken first: if its approval is undone at the same moment, nothing goes on
        // the run, and the run is refused until the final pay is approved again.
        const claimed = await tx.employeeGratuitySettlement.updateMany({
          where: { id: settlement.id, status: "APPROVED", updatedAt: settlement.updatedAt },
          data: { status: "SCHEDULED", payRunId: run.id, payslipId: slip.id, scheduledAt: new Date() },
        });
        if (claimed.count === 0) return finalPay.employeeId;
      }
      const lines = finalPayLines({
        gratuity: settlement ? { gross: Number(settlement.grossAmount), tax: Number(settlement.taxAmount) } : null,
        extraLines: finalPay.extraLines,
      });
      const placed: string[] = [];
      for (const line of lines) {
        const created = await tx.payrollLineItem.create({
          data: {
            organizationId: finalPay.organizationId,
            payRunId: run.id,
            payslipId: slip.id,
            employeeId: finalPay.employeeId,
            ...line,
            amount: new Prisma.Decimal(line.amount.toFixed(2)),
            createdById: finalPay.approvedByUserId,
          },
          select: { id: true },
        });
        placed.push(created.id);
      }
      await tx.finalPay.update({ where: { id }, data: { payRunId: run.id, payslipId: slip.id, placedLineIds: placed } });
      return finalPay.employeeId;
    });
    if (employeeId) changed.push(employeeId);
  }
  return changed;
}

/** The contract somebody was on when they left. */
export function contractOnLastDay(lastDay: Date): Prisma.EmploymentContractWhereInput {
  return {
    startDate: { lte: lastDay },
    status: { in: ["ACTIVE", "TERMINATED", "EXPIRED"] },
    OR: [{ endDate: null }, { endDate: { gte: lastDay } }],
  };
}

/** The gratuity approved together with a final pay goes back to where it was before. */
export async function unapproveFinalPayGratuity(tx: Tx, finalPay: { employeeId: string; approvedByUserId: string | null; approvedAt: Date | null }): Promise<void> {
  if (!finalPay.approvedAt) return;
  const rows = await tx.employeeGratuitySettlement.findMany({
    where: { employeeId: finalPay.employeeId, status: "APPROVED", approvedByUserId: finalPay.approvedByUserId, approvedAt: finalPay.approvedAt },
    select: { id: true, calculationSnapshot: true, calculatedAt: true },
  });
  for (const row of rows) {
    await tx.employeeGratuitySettlement.updateMany({
      where: { id: row.id, status: "APPROVED" },
      data: { status: statusBeforeApproval({ snapshot: row.calculationSnapshot, calculatedAt: row.calculatedAt }), approvedAt: null, approvedByUserId: null },
    });
  }
}

/** An exit cancelled or deleted: its final pay stops counting and comes off any open run. */
export async function releaseFinalPay(tx: Tx, caseId: string): Promise<void> {
  const finalPay = await tx.finalPay?.findUnique({ where: { offboardingCaseId: caseId }, include: { payRun: { select: { status: true } } } });
  if (!finalPay || finalPay.status === "PAID") return;
  if (finalPay.payRun && ["DRAFT", "APPROVED"].includes(finalPay.payRun.status)) await takeFinalPayOffRun(tx, finalPay);
  if (finalPay.status === "APPROVED" && finalPay.approvedAt) {
    // The gratuity approved along with it, not one approved on the Gratuity page.
    await unapproveFinalPayGratuity(tx, finalPay);
  }
  await tx.finalPay.update({ where: { id: finalPay.id }, data: { status: "DRAFT", approvedAt: null, approvedByUserId: null, sentAt: null, sentByUserId: null } });
}
