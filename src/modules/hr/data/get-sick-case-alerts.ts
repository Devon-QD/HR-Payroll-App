import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { isLeaveOverlapBlockingStatus } from "@/src/modules/hr/lib/leave-category-pipeline-runtime";
import { leaveCountsForPay } from "@/src/modules/hr/lib/leave-counts-for-pay";
import {
  nextReviewDay,
  parseSickCaseAlerts,
  SICK_CASE_ALERT_SETTING_CODE,
  sickCaseAlerts,
  type SickCaseAlert,
  type SickCaseAlertSettings,
  type SickCaseFacts,
} from "@/src/modules/hr/lib/sick-case-alerts";
import { daysBetween, isoDay, undecidedStretches } from "@/src/modules/hr/lib/sick-decision-rules";
import { claimDeadline } from "@/src/modules/hr/lib/sick-nis-claim-rules";
import { getPayRules } from "@/src/modules/payroll/data/get-pay-rules";
import { payRulesOn, type PayRulesVersion } from "@/src/modules/payroll/lib/pay-rules";

export async function getSickCaseAlertSettings(organizationId: string): Promise<SickCaseAlertSettings> {
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: SICK_CASE_ALERT_SETTING_CODE } },
    select: { value: true, status: true },
  });
  return parseSickCaseAlerts(row?.status === "ACTIVE" ? row.value : null);
}

/** What a case's alerts are worked out from; the register adds its own fields to it. */
export const SICK_CASE_FACTS_SELECT = {
  id: true,
  caseNumber: true,
  employeeId: true,
  firstDay: true,
  employee: { select: { firstName: true, lastName: true, preferredName: true } },
  policyVersion: { select: { stages: { orderBy: { sortOrder: "asc" }, select: { reviewEveryDays: true } } } },
  requests: { select: { id: true, status: true, startDate: true, endDate: true, extendedFrom: true, extendedQuantity: true } },
  periods: { where: { status: "DECIDED" }, orderBy: { startDate: "asc" }, select: { startDate: true, endDate: true, stageNumber: true } },
  decisions: { where: { status: "PENDING" }, select: { id: true }, take: 1 },
  documents: { where: { coversTo: { not: null } }, orderBy: { coversTo: "desc" }, take: 1, select: { coversTo: true } },
  nisClaims: { select: { status: true } },
  events: { where: { kind: "REVIEWED" }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
} satisfies Prisma.SickCaseSelect;

type FactsRow = Prisma.SickCaseGetPayload<{ select: typeof SICK_CASE_FACTS_SELECT }>;

export function sickCaseDisplayName(employee: { firstName: string; lastName: string; preferredName: string | null }): string {
  return `${employee.preferredName?.trim() || employee.firstName} ${employee.lastName}`.trim();
}

/** One case's facts, or null when none of its leave counts (all withdrawn or refused). */
export function sickCaseFactsOf(c: FactsRow, payRuleVersions: readonly PayRulesVersion[]): SickCaseFacts | null {
  const counted = c.requests.filter((r) => leaveCountsForPay(r.status));
  if (counted.length === 0) return null;
  const lastDay = counted.reduce((last, r) => (isoDay(r.endDate) > last ? isoDay(r.endDate) : last), isoDay(counted[0]!.endDate));
  const ranges = c.requests
    .filter((r) => isLeaveOverlapBlockingStatus(r.status) && r.extendedFrom && Number(r.extendedQuantity ?? 0) > 0)
    .map((r) => ({ requestId: r.id, from: isoDay(r.extendedFrom!), to: isoDay(r.endDate) }));
  const decided = c.periods.map((p) => ({ from: isoDay(p.startDate), to: isoDay(p.endDate) }));
  const undecided = undecidedStretches(ranges, decided);
  const staged = [...c.periods].reverse().find((p) => p.stageNumber != null);
  const every = staged ? (c.policyVersion.stages[staged.stageNumber! - 1]?.reviewEveryDays ?? null) : null;
  const firstDay = isoDay(c.firstDay);
  return {
    caseId: c.id,
    caseNumber: c.caseNumber,
    employeeId: c.employeeId,
    employeeName: sickCaseDisplayName(c.employee),
    lastDay,
    firstUndecided: undecided[0]?.from ?? null,
    undecidedDays: undecided.reduce((sum, s) => sum + daysBetween(s.from, s.to), 0),
    decisionWaiting: c.decisions.length > 0,
    reviewDue: nextReviewDay({ stageStart: staged ? isoDay(staged.startDate) : null, every, lastReview: c.events[0] ? isoDay(c.events[0].createdAt) : null, lastDay }),
    certificateEnds: c.documents[0]?.coversTo ? isoDay(c.documents[0].coversTo) : null,
    nisDeadline: claimDeadline(firstDay, payRulesOn(payRuleVersions, firstDay).nisSickClaimDays),
    nisClaimSent: c.nisClaims.some((claim) => claim.status !== "NOT_STARTED"),
  };
}

/**
 * What open sick leave cases need now, for people who may decide them
 * (leave.medical.view). No medical detail: names, dates and case numbers only.
 */
export async function getSickCaseAlerts(organizationId: string, today: string): Promise<SickCaseAlert[]> {
  const cases = await prisma.sickCase.findMany({
    where: { organizationId, status: { not: "CLOSED" } },
    orderBy: { firstDay: "asc" },
    take: 200,
    select: SICK_CASE_FACTS_SELECT,
  });
  if (cases.length === 0) return [];
  const [settings, payRules] = await Promise.all([getSickCaseAlertSettings(organizationId), getPayRules(organizationId)]);
  return cases.flatMap((c) => {
    const facts = sickCaseFactsOf(c, payRules.versions);
    return facts ? sickCaseAlerts(facts, today, settings) : [];
  });
}
