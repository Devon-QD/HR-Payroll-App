/**
 * Pay engine: a month's hours from a spreadsheet. The file is checked person
 * by person against the same rules as the hours screen, then saved as each
 * person's hours (optionally sent for approval). Approved or waiting hours
 * are never changed by a file; a posted month is never changed.
 */
import { getPayRules } from "@/src/modules/payroll/data/get-pay-rules";
import { payRulesOn } from "@/src/modules/payroll/lib/pay-rules";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { getHoursMonth, loadSheetContracts, monthBounds } from "@/src/modules/payroll/data/get-time-sheets";
import { readHoursTable } from "@/src/modules/payroll/lib/hours-file";
import { checkSheetDays, monthDays } from "@/src/modules/payroll/lib/time-sheet-rules";
import { getOvertimeRules } from "@/src/modules/payroll/data/get-overtime-rules";
import { overtimeVersionOn } from "@/src/modules/payroll/lib/overtime-rules";
import { parseCsv } from "@/src/modules/registry/lib/import-register";

export type UploadRowStatus = "ready" | "unchanged" | "skipped" | "problem";

export type UploadRow = {
  line: number;
  number: string;
  employeeId: string | null;
  name: string | null;
  status: UploadRowStatus;
  /** Plain words: why it is skipped or wrong, or what saving does. */
  reason: string;
  totalHours: number;
  daysWorked: number;
  longDays: number;
};

export type UploadCheck = {
  monthName: string;
  layout: "grid" | "list";
  rows: UploadRow[];
  /** Problems with the file itself (headings, unreadable cells). */
  fileErrors: Array<{ line: number; message: string }>;
  /** Paid by the day or the hour this month, but not in the file. */
  notInFile: Array<{ employeeId: string; name: string; number: string }>;
  ready: number;
  longDays: number;
  /** A day over this many hours is a long day (Pay rules). */
  longDayHours: number;
};

type Planned = UploadRow & { days: Array<{ date: string; hours: number }> };

async function plan(organizationId: string, periodKey: string, csv: string): Promise<{ check: UploadCheck; planned: Planned[] } | { problem: string }> {
  const bounds = monthBounds(periodKey);
  if (!bounds) return { problem: "Pick a month." };
  const table = parseCsv(csv);
  if (table.length < 2) return { problem: "The file needs a heading row and at least one person." };
  const read = readHoursTable(table, periodKey);
  const unitsPerHour = overtimeVersionOn((await getOvertimeRules(organizationId)).versions, `${periodKey}-01`)?.unitsPerHour;
  const longDayHours = payRulesOn((await getPayRules(organizationId)).versions, `${periodKey}-01`).longDayHours;
  if (read.people.length === 0) return { problem: read.errors[0]?.message ?? "No hours were found in the file." };
  // A person with any unreadable line is reported, never half-saved.
  const errorFor = (number: string) => read.errors.find((error) => error.number?.toLowerCase() === number.toLowerCase());

  // board-allowed: hours are matched by employee number for anyone payroll pays.
  const employees = await prisma.employee.findMany({
    where: { organizationId, employeeNumber: { in: read.people.map((person) => person.number), mode: "insensitive" } },
    select: { id: true, employeeNumber: true, firstName: true, lastName: true, preferredName: true },
  });
  const byNumber = new Map(employees.map((employee) => [employee.employeeNumber.toLowerCase(), employee]));
  const ids = employees.map((employee) => employee.id);
  const [contracts, sheets, posted, month] = await Promise.all([
    loadSheetContracts(organizationId, ids, periodKey),
    prisma.timeSheet.findMany({
      where: { organizationId, periodKey, employeeId: { in: ids } },
      select: { employeeId: true, status: true, entries: { select: { date: true, hours: true } } },
    }),
    prisma.payslip.findMany({
      where: { organizationId, employeeId: { in: ids }, status: "POSTED", payrollPeriod: { periodKey }, payRun: { runKind: "REGULAR" } },
      select: { employeeId: true, payRun: { select: { runNumber: true } } },
    }),
    getHoursMonth(organizationId, periodKey),
  ]);
  const sheetBy = new Map(sheets.map((sheet) => [sheet.employeeId, sheet]));
  const postedBy = new Map(posted.map((slip) => [slip.employeeId, slip.payRun.runNumber]));
  const allDays = monthDays(periodKey);

  const planned: Planned[] = read.people.map((person) => {
    const employee = byNumber.get(person.number.toLowerCase()) ?? null;
    const days = allDays.map((date) => ({ date, hours: person.days.get(date) ?? 0 }));
    const worked = days.filter((day) => day.hours > 0);
    const base = {
      line: person.line,
      number: person.number,
      employeeId: employee?.id ?? null,
      name: employee ? `${employee.preferredName?.trim() || employee.firstName} ${employee.lastName}`.trim() : null,
      totalHours: worked.reduce((sum, day) => sum + day.hours, 0),
      daysWorked: worked.length,
      longDays: worked.filter((day) => day.hours > longDayHours).length,
      days,
    };
    const fail = (status: UploadRowStatus, reason: string): Planned => ({ ...base, status, reason });
    const fileError = errorFor(person.number);
    if (fileError) return fail("problem", `Line ${fileError.line}: ${fileError.message}`);
    if (!employee) return fail("problem", `No one has employee number ${person.number}.`);
    const own = contracts.get(employee.id) ?? [];
    if (!own.some((contract) => contract.payBasis !== "SALARIED")) return fail("problem", `Not paid by the day or the hour in ${bounds.name}.`);
    const postedRun = postedBy.get(employee.id);
    if (postedRun) return fail("skipped", `${bounds.name} was paid in ${postedRun}, which is posted.`);
    const problem = checkSheetDays({ periodKey, days, contracts: own, confirmLong: true, unitsPerHour });
    if (problem) return fail("problem", problem);
    const sheet = sheetBy.get(employee.id);
    const stored = new Map((sheet?.entries ?? []).map((entry) => [entry.date.toISOString().slice(0, 10), Number(entry.hours.toString())]));
    const same = days.every((day) => (stored.get(day.date) ?? 0) === day.hours);
    if (sheet?.status === "APPROVED") return fail(same ? "unchanged" : "skipped", same ? "Already approved with these hours." : "Already approved. Reopen them on the Hours screen to change them.");
    if (sheet?.status === "SUBMITTED") return fail(same ? "unchanged" : "skipped", same ? "Already waiting for approval with these hours." : "Waiting for approval. Send them back on the Hours screen to change them.");
    if (sheet && same) return fail("unchanged", "No change to the hours saved.");
    return { ...base, status: "ready", reason: sheet ? "Replaces the hours being entered." : "New hours for the month." };
  });

  const inFile = new Set(planned.map((row) => row.employeeId).filter(Boolean));
  const ready = planned.filter((row) => row.status === "ready");
  return {
    planned,
    check: {
      monthName: bounds.name,
      layout: read.layout,
      rows: planned.map(({ days: _days, ...row }) => {
        void _days;
        return row;
      }),
      // Problems no person owns: headings, or hours with no employee number.
      fileErrors: read.errors.filter((error) => !error.number).map(({ line, message }) => ({ line, message })),
      notInFile: month.filter((row) => !inFile.has(row.employeeId)).map((row) => ({ employeeId: row.employeeId, name: row.name, number: row.number })),
      ready: ready.length,
      longDays: ready.reduce((sum, row) => sum + row.longDays, 0),
      longDayHours,
    },
  };
}

