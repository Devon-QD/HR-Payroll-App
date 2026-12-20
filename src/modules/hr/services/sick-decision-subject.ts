/**
 * Extended sick leave, step 4: a decision's effect, and decisions as a
 * workflow subject. Kept apart from the engine so the engine can load it.
 */
import { prisma } from "@/lib/prisma";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { formatDisplayDate } from "@/src/lib/format";
import type { EmployeeMessage, Tx, WorkflowSubject } from "@/src/modules/governance/services/subjects";
import { parseLeaveEvaluation } from "@/src/modules/hr/lib/leave-document-rules";
import { isLeaveOverlapBlockingStatus } from "@/src/modules/hr/lib/leave-category-pipeline-runtime";
import {
  checkDecisionPeriods,
  decisionFacts,
  isoDay,
  replacePeriods,
  type DecisionPeriod,
  type ExtendedRange,
  type ProposedPart,
} from "@/src/modules/hr/lib/sick-decision-rules";

export const SICK_DECISION = "SickCaseDecision";

/** A decision that can no longer be applied as asked; shown to the person. */
export class SickDecisionRefusal extends Error {}

type Db = Tx | typeof prisma;

/** The case's extended days, what the policy proposed for them, and the pay classes. */
export async function loadCaseDecisionContext(db: Db, organizationId: string, caseId: string) {
  const sickCase = await db.sickCase.findFirst({
    where: { id: caseId, organizationId },
    select: {
      id: true,
      caseNumber: true,
      status: true,
      employeeId: true,
      policyVersionId: true,
      employee: { select: { firstName: true, lastName: true, departmentId: true, user: { select: { id: true } } } },
      requests: { select: { id: true, status: true, endDate: true, extendedFrom: true, extendedQuantity: true, evaluation: true, requestNumber: true } },
    },
  });
  if (!sickCase) return null;
  const live = sickCase.requests.filter((r) => isLeaveOverlapBlockingStatus(r.status) && r.extendedFrom && Number(r.extendedQuantity ?? 0) > 0);
  const ranges: ExtendedRange[] = live.map((r) => ({ requestId: r.id, from: isoDay(r.extendedFrom!), to: isoDay(r.endDate) }));
  const evaluations = live.map((r) => parseLeaveEvaluation(r.evaluation)?.sick).filter((s): s is NonNullable<typeof s> => Boolean(s));
  const versionIds = [...new Set([sickCase.policyVersionId, ...evaluations.map((s) => s.policyVersionId)])];
  const [versions, classes, decided] = await Promise.all([
    db.sickPolicyVersion.findMany({ where: { id: { in: versionIds } }, select: { id: true, stages: { orderBy: { sortOrder: "asc" }, select: { payClassId: true } } } }),
    db.sickPayClass.findMany({ where: { organizationId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, payPercent: true, isActive: true, colour: true } }),
    db.sickCasePeriod.findMany({ where: { caseId, status: "DECIDED" }, orderBy: { startDate: "asc" }, select: { id: true, startDate: true, endDate: true, payClassId: true, stageNumber: true } }),
  ]);
  const stagesOf = new Map(versions.map((v) => [v.id, v.stages]));
  const proposed: ProposedPart[] = evaluations.flatMap((s) =>
    s.parts.flatMap((part) => {
      const stage = stagesOf.get(s.policyVersionId)?.[part.stage - 1];
      return stage ? [{ from: part.from.slice(0, 10), to: part.to.slice(0, 10), payClassId: stage.payClassId, stageNumber: part.stage }] : [];
    }),
  );
  return {
    sickCase,
    ranges,
    proposed,
    classes,
    decided: decided.map((p) => ({ id: p.id, from: isoDay(p.startDate), to: isoDay(p.endDate), payClassId: p.payClassId, stageNumber: p.stageNumber })),
  };
}

type Context = NonNullable<Awaited<ReturnType<typeof loadCaseDecisionContext>>>;

export function describePeriods(periods: readonly DecisionPeriod[], classes: Context["classes"]): string {
  const name = new Map(classes.map((c) => [c.id, c.name]));
  return [...periods]
    .sort((a, b) => a.from.localeCompare(b.from))
    .map((p) => `${p.from === p.to ? formatDisplayDate(new Date(`${p.from}T00:00:00.000Z`)) : `${formatDisplayDate(new Date(`${p.from}T00:00:00.000Z`))} to ${formatDisplayDate(new Date(`${p.to}T00:00:00.000Z`))}`}: ${name.get(p.payClassId) ?? "pay class"}`)
    .join("; ");
}

export function parseDecisionPeriods(value: unknown): DecisionPeriod[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const r = row as Record<string, unknown>;
    if (typeof r.from !== "string" || typeof r.to !== "string" || typeof r.payClassId !== "string") return [];
    return [{ from: r.from, to: r.to, payClassId: r.payClassId, stageNumber: typeof r.stageNumber === "number" ? r.stageNumber : null }];
  });
}

