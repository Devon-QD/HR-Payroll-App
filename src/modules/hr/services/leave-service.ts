import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { serviceDate, serviceStartOn, type ServiceFacts, type ServicePeriod } from "@/src/modules/hr/lib/leave-service";
import type { LeaveCounting } from "@/src/modules/hr/lib/leave-year";

type Db = Prisma.TransactionClient | typeof prisma;
type Person = { id: string; hireDate: Date | null };

const iso = (value: Date) => value.toISOString().slice(0, 10);
/** Not agreed yet, or never happened: no service. */
export const NOT_A_CONTRACT_YET = ["DRAFT", "PENDING_APPROVAL", "CANCELLED"] as const;

/** The last day a contract really ran. */
export const contractLastDay = (row: { endDate: Date | null; terminationDate: Date | null }): Date | null =>
  row.terminationDate && (!row.endDate || row.terminationDate < row.endDate) ? row.terminationDate : row.endDate;

/** What decides each person's service. One query after another: may run on an open transaction. */
export async function loadServiceFacts(
  db: Db,
  people: Person[],
  counting: Pick<LeaveCounting, "serviceFrom" | "serviceBreakDays">,
  options: { /** Counts although it is still a draft. */ includeContractId?: string | null; /** Being edited: its saved dates don't count. */ exceptContractId?: string | null } = {},
): Promise<Map<string, ServiceFacts>> {
  const ids = people.map((person) => person.id);
  const recognised = await db.employeeRecognisedService.findMany({ where: { employeeId: { in: ids }, endedAt: null }, select: { employeeId: true, serviceFrom: true, hireDate: true } });
  const periods = new Map<string, ServicePeriod[]>(ids.map((id) => [id, []]));
  if (counting.serviceFrom !== "HIRE_DATE") {
    const contracts = await db.employmentContract.findMany({
      where: {
        employeeId: { in: ids },
        OR: [{ status: { notIn: [...NOT_A_CONTRACT_YET] } }, ...(options.includeContractId ? [{ id: options.includeContractId }] : [])],
        ...(options.exceptContractId ? { NOT: { id: options.exceptContractId } } : {}),
      },
      select: { employeeId: true, startDate: true, endDate: true, terminationDate: true, changeType: true },
    });
    for (const row of contracts) {
      const end = contractLastDay(row);
      periods.get(row.employeeId)!.push({ start: iso(row.startDate), end: end ? iso(end) : null, changeType: row.changeType });
    }
    for (const row of await db.employeePreviousPeriod.findMany({ where: { employeeId: { in: ids } }, select: { employeeId: true, startDate: true, endDate: true } })) {
      periods.get(row.employeeId)!.push({ start: iso(row.startDate), end: iso(row.endDate), changeType: null });
    }
  }
  return new Map(
    people.map((person) => {
      const hireDate = person.hireDate ? iso(person.hireDate) : null;
      const row = recognised.find((entry) => entry.employeeId === person.id && iso(entry.hireDate) === hireDate);
      return [person.id, { serviceFrom: counting.serviceFrom, serviceBreakDays: counting.serviceBreakDays, hireDate, recognisedFrom: row ? iso(row.serviceFrom) : null, periods: periods.get(person.id)! }];
    }),
  );
}

/** One person's service start on a day. */
export async function loadServiceStart(
  db: Db,
  person: Person,
  counting: Pick<LeaveCounting, "serviceFrom" | "serviceBreakDays">,
  includeContractId?: string | null,
): Promise<(on: Date) => Date | null> {
  const facts = (await loadServiceFacts(db, [person], counting, { includeContractId })).get(person.id)!;
  return (on) => serviceDate(serviceStartOn(facts, iso(on)));
}