export async function checkHoursUpload(organizationId: string, periodKey: string, csv: string) {
  const result = await plan(organizationId, periodKey, csv);
  return "problem" in result ? result : { check: result.check };
}

/** Saves every ready person's hours from the file; optionally sends them for approval. */
export async function saveHoursUpload(input: {
  organizationId: string;
  userId: string;
  periodKey: string;
  csv: string;
  fileName: string;
  confirmLong: boolean;
  submit: boolean;
  /** How many were ready when the person looked, so a changed picture is caught. */
  expected: number;
  audit: AuditRequestMetadata;
}): Promise<{ ok: boolean; message: string }> {
  const result = await plan(input.organizationId, input.periodKey, input.csv);
  if ("problem" in result) return { ok: false, message: result.problem };
  const ready = result.planned.filter((row) => row.status === "ready");
  if (ready.length === 0) return { ok: false, message: "Nobody in the file has hours to save." };
  if (ready.length !== input.expected) return { ok: false, message: "Hours changed since the file was checked. Check it again." };
  if (result.check.longDays > 0 && !input.confirmLong) return { ok: false, message: `Confirm the ${result.check.longDays} long days first.` };
  const bounds = monthBounds(input.periodKey)!;
  const now = new Date();
  await prisma.$transaction(
    async (tx) => {
      for (const row of ready) {
        const worked = row.days.filter((day) => day.hours > 0);
        // Only hours being entered are replaced: checked again inside the transaction.
        const before = await tx.timeSheet.findUnique({
          where: { employeeId_periodKey: { employeeId: row.employeeId!, periodKey: input.periodKey } },
          select: { id: true, status: true },
        });
        if (before && before.status !== "DRAFT") throw new Error("STALE");
        const sent = input.submit ? { status: "SUBMITTED" as const, submittedById: input.userId, submittedAt: now, returnNote: null } : {};
        const sheet = before
          ? await tx.timeSheet.update({ where: { id: before.id }, data: sent, select: { id: true } })
          : await tx.timeSheet.create({
              data: {
                organizationId: input.organizationId,
                employeeId: row.employeeId!,
                periodKey: input.periodKey,
                periodStart: bounds.periodStart,
                periodEnd: bounds.periodEnd,
                ...sent,
              },
              select: { id: true },
            });
        await tx.timeEntry.deleteMany({ where: { timeSheetId: sheet.id } });
        if (worked.length > 0) {
          await tx.timeEntry.createMany({
            data: worked.map((day) => ({ timeSheetId: sheet.id, date: new Date(`${day.date}T00:00:00.000Z`), hours: new Prisma.Decimal(day.hours) })),
          });
        }
        await recordAuditEvent(tx, {
          ...input.audit,
          userId: input.userId,
          organizationId: input.organizationId,
          moduleKey: "payroll",
          action: "UPDATE",
          entityType: "TimeSheet",
          entityId: sheet.id,
          description: `Hours for ${input.periodKey} from ${input.fileName}: ${row.totalHours} h on ${row.daysWorked} days${input.submit ? ", sent for approval" : ""}.`,
          newValues: { employeeId: row.employeeId, periodKey: input.periodKey, days: worked, fileName: input.fileName },
        });
      }
    },
    { timeout: 60_000 },
  ).catch((error: unknown) => {
    if (error instanceof Error && error.message === "STALE") throw new Error("Hours changed since the file was checked. Check it again.");
    throw error;
  });
  const people = `${ready.length} ${ready.length === 1 ? "person" : "people"}`;
  return {
    ok: true,
    message: input.submit ? `Hours saved for ${people} and sent for approval. Somebody else approves them.` : `Hours saved for ${people}. Send them for approval on the Hours screen.`,
  };
}