/** Write the decided periods of an approved or recorded decision. Throws SickDecisionRefusal when they no longer fit. */
export async function applyDecision(tx: Tx, decisionId: string, actorUserId: string | null, now: Date) {
  const decision = await tx.sickCaseDecision.findUniqueOrThrow({ where: { id: decisionId }, select: { id: true, organizationId: true, caseId: true, status: true, periods: true, kind: true, requestedByUserId: true } });
  await lockAdvisoryXact(tx, "sick-case", decision.caseId);
  const context = await loadCaseDecisionContext(tx, decision.organizationId, decision.caseId);
  if (!context) throw new SickDecisionRefusal("This sick leave case no longer exists.");
  const periods = parseDecisionPeriods(decision.periods);
  const problem = checkDecisionPeriods(periods, context.ranges, new Set(context.classes.map((c) => c.id)));
  if (problem) throw new SickDecisionRefusal(`The case changed since this decision was asked for. ${problem}`);
  const { replaceIds, remainders } = replacePeriods(context.decided, periods);
  if (replaceIds.length > 0) {
    await tx.sickCasePeriod.updateMany({ where: { id: { in: replaceIds }, status: "DECIDED" }, data: { status: "REPLACED", replacedById: decision.id } });
  }
  const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
  await tx.sickCasePeriod.createMany({
    data: [...periods, ...remainders].map((p) => ({ caseId: decision.caseId, startDate: day(p.from), endDate: day(p.to), payClassId: p.payClassId, stageNumber: p.stageNumber, decisionId: decision.id, createdAt: now })),
  });
  const closed = await tx.sickCaseDecision.updateMany({ where: { id: decision.id, status: "PENDING" }, data: { status: "APPLIED", closedAt: now } });
  if (closed.count !== 1) throw new SickDecisionRefusal("This decision is no longer waiting.");
  await tx.auditEvent.create({
    data: {
      userId: actorUserId ?? decision.requestedByUserId,
      organizationId: decision.organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: SICK_DECISION,
      entityId: decision.id,
      description: `Sick leave decision applied on case ${context.sickCase.caseNumber}.`,
      newValues: { kind: decision.kind, periods: periods as never, replaced: replaceIds, kept: remainders as never },
    },
  });
  return context;
}

const findDecision = (tx: Tx, id: string) =>
  tx.sickCaseDecision.findUnique({ where: { id }, select: { id: true, organizationId: true, caseId: true, employeeId: true, kind: true, status: true, periods: true, requestType: true, sickCase: { select: { caseNumber: true } } } });

/** Decisions on the workflow engine. Approvers see dates and pay classes, never medical detail. */
export const sickDecisionSubject: WorkflowSubject = {
  subjectType: SICK_DECISION,
  manageCapability: "leave.manage",

  async load(tx, id) {
    const d = await findDecision(tx, id);
    if (!d) return null;
    const context = await loadCaseDecisionContext(tx, d.organizationId, d.caseId);
    if (!context) return null;
    const periods = parseDecisionPeriods(d.periods);
    const pct = new Map(context.classes.map((c) => [c.id, Number(c.payPercent)]));
    const facts = decisionFacts(periods, (cid) => pct.get(cid) ?? 0, { exception: d.kind === "EXCEPTION" });
    const employee = context.sickCase.employee;
    return {
      organizationId: d.organizationId,
      requestType: d.requestType,
      subjectEmployeeId: d.employeeId,
      positionId: null,
      days: facts.days,
      amount: null,
      facts,
      label: `${d.kind === "EXCEPTION" ? "Sick leave exception" : "Sick leave decision"} ${d.sickCase.caseNumber}`,
      detail: describePeriods(periods, context.classes),
      employeeName: `${employee.firstName} ${employee.lastName}`,
      employeeUserId: employee.user?.id ?? null,
      actionUrl: `/people/leave/sick-cases/${d.caseId}`,
      moduleKey: "hr",
      open: d.status === "PENDING",
    };
  },

  async beforeFinal(tx, id) {
    const d = await findDecision(tx, id);
    if (!d) return "This decision no longer exists.";
    const context = await loadCaseDecisionContext(tx, d.organizationId, d.caseId);
    if (!context) return "This sick leave case no longer exists.";
    const problem = checkDecisionPeriods(parseDecisionPeriods(d.periods), context.ranges, new Set(context.classes.map((c) => c.id)));
    return problem ? `The case changed since this decision was asked for. ${problem}` : null;
  },

  async apply(tx, id, { outcome, actorUserId, comment, now }): Promise<EmployeeMessage> {
    const d = await findDecision(tx, id);
    if (!d) throw new Error("This sick leave decision no longer exists.");
    if (outcome === "APPROVED" || outcome === "ACKNOWLEDGED" || outcome === "NOTIFIED") {
      const context = await applyDecision(tx, id, actorUserId, now);
      return {
        title: "Sick leave decided",
        message: `The pay for your extended sick leave (case ${d.sickCase.caseNumber}) has been decided: ${describePeriods(parseDecisionPeriods(d.periods), context.classes)}. Your next payslip uses it, and pays back anything held for days already paid.`,
        severity: "INFORMATION",
      };
    }
    const status = outcome === "REJECTED" ? "REJECTED" : outcome === "RETURNED" ? "RETURNED" : "CANCELLED";
    const closed = await tx.sickCaseDecision.updateMany({ where: { id, status: "PENDING" }, data: { status, closedAt: now } });
    if (closed.count !== 1) throw new Error("This sick leave decision is no longer open.");
    await tx.auditEvent.create({ data: { userId: actorUserId, organizationId: d.organizationId, moduleKey: "hr", action: "UPDATE", entityType: SICK_DECISION, entityId: id, description: `Sick leave decision ${status.toLowerCase()}.`, newValues: { status, comment } } });
    return {
      title: "Sick leave not decided yet",
      message: `A proposed decision on the pay for your extended sick leave (case ${d.sickCase.caseNumber}) was ${outcome === "REJECTED" ? "not approved" : outcome === "RETURNED" ? "sent back to HR" : "withdrawn"}. Your pay for those days stays held until it is decided.`,
      severity: "INFORMATION",
    };
  },
};
