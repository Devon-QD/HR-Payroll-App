import "server-only";

import { prisma } from "@/lib/prisma";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSickCaseAlertSettings, SICK_CASE_FACTS_SELECT, sickCaseDisplayName, sickCaseFactsOf } from "@/src/modules/hr/data/get-sick-case-alerts";
import { leaveCountsForPay } from "@/src/modules/hr/lib/leave-counts-for-pay";
import { isoDay } from "@/src/modules/hr/lib/sick-decision-rules";
import { sickLeavePayRow, sickRegisterRow, type SickRegisterCase } from "@/src/modules/hr/lib/sick-register";
import { MEDICAL_PERMISSION } from "@/src/modules/hr/services/sick-decisions";
import { nisClaimPay } from "@/src/modules/hr/lib/sick-nis-claim-rules";
import { getPayRules } from "@/src/modules/payroll/data/get-pay-rules";
import { loadExtendedSickPay, sickPayByMonth } from "@/src/modules/payroll/data/load-extended-sick-pay";

/**
 * Who may see the register: the same people who may open a case without a
 * workflow task (medical, leave managers and payroll). It shows no medical detail.
 */
export function canSeeSickRegister(viewer: Pick<UserCapabilities, "can">): boolean {
  return viewer.can(MEDICAL_PERMISSION) || viewer.can("leave.manage") || viewer.can("payroll.view");
}

/** Every sick leave case in the organisation, newest first, with what the register and reports need. */
export async function loadSickRegisterCases(organizationId: string): Promise<SickRegisterCase[]> {
  const [cases, payRules] = await Promise.all([
    prisma.sickCase.findMany({
      where: { organizationId },
      orderBy: { firstDay: "desc" },
      take: 2000,
      select: {
        ...SICK_CASE_FACTS_SELECT,
        status: true,
        employee: { select: { firstName: true, lastName: true, preferredName: true, employeeNumber: true, department: { select: { id: true, name: true } } } },
        policyVersion: {
          select: {
            stages: { orderBy: { sortOrder: "asc" }, select: { reviewEveryDays: true } },
            policy: { select: { id: true, name: true } },
          },
        },
        requests: {
          select: {
            id: true,
            status: true,
            startDate: true,
            endDate: true,
            extendedFrom: true,
            extendedQuantity: true,
            days: { select: { leaveDate: true, quantity: true, portion: true } },
          },
        },
        periods: {
          where: { status: "DECIDED" },
          orderBy: { startDate: "asc" },
          select: { startDate: true, endDate: true, stageNumber: true, payClass: { select: { name: true, colour: true } } },
        },
      },
    }),
    getPayRules(organizationId),
  ]);
  return cases.map((c) => ({
    id: c.id,
    caseNumber: c.caseNumber,
    status: c.status,
    employeeId: c.employeeId,
    employeeName: sickCaseDisplayName(c.employee),
    employeeNumber: c.employee.employeeNumber,
    departmentId: c.employee.department?.id ?? null,
    departmentName: c.employee.department?.name ?? null,
    policyId: c.policyVersion.policy.id,
    policyName: c.policyVersion.policy.name,
    firstDay: isoDay(c.firstDay),
    requestIds: c.requests.map((r) => r.id),
    days: c.requests
      .filter((r) => leaveCountsForPay(r.status))
      .flatMap((r) => r.days.map((d) => ({ date: isoDay(d.leaveDate), quantity: Number(d.quantity), extended: d.portion === "EXTENDED" })))
      .filter((d) => d.quantity > 0)
      .sort((a, b) => a.date.localeCompare(b.date)),
    periods: c.periods.map((p) => ({ from: isoDay(p.startDate), to: isoDay(p.endDate), payClassName: p.payClass.name, colour: p.payClass.colour })),
    facts: sickCaseFactsOf(c, payRules.versions),
  }));
}

export async function getSickRegisterOptions(organizationId: string) {
  const [departments, policies] = await Promise.all([
    prisma.department.findMany({ where: { organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.sickPolicy.findMany({ where: { organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return { departments, policies };
}

export { getSickCaseAlertSettings };

/** Finance's list: each case with pay held, pay to settle on the next payslip, or NIS still to confirm or take off. */
export async function getSickLeavePay(organizationId: string, today: string) {
  const [cases, settings] = await Promise.all([loadSickRegisterCases(organizationId), getSickCaseAlertSettings(organizationId)]);
  if (cases.length === 0) return [];
  const caseIds = cases.map((c) => c.id);
  const [sickPay, claims] = await Promise.all([
    // A far-future period: no days "in" it, every posted held day "before" it.
    loadExtendedSickPay({ employeeIds: [...new Set(cases.map((c) => c.employeeId))], periodStart: new Date("9999-12-31T00:00:00.000Z"), periodEnd: new Date("9999-12-31T00:00:00.000Z") }),
    prisma.sickNisClaim.findMany({ where: { caseId: { in: caseIds } }, select: { caseId: true, status: true, leaveRequestId: true, estimatedAmount: true, confirmedAmount: true } }),
  ]);
  const requestIds = claims.map((c) => c.leaveRequestId).filter((id): id is string => Boolean(id));
  const offsets = requestIds.length ? await prisma.nisBenefitOffset.findMany({ where: { leaveRequestId: { in: requestIds } }, select: { leaveRequestId: true, paidPayRunId: true } }) : [];
  const offsetFor = new Map(offsets.map((o) => [o.leaveRequestId, o]));
  return cases.flatMap((c) => {
    const row = sickRegisterRow(c, today, settings);
    const months = sickPayByMonth(sickPay.get(c.employeeId), new Set(c.requestIds));
    const own = claims
      .filter((claim) => claim.caseId === c.id)
      .map((claim) => ({
        status: claim.status,
        estimatedAmount: claim.estimatedAmount == null ? null : Number(claim.estimatedAmount),
        confirmedAmount: claim.confirmedAmount == null ? null : Number(claim.confirmedAmount),
        pay: nisClaimPay(claim.confirmedAmount != null, claim.leaveRequestId ? offsetFor.get(claim.leaveRequestId) : undefined),
      }));
    const pay = sickLeavePayRow(row, months, own);
    return pay ? [pay] : [];
  });
}
