import { prisma } from "@/lib/prisma";
import { serviceMonthsFor } from "@/src/modules/hr/lib/contract-leave-entitlement";
import { serviceDate, serviceStartOn } from "@/src/modules/hr/lib/leave-service";
import type { LeaveServiceFrom } from "@/src/modules/hr/lib/leave-year";
import { loadServiceFacts } from "@/src/modules/hr/services/leave-service";
import { loadOrganizationLeaveCounting } from "@/src/modules/hr/services/rolling-leave-cycles";
import { todayIsoDate } from "@/src/lib/today";

export type RecognisedServicePanelData = {
  hireDate: string | null;
  /** The day service counts from today, by every rule together. */
  countsFrom: string | null;
  months: number | null;
  rule: LeaveServiceFrom;
  rows: { id: string; serviceFrom: string; reason: string; authority: string; recordedBy: string | null; recordedAt: string; endedAt: string | null; /** In force and for this spell of employment. */ inForce: boolean }[];
};

const iso = (value: Date) => value.toISOString().slice(0, 10);

/** Leave balances → Service: where this person's service starts, and what HR recorded. */
export async function getRecognisedServicePanelData(employeeId: string): Promise<RecognisedServicePanelData | null> {
  const person = await prisma.employee.findUnique({ where: { id: employeeId }, select: { id: true, hireDate: true, organizationId: true } });
  if (!person) return null;
  const counting = await loadOrganizationLeaveCounting(prisma, person.organizationId);
  const today = todayIsoDate();
  const [facts, rows] = await Promise.all([
    loadServiceFacts(prisma, [person], counting),
    prisma.employeeRecognisedService.findMany({ where: { employeeId }, orderBy: { createdAt: "desc" } }),
  ]);
  const users = await prisma.user.findMany({ where: { id: { in: rows.flatMap((row) => row.recordedByUserId ?? []) } }, select: { id: true, firstName: true, lastName: true } });
  const countsFrom = serviceStartOn(facts.get(person.id)!, today);
  return {
    hireDate: person.hireDate ? iso(person.hireDate) : null,
    countsFrom,
    months: countsFrom ? serviceMonthsFor(serviceDate(countsFrom)!, serviceDate(today)!, counting.serviceMonths) : null,
    rule: counting.serviceFrom,
    rows: rows.map((row) => {
      const by = users.find((user) => user.id === row.recordedByUserId);
      return {
        id: row.id,
        serviceFrom: iso(row.serviceFrom),
        reason: row.reason,
        authority: row.authority,
        recordedBy: by ? `${by.firstName} ${by.lastName}` : null,
        recordedAt: row.createdAt.toISOString(),
        endedAt: row.endedAt?.toISOString() ?? null,
        inForce: !row.endedAt && person.hireDate != null && iso(row.hireDate) === iso(person.hireDate),
      };
    }),
  };
}
