import "server-only";

import { prisma } from "@/lib/prisma";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getGovernedRequest } from "@/src/modules/governance/data/my-tasks";
import { addDays, isoDay, undecidedStretches } from "@/src/modules/hr/lib/sick-decision-rules";
import { loadCaseDecisionContext, parseDecisionPeriods, SICK_DECISION } from "@/src/modules/hr/services/sick-decision-subject";
import { MEDICAL_PERMISSION } from "@/src/modules/hr/services/sick-decisions";
import { loadExtendedSickPay } from "@/src/modules/payroll/data/load-extended-sick-pay";
import { getPayRules } from "@/src/modules/payroll/data/get-pay-rules";
import { payRulesOn } from "@/src/modules/payroll/lib/pay-rules";
import { claimDeadline } from "@/src/modules/hr/lib/sick-nis-claim-rules";

/**
 * A sick leave case for the case page. Leave managers, and whoever must act
 * on a waiting decision, see dates, pay classes and decisions; only
 * leave.medical.view holders see documents and reasons, and only they propose.
 */
export async function getSickCase(viewer: UserCapabilities, organizationId: string, caseId: string) {
  const medical = viewer.can(MEDICAL_PERMISSION);
  const manages = viewer.can("leave.manage");
  const payroll = viewer.can("payroll.view");
  const context = await loadCaseDecisionContext(prisma, organizationId, caseId);
  if (!context) return null;
  const waiting = await prisma.sickCaseDecision.findFirst({ where: { caseId, status: "PENDING" }, select: { id: true } });
  const workflow = waiting ? await getGovernedRequest({ userId: viewer.userId, organizationId, permissions: viewer.permissions }, SICK_DECISION, waiting.id, manages) : null;
  if (!medical && !manages && !payroll && !workflow?.act) return null;
  const { sickCase, ranges, proposed, classes, decided } = context;
  const [details, decisions, documents, kinds, claims, payRules] = await Promise.all([
    prisma.sickCase.findUniqueOrThrow({
      where: { id: caseId },
      select: {
        firstDay: true,
        createdAt: true,
        closeReason: true,
        events: { orderBy: { createdAt: "desc" }, take: 50, select: { id: true, kind: true, note: true, createdAt: true, byUserId: true } },
        policyVersion: { select: { version: true, policy: { select: { name: true } } } },
        requests: {
          orderBy: { startDate: "asc" },
          select: { id: true, requestNumber: true, status: true, startDate: true, endDate: true, requestedQuantity: true, extendedQuantity: true, extendedFrom: true, leaveType: { select: { name: true } } },
        },
      },
    }),
    prisma.sickCaseDecision.findMany({
      where: { caseId },
      orderBy: { createdAt: "desc" },
      select: { id: true, kind: true, status: true, periods: true, reason: true, authorityName: true, authorityReference: true, authorityDecidedOn: true, createdAt: true, closedAt: true, requestedByUserId: true },
    }),
    medical
      ? prisma.sickCaseDocument.findMany({ where: { caseId }, orderBy: { createdAt: "desc" }, select: { id: true, fileName: true, mimeType: true, coversFrom: true, coversTo: true, createdAt: true, kind: { select: { name: true } } } })
      : Promise.resolve([]),
    medical ? prisma.leaveDocumentKind.findMany({ where: { organizationId, isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }) : Promise.resolve([]),
    prisma.sickNisClaim.findMany({
      where: { caseId },
      orderBy: { coversFrom: "asc" },
      select: { id: true, status: true, reference: true, coversFrom: true, coversTo: true, submittedOn: true, decidedOn: true, estimatedAmount: true, estimateBasis: true, confirmedAmount: true, note: true, leaveRequestId: true },
    }),
    getPayRules(organizationId),
  ]);
  const offsets = claims.some((c) => c.leaveRequestId)
    ? await prisma.nisBenefitOffset.findMany({ where: { leaveRequestId: { in: claims.map((c) => c.leaveRequestId).filter((id): id is string => Boolean(id)) } }, select: { leaveRequestId: true, amount: true, paidPayRunId: true } })
    : [];
  const offsetOf = new Map(offsets.map((o) => [o.leaveRequestId, o]));
  const claimRules = payRulesOn(payRules.versions, isoDay(details.firstDay));
  const userIds = [...new Set([...decisions.map((d) => d.requestedByUserId), ...details.events.map((e) => e.byUserId)].filter((id): id is string => Boolean(id)))];
  const users = userIds.length ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, firstName: true, lastName: true, email: true } }) : [];
  const userName = new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim() || u.email]));
  const className = new Map(classes.map((c) => [c.id, c]));
  const undecided = undecidedStretches(ranges, decided);

  // The form starts from what is still undecided, split where the policy proposed classes.
  const suggested = undecided.flatMap((stretch) => {
    const parts = proposed.filter((p) => p.from <= stretch.to && stretch.from <= p.to).sort((a, b) => a.from.localeCompare(b.from));
    const rows: { from: string; to: string; payClassId: string; stageNumber: number | null }[] = [];
    let cursor = stretch.from;
    for (const part of parts) {
      const from = part.from > cursor ? part.from : cursor;
      if (from > cursor) rows.push({ from: cursor, to: addDays(from, -1), payClassId: "", stageNumber: null });
      const to = part.to < stretch.to ? part.to : stretch.to;
      rows.push({ from, to, payClassId: part.payClassId, stageNumber: part.stageNumber });
      cursor = addDays(to, 1);
    }
    if (cursor <= stretch.to) rows.push({ from: cursor, to: stretch.to, payClassId: "", stageNumber: null });
    return rows;
  });

  // Finance view: what posted payslips held for these days, by month, against
  // what the decided periods say now. The next regular payslip settles the difference.
  const requestIds = new Set(details.requests.map((r) => r.id));
  const sickPay = (await loadExtendedSickPay({ employeeIds: [sickCase.employeeId], periodStart: new Date("9999-12-31T00:00:00.000Z"), periodEnd: new Date("9999-12-31T00:00:00.000Z") })).get(sickCase.employeeId);
  const months = new Map<string, { month: string; held: number; now: number }>();
  for (const row of sickPay?.held ?? []) {
    if (!requestIds.has(row.leaveRequestId)) continue;
    const month = row.date.slice(0, 7);
    const entry = months.get(month) ?? { month, held: 0, now: 0 };
    entry.held += row.share * row.dayValue;
    months.set(month, entry);
  }
  // "now" counts each day once, whatever number of settlements it had.
  const seenDays = new Set<string>();
  for (const row of sickPay?.held ?? []) {
    const key = `${row.leaveRequestId}|${row.date}`;
    if (!requestIds.has(row.leaveRequestId) || seenDays.has(key)) continue;
    seenDays.add(key);
    months.get(row.date.slice(0, 7))!.now += sickPay!.targetOf(row.leaveRequestId, row.date) * row.dayValue;
  }
  const round = (n: number) => Math.round(n * 100) / 100;
  const pay = [...months.values()].sort((a, b) => a.month.localeCompare(b.month)).map((m) => ({ month: m.month, held: round(m.held), shouldHold: round(m.now), difference: round(m.held - m.now) }));

  // Payslip previews for each month with extended days, for payroll.
  const payslipMonths = payroll
    ? [...new Set(ranges.flatMap((r) => { const out: string[] = []; for (let m = r.from.slice(0, 7); m <= r.to.slice(0, 7); m = addDays(`${m}-28`, 7).slice(0, 7)) out.push(m); return out; }))].sort()
    : [];

  return {
    pay,
    payslipLinks: payslipMonths.map((month) => ({ month, href: `/payroll/employees/${sickCase.employeeId}/payslip?period=${month}` })),
    id: sickCase.id,
    caseNumber: sickCase.caseNumber,
    status: sickCase.status,
    employeeId: sickCase.employeeId,
    employeeName: `${sickCase.employee.firstName} ${sickCase.employee.lastName}`,
    firstDay: isoDay(details.firstDay),
    policyName: details.policyVersion.policy.name,
    policyVersion: details.policyVersion.version,
    medical,
    workflow,
    closeReason: details.closeReason,
    history: details.events.map((e) => ({
      id: e.id,
      kind: e.kind,
      // Review notes may be medical: only medical holders read them.
      note: e.kind === "REVIEWED" && !medical ? null : e.note,
      at: e.createdAt.toISOString(),
      by: e.byUserId ? (userName.get(e.byUserId) ?? null) : null,
    })),
    nis: {
      deadline: claimDeadline(isoDay(details.firstDay), claimRules.nisSickClaimDays),
      claimDays: claimRules.nisSickClaimDays,
      waitingDays: claimRules.nisSickWaitingDays,
      benefitPercent: claimRules.nisSickBenefitPercent,
      canEdit: medical || viewer.can("payroll.manage"),
      canConfirm: viewer.can("payroll.manage"),
      claims: claims.map((c) => {
        const offset = c.leaveRequestId ? offsetOf.get(c.leaveRequestId) : undefined;
        return {
          id: c.id,
          status: c.status,
          reference: c.reference,
          coversFrom: isoDay(c.coversFrom),
          coversTo: isoDay(c.coversTo),
          submittedOn: c.submittedOn ? isoDay(c.submittedOn) : null,
          decidedOn: c.decidedOn ? isoDay(c.decidedOn) : null,
          estimatedAmount: c.estimatedAmount == null ? null : Number(c.estimatedAmount),
          estimateBasis: c.estimateBasis,
          confirmedAmount: c.confirmedAmount == null ? null : Number(c.confirmedAmount),
          note: c.note,
          /** NONE: nothing comes off; WAITING: comes off the next regular payslip; TAKEN: taken off a posted payslip. */
          pay: c.confirmedAmount == null ? ("NONE" as const) : !offset ? ("NONE" as const) : offset.paidPayRunId ? ("TAKEN" as const) : ("WAITING" as const),
        };
      }),
    },
    requests: details.requests.map((r) => ({
      id: r.id,
      requestNumber: r.requestNumber,
      status: r.status,
      leaveTypeName: r.leaveType.name,
      from: isoDay(r.startDate),
      to: isoDay(r.endDate),
      days: Number(r.requestedQuantity),
      extendedDays: Number(r.extendedQuantity ?? 0),
      extendedFrom: r.extendedFrom ? isoDay(r.extendedFrom) : null,
    })),
    ranges,
    decided: decided.map((p) => ({ ...p, payClassName: className.get(p.payClassId)?.name ?? "Pay class", payPercent: Number(className.get(p.payClassId)?.payPercent ?? 0), colour: className.get(p.payClassId)?.colour ?? null })),
    undecided,
    suggested,
    classes: classes.filter((c) => c.isActive).map((c) => ({ id: c.id, name: c.name, payPercent: Number(c.payPercent) })),
    pending: decisions.find((d) => d.status === "PENDING")?.id ?? null,
    decisions: decisions.map((d) => ({
      id: d.id,
      kind: d.kind,
      status: d.status,
      periods: parseDecisionPeriods(d.periods).map((p) => ({ ...p, payClassName: className.get(p.payClassId)?.name ?? "Pay class" })),
      reason: medical ? d.reason : null,
      authorityName: d.authorityName,
      authorityReference: d.authorityReference,
      authorityDecidedOn: d.authorityDecidedOn ? isoDay(d.authorityDecidedOn) : null,
      createdAt: d.createdAt.toISOString(),
      closedAt: d.closedAt?.toISOString() ?? null,
      requestedBy: d.requestedByUserId ? (userName.get(d.requestedByUserId) ?? null) : null,
    })),
    documents: documents.map((doc) => ({
      id: doc.id,
      fileName: doc.fileName,
      kindName: doc.kind?.name ?? null,
      coversFrom: doc.coversFrom ? isoDay(doc.coversFrom) : null,
      coversTo: doc.coversTo ? isoDay(doc.coversTo) : null,
      createdAt: doc.createdAt.toISOString(),
      canInline: doc.mimeType === "application/pdf" || (doc.mimeType ?? "").startsWith("image/"),
    })),
    kinds,
  };
}

export type SickCaseView = NonNullable<Awaited<ReturnType<typeof getSickCase>>>;
