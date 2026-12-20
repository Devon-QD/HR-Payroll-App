import "server-only";

import { prisma } from "@/lib/prisma";
import type { UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getGovernedRequest } from "@/src/modules/governance/data/my-tasks";
import { addDays, isoDay, undecidedStretches } from "@/src/modules/hr/lib/sick-decision-rules";
import { loadCaseDecisionContext, parseDecisionPeriods, SICK_DECISION } from "@/src/modules/hr/services/sick-decision-subject";
import { MEDICAL_PERMISSION } from "@/src/modules/hr/services/sick-decisions";

/**
 * A sick leave case for the case page. Leave managers, and whoever must act
 * on a waiting decision, see dates, pay classes and decisions; only
 * leave.medical.view holders see documents and reasons, and only they propose.
 */
export async function getSickCase(viewer: UserCapabilities, organizationId: string, caseId: string) {
  const medical = viewer.can(MEDICAL_PERMISSION);
  const manages = viewer.can("leave.manage");
  const context = await loadCaseDecisionContext(prisma, organizationId, caseId);
  if (!context) return null;
  const waiting = await prisma.sickCaseDecision.findFirst({ where: { caseId, status: "PENDING" }, select: { id: true } });
  const workflow = waiting ? await getGovernedRequest({ userId: viewer.userId, organizationId, permissions: viewer.permissions }, SICK_DECISION, waiting.id, manages) : null;
  if (!medical && !manages && !workflow?.act) return null;
  const { sickCase, ranges, proposed, classes, decided } = context;
  const [details, decisions, documents, kinds] = await Promise.all([
    prisma.sickCase.findUniqueOrThrow({
      where: { id: caseId },
      select: {
        firstDay: true,
        createdAt: true,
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
  ]);
  const userIds = [...new Set(decisions.map((d) => d.requestedByUserId).filter((id): id is string => Boolean(id)))];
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

  return {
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
