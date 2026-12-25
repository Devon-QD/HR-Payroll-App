import { prisma } from "@/lib/prisma";
import {
  buildEmployeePayRunSnapshot,
  type PayRunEmployeeSnapshot,
} from "@/src/modules/payroll/lib/build-pay-run-snapshots";
import { buildPayslipSnapshot, extractPayslipSnapshotTotals, parsePayslipSnapshot } from "@/src/modules/payroll/lib/payslip-snapshot";
import {
  extraPayslip,
  isFullPayslip,
  oneOffLines,
  settledMonth,
  type PostedLine,
  type PostedSlip,
} from "@/src/modules/payroll/lib/posted-month";

type Period = { periodStart: Date; periodEnd: Date };
type LineInput = Omit<PostedLine, "amount" | "notes"> & { amount: { toString(): string } | number; notes?: string | null };

const toLine = (line: Omit<LineInput, "code"> & { code: string }): PostedLine => ({
  lineType: line.lineType,
  code: line.code,
  label: line.label,
  amount: Number(line.amount.toString()),
  isTaxable: line.isTaxable,
  notes: line.notes ?? null,
});

/** Every posted payslip a person has for the month, oldest first. */
export async function loadPostedMonth(input: Period & { employeeId: string; exceptPayRunId?: string | null }): Promise<PostedSlip[]> {
  const rows = await prisma.payslip.findMany({
    where: {
      employeeId: input.employeeId,
      status: "POSTED",
      payrollPeriod: { periodStart: input.periodStart, periodEnd: input.periodEnd },
      ...(input.exceptPayRunId ? { payRunId: { not: input.exceptPayRunId } } : {}),
    },
    orderBy: { createdAt: "asc" },
    select: {
      baseSalary: true,
      snapshot: true,
      payRun: { select: { id: true, runNumber: true, runKind: true } },
      lineItems: { select: { lineType: true, code: true, label: true, amount: true, isTaxable: true, notes: true } },
    },
  });
  return rows.map((row) => {
    const payslip = parsePayslipSnapshot(row.snapshot)?.payslip;
    // Unknown is never treated as nothing paid.
    if (!payslip) throw new Error(`The payslip on ${row.payRun.runNumber} could not be read, so this can't be worked out.`);
    return {
      runId: row.payRun.id,
      runNumber: row.payRun.runNumber,
      runKind: row.payRun.runKind,
      baseSalary: Number(row.baseSalary),
      payslip,
      lines: row.lineItems.map(toLine),
    };
  });
}

/** The month worked out again from today's pay details, with what was added to it when it was paid. */
export function buildPostedMonthAgain(input: Period & {
  employeeId: string;
  posted: readonly PostedSlip[];
  organizationName?: string | null;
  added?: readonly PostedLine[];
}): Promise<PayRunEmployeeSnapshot | null> {
  return buildEmployeePayRunSnapshot(input.employeeId, input.periodEnd, {
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    organizationName: input.organizationName,
    lineItems: [...oneOffLines(input.posted), ...(input.added ?? [])],
    settledMonth: input.posted.length > 0 ? settledMonth(input.posted) : undefined,
  });
}

/**
 * One person's payslip on an off-cycle run. Somebody never paid for the month
 * gets the whole month; anybody already paid gets only the added lines.
 */
export async function buildOffCycleSnapshot(input: Period & {
  employeeId: string;
  /** The off-cycle run itself, once it exists. */
  payRunId?: string | null;
  organizationName?: string | null;
  lineItems: readonly LineInput[];
}): Promise<PayRunEmployeeSnapshot | null> {
  const added = input.lineItems.map(toLine);
  const posted = await loadPostedMonth({ ...input, exceptPayRunId: input.payRunId });
  if (!posted.some(isFullPayslip) && !(await isGratuityAlone(input.payRunId, input.employeeId, added))) {
    return buildEmployeePayRunSnapshot(input.employeeId, input.periodEnd, {
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      organizationName: input.organizationName,
      lineItems: added,
    });
  }
  const month = { employeeId: input.employeeId, periodStart: input.periodStart, periodEnd: input.periodEnd, organizationName: input.organizationName, posted };
  const after = await buildPostedMonthAgain({ ...month, added });
  if (!after?.isReady) return after;
  const before = await buildPostedMonthAgain(month);
  if (!before) return null;
  const payslip = extraPayslip({ before: before.snapshot.payslip, after: after.snapshot.payslip, lines: added });
  return {
    ...after,
    ...extractPayslipSnapshotTotals(payslip, after.snapshot.meta),
    snapshot: buildPayslipSnapshot(payslip, after.snapshot.meta, "statutory" in after.snapshot ? after.snapshot.statutory : null),
  };
}

/** A payslip made only to pay a gratuity stays that way when it is worked out again. */
async function isGratuityAlone(payRunId: string | null | undefined, employeeId: string, lines: readonly PostedLine[]): Promise<boolean> {
  if (!payRunId || !lines.some((line) => line.code === "GRATUITY")) return false;
  const slip = await prisma.payslip.findFirst({ where: { payRunId, employeeId }, select: { baseSalary: true } });
  return slip != null && Number(slip.baseSalary) <= 0;
}
