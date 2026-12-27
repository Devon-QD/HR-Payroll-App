"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor, type UserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  APPRAISAL_HR_PERMISSION,
  loadAppraisalAccess,
  personName,
  supervisorCandidates,
} from "@/src/modules/appraisals/data/get-appraisals";
import {
  checkQueryAnswer,
  checkQueryReason,
  mayAct,
  nextStage,
  TEXT_MAX,
  type AppraisalAction,
  type AppraisalStageValue,
  type FlowEvent,
  type FlowFacts,
} from "@/src/modules/appraisals/lib/appraisal-flow";
import {
  isFinalRating,
  isWholeRating,
  overallScore,
  parseRatingLabels,
  suggestedFinalRating,
  validateFinalRatings,
  validateRatings,
} from "@/src/modules/appraisals/lib/appraisal-scoring";
import { parseTemplateInput, validateTemplate } from "@/src/modules/appraisals/lib/appraisal-template";
import { APPRAISAL_RELATED_TYPE, notifyAppraisal, type AppraisalAudience } from "@/src/modules/appraisals/services/appraisal-notifications";
import {
  parseApprovalRoute,
  resolveApprovalRoute,
  resolveAppraisalSupervisor,
  type ApprovalRoute,
} from "@/src/modules/appraisals/services/appraisal-routing";
import { parseKind } from "@/src/modules/appraisals/lib/appraisal-governed";
import { appraisalsAreGoverned, cancelGoverned, changeSupervisor, planStarts, removeAppraisalWorkflows, startAppraisal } from "@/src/modules/appraisals/services/governed-appraisals";
import { WorkflowRefusal } from "@/src/modules/governance/services/engine";
import { deliverSoon } from "@/src/modules/governance/services/outbox";
import { validateSignature } from "@/src/modules/signoff/lib/sign-off";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { isRecordDeletionAllowed } from "@/src/modules/admin/data/record-deletion";
import { RECORD_DELETION_OFF_MESSAGE } from "@/src/modules/admin/lib/record-deletion";

export type AppraisalFormState = {
  status: "idle" | "error" | "success";
  message: string;
  fieldErrors?: Record<string, string>;
  id?: string;
  /** After a draft save: the new version, for the next save from the same page. */
  updatedAt?: string;
};

const fail = (message: string, fieldErrors?: Record<string, string>): AppraisalFormState => ({ status: "error", message, fieldErrors });
const ok = (message: string, id?: string): AppraisalFormState => ({ status: "success", message, id });
const CONFLICT = "Someone else changed this appraisal a moment ago. Reload the page and try again.";

function text(formData: FormData, key: string, max = TEXT_MAX): string {
  const v = formData.get(key);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function dateField(formData: FormData, key: string): Date | null {
  const v = text(formData, key, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function jsonField<T>(formData: FormData, key: string): T | null {
  const raw = formData.get(key);
  if (typeof raw !== "string" || !raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : Number.NaN;
}

function refresh(appraisalId?: string, roundId?: string | null) {
  revalidatePath("/appraisals");
  revalidatePath("/me/appraisals");
  if (appraisalId) revalidatePath(`/appraisals/${appraisalId}`);
  if (roundId) revalidatePath(`/appraisals/rounds/${roundId}`);
}

async function audit(
  actor: UserCapabilities,
  organizationId: string,
  entity: { type: string; id: string },
  action: string,
  description: string,
  values?: { oldValues?: Prisma.InputJsonValue; newValues?: Prisma.InputJsonValue },
) {
  const meta = await getAuditRequestMetadata();
  await recordAuditEvent(prisma, {
    userId: actor.userId,
    organizationId,
    moduleKey: "hr",
    action,
    entityType: entity.type,
    entityId: entity.id,
    description,
    ...values,
    ...meta,
  });
}

async function hrActor() {
  const result = await requireActor(APPRAISAL_HR_PERMISSION);
  if (!result.ok) return { ok: false as const, message: result.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { ok: false as const, message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  return { ok: true as const, actor: result.actor, organizationId };
}

// ---------------------------------------------------------------------------
// Templates (HR)
// ---------------------------------------------------------------------------

export async function saveAppraisalTemplate(_previous: AppraisalFormState, formData: FormData): Promise<AppraisalFormState> {
  const session = await hrActor();
  if (!session.ok) return fail(session.message);
  const { actor, organizationId } = session;
  const templateId = text(formData, "templateId", 40) || null;
  const statusValue = text(formData, "status", 20);
  const status = statusValue === "ACTIVE" || statusValue === "ARCHIVED" ? statusValue : "DRAFT";
  const input = parseTemplateInput(formData.get("template"));
  if (!input) return fail("The template could not be read. Reload the page and try again.");
  const checked = validateTemplate(input);
  if (checked.errors.length || Object.keys(checked.fieldErrors).length) {
    return fail(checked.errors[0] ?? Object.values(checked.fieldErrors)[0] ?? "Check the template.", checked.fieldErrors);
  }
  const clash = await prisma.appraisalTemplate.findFirst({
    where: { organizationId, name: input.name, ...(templateId ? { id: { not: templateId } } : {}) },
    select: { id: true },
  });
  if (clash) return fail("Another template already has this name.", { name: "Another template already has this name." });
  if (templateId) {
    const existing = await prisma.appraisalTemplate.findFirst({ where: { id: templateId, organizationId }, select: { id: true } });
    if (!existing) return fail("This template no longer exists.");
  }

  const sectionsData = input.sections.map((s, i) => ({
    title: s.title,
    description: s.description || null,
    weight: new Prisma.Decimal(s.weight),
    sortOrder: i,
    questions: {
      create: s.questions.map((q, j) => ({
        prompt: q.prompt,
        guidance: q.guidance || null,
        weight: new Prisma.Decimal(q.weight),
        allowComment: q.allowComment,
        sortOrder: j,
      })),
    },
  }));
  const common = {
    name: input.name,
    description: input.description || null,
    status,
    requireCommentAtExtremes: input.requireCommentAtExtremes,
    appealDays: input.appealDays,
    ratingLabels: input.ratingLabels as unknown as Prisma.InputJsonValue,
  } as const;

  // Rounds copy the questions onto each appraisal, so editing a template
  // never changes appraisals already sent.
  const saved = await prisma.$transaction(async (tx) => {
    if (templateId) {
      await tx.appraisalTemplateSection.deleteMany({ where: { templateId } });
      return tx.appraisalTemplate.update({ where: { id: templateId }, data: { ...common, sections: { create: sectionsData } }, select: { id: true } });
    }
    return tx.appraisalTemplate.create({ data: { ...common, organizationId, createdByUserId: actor.userId, sections: { create: sectionsData } }, select: { id: true } });
  });
  await audit(actor, organizationId, { type: "AppraisalTemplate", id: saved.id }, templateId ? "appraisal.template.update" : "appraisal.template.create", `Appraisal template "${input.name}" saved (${status.toLowerCase()}).`, {
    newValues: { name: input.name, status, sections: input.sections.length },
  });
  revalidatePath("/appraisals");
  revalidatePath(`/appraisals/templates/${saved.id}`);
  return ok(templateId ? "Template saved." : "Template created.", saved.id);
}

// ---------------------------------------------------------------------------
// Rounds (HR)
// ---------------------------------------------------------------------------

export async function createAppraisalRound(_previous: AppraisalFormState, formData: FormData): Promise<AppraisalFormState> {
  const session = await hrActor();
  if (!session.ok) return fail(session.message);
  const { actor, organizationId } = session;

  const title = text(formData, "title", 160);
  const templateId = text(formData, "templateId", 40);
  const periodStart = dateField(formData, "periodStart");
  const periodEnd = dateField(formData, "periodEnd");
  const selfDueDate = dateField(formData, "selfDueDate");
  const supervisorDueDate = dateField(formData, "supervisorDueDate");
  const completeByRaw = text(formData, "completeByDate", 10);
  const completeByDate = completeByRaw ? dateField(formData, "completeByDate") : null;
  const kind = parseKind(text(formData, "kind", 20));
  const audienceKind = text(formData, "audience", 20);
  const departmentId = text(formData, "departmentId", 40);
  const selectedIds = formData.getAll("employeeIds").filter((v): v is string => typeof v === "string" && v.length > 0);

  const errors: Record<string, string> = {};
  if (title.length < 3) errors.title = "Give the round a title.";
  if (!templateId) errors.templateId = "Choose a template.";
  if (!periodStart) errors.periodStart = "Enter the start of the period.";
  if (!periodEnd) errors.periodEnd = "Enter the end of the period.";
  if (periodStart && periodEnd && periodEnd < periodStart) errors.periodEnd = "The period ends before it starts.";
  if (!selfDueDate) errors.selfDueDate = "Enter when self-ratings are due.";
  if (!supervisorDueDate) errors.supervisorDueDate = "Enter when supervisor ratings are due.";
  if (selfDueDate && supervisorDueDate && supervisorDueDate < selfDueDate) errors.supervisorDueDate = "Supervisor ratings can't be due before self-ratings.";
  if (completeByRaw && !completeByDate) errors.completeByDate = "Enter a valid date.";
  if (completeByDate && supervisorDueDate && completeByDate < supervisorDueDate) errors.completeByDate = "Sign-off can't be due before the supervisor ratings.";
  if (!["ALL", "DEPARTMENT", "SELECTED"].includes(audienceKind)) errors.audience = "Choose who the round is for.";
  if (audienceKind === "DEPARTMENT" && !departmentId) errors.departmentId = "Choose the department.";
  if (audienceKind === "SELECTED" && selectedIds.length === 0) errors.employeeIds = "Choose at least one person.";
  if (Object.keys(errors).length) return fail("Check the highlighted fields.", errors);

  const template = await prisma.appraisalTemplate.findFirst({
    where: { id: templateId, organizationId, status: "ACTIVE" },
    select: {
      id: true,
      name: true,
      ratingLabels: true,
      sections: {
        orderBy: { sortOrder: "asc" },
        select: { title: true, weight: true, sortOrder: true, questions: { orderBy: { sortOrder: "asc" }, select: { id: true, prompt: true, guidance: true, weight: true, allowComment: true, sortOrder: true } } },
      },
    },
  });
  if (!template) return fail("Choose an active template.", { templateId: "Choose an active template." });
  if (!template.sections.some((s) => s.questions.length > 0)) return fail("The template has no questions.", { templateId: "The template has no questions." });

  // Board members are never appraised (staff only); leavers neither.
  const where: Prisma.EmployeeWhereInput = {
    organizationId,
    isArchived: false,
    employmentStatus: { in: ["ACTIVE", "ON_LEAVE"] },
    ...staffOnlyEmployeeWhere(),
    ...(audienceKind === "DEPARTMENT" ? { departmentId } : {}),
    ...(audienceKind === "SELECTED" ? { id: { in: selectedIds } } : {}),
  };
  const [employees, department] = await Promise.all([
    prisma.employee.findMany({ where, select: { id: true, firstName: true, lastName: true, preferredName: true, user: { select: { id: true } } } }),
    audienceKind === "DEPARTMENT" ? prisma.department.findFirst({ where: { id: departmentId, organizationId }, select: { name: true } }) : null,
  ]);
  if (employees.length === 0) return fail("Nobody to appraise: no current staff match.", { audience: "No current staff match." });

  const existing = await prisma.performanceAppraisal.findMany({
    where: { employeeId: { in: employees.map((e) => e.id) }, periodStart: periodStart!, periodEnd: periodEnd! },
    select: { employeeId: true },
  });
  const skip = new Set(existing.map((e) => e.employeeId));
  const toCreate = employees.filter((e) => !skip.has(e.id));
  if (toCreate.length === 0) return fail("Everyone chosen already has an appraisal for this period.");

  const audience =
    audienceKind === "ALL" ? "All staff" : audienceKind === "DEPARTMENT" ? `${department?.name ?? "Department"}` : `${toCreate.length} ${toCreate.length === 1 ? "person" : "people"}`;

  const planned: { employee: (typeof toCreate)[number]; supervisor: Awaited<ReturnType<typeof resolveAppraisalSupervisor>>; route: ApprovalRoute | null }[] = [];
  // On Workflow Studio routes the workflow finds everyone, the supervisor too.
  const start = (await appraisalsAreGoverned(organizationId)) ? await planStarts(organizationId, toCreate.map((e) => ({ id: e.id, name: personName(e) })), kind) : null;
  if (start && !start.ok) return fail(start.message);
  for (const employee of toCreate) {
    if (start) { planned.push({ employee, supervisor: null, route: null }); continue; }
    const [supervisor, route] = await Promise.all([resolveAppraisalSupervisor(organizationId, employee.id), resolveApprovalRoute(organizationId, employee.id)]);
    planned.push({ employee, supervisor: supervisor && supervisor.userId !== employee.user?.id ? supervisor : null, route });
  }

  const criteria = template.sections.flatMap((s) =>
    s.questions.map((q) => ({
      criterionType: "PERFORMANCE_OBJECTIVE" as const,
      templateQuestionId: q.id,
      title: q.prompt,
      description: q.guidance,
      weight: q.weight,
      sortOrder: q.sortOrder,
      sectionTitle: s.title,
      sectionWeight: s.weight,
      sectionSortOrder: s.sortOrder,
      allowComment: q.allowComment,
    })),
  );

  const make = () => prisma.$transaction(
    async (tx) => {
      const created = await tx.appraisalRound.create({
        data: {
          organizationId,
          title,
          templateId: template.id,
          periodStart: periodStart!,
          periodEnd: periodEnd!,
          selfDueDate: selfDueDate!,
          supervisorDueDate: supervisorDueDate!,
          completeByDate,
          audience,
          kind,
          createdByUserId: actor.userId,
        },
        select: { id: true },
      });
      const ids: string[] = [];
      for (const p of planned) {
        const a = await tx.performanceAppraisal.create({
          data: {
            employeeId: p.employee.id,
            roundId: created.id,
            templateId: template.id,
            title,
            periodStart: periodStart!,
            periodEnd: periodEnd!,
            reviewDueDate: completeByDate ?? supervisorDueDate!,
            selfDueDate: selfDueDate!,
            supervisorDueDate: supervisorDueDate!,
            status: "IN_PROGRESS",
            stage: "RATING",
            ratingScale: "ONE_TO_FIVE",
            maximumScore: 5,
            ratingLabels: parseRatingLabels(template.ratingLabels) as unknown as Prisma.InputJsonValue,
            supervisorUserId: p.supervisor?.userId ?? null,
            supervisorSource: p.supervisor ? "REPORTING_LINE" : null,
            ...(p.route ? { approvalRoute: p.route as unknown as Prisma.InputJsonValue } : {}),
            kind,
            governed: start != null,
            criteria: { create: criteria },
          },
          select: { id: true },
        });
        ids.push(a.id);
        if (start) await startAppraisal(tx, { appraisalId: a.id, definitionId: start.definitions.get(p.employee.id)!, org: start.org, startedByUserId: actor.userId });
      }
      return { id: created.id, appraisalIds: ids };
    },
    { timeout: start ? 180_000 : 60_000 },
  );
  let round: Awaited<ReturnType<typeof make>>;
  try {
    round = await make();
  } catch (error) {
    if (error instanceof WorkflowRefusal) return fail(error.message);
    throw error;
  }

  const noSupervisor = start ? await prisma.performanceAppraisal.count({ where: { roundId: round.id, supervisorUserId: null } }) : planned.filter((p) => !p.supervisor).length;
  await audit(actor, organizationId, { type: "AppraisalRound", id: round.id }, "appraisal.round.create", `Appraisal round "${title}" sent to ${planned.length} (${audience}).`, {
    newValues: { title, template: template.name, appraisals: planned.length, skippedExisting: skip.size, withoutSupervisor: noSupervisor },
  });

  // The engine tells everyone who has a stage.
  if (start) await deliverSoon(organizationId);
  for (const [index, p] of start ? [] : planned.entries()) {
    const appraisalId = round.appraisalIds[index]!;
    const due = selfDueDate!.toISOString().slice(0, 10);
    await notifyAppraisal({
      organizationId,
      appraisalId,
      to: [{ userId: p.employee.user?.id ?? null }],
      title: `Appraisal: rate yourself by ${due}`,
      message: `${title}. Rate yourself on each question. Your supervisor rates you separately; neither of you sees the other's ratings until both have submitted.`,
      actorUserId: actor.userId,
    });
    if (p.supervisor) {
      await notifyAppraisal({
        organizationId,
        appraisalId,
        to: [{ userId: p.supervisor.userId }],
        title: `Appraisal to rate: ${personName(p.employee)}`,
        message: `${title}. Rate ${personName(p.employee)} by ${supervisorDueDate!.toISOString().slice(0, 10)}. Their self-rating stays hidden until you have both submitted.`,
        actorUserId: actor.userId,
      });
    }
  }
  refresh(undefined, round.id);
  redirect(`/appraisals/rounds/${round.id}`);
}

/**
 * HR edits a round's title and due dates. Appraisals in the round that are
 * still under way take the new title and dates; approved or cancelled ones
 * keep theirs. The period and template cannot change (ratings depend on them).
 */
export async function updateAppraisalRound(_previous: AppraisalFormState, formData: FormData): Promise<AppraisalFormState> {
  const session = await hrActor();
  if (!session.ok) return fail(session.message);
  const roundId = text(formData, "roundId", 40);
  const round = await prisma.appraisalRound.findFirst({
    where: { id: roundId, organizationId: session.organizationId },
    select: { id: true, title: true, selfDueDate: true, supervisorDueDate: true, completeByDate: true },
  });
  if (!round) return fail("This round no longer exists.");
  const title = text(formData, "title", 160);
  const selfDueDate = dateField(formData, "selfDueDate");
  const supervisorDueDate = dateField(formData, "supervisorDueDate");
  const completeByRaw = text(formData, "completeByDate", 10);
  const completeByDate = completeByRaw ? dateField(formData, "completeByDate") : null;
  const errors: Record<string, string> = {};
  if (title.length < 3) errors.title = "Give the round a title.";
  if (!selfDueDate) errors.selfDueDate = "Enter when self-ratings are due.";
  if (!supervisorDueDate) errors.supervisorDueDate = "Enter when supervisor ratings are due.";
  if (selfDueDate && supervisorDueDate && supervisorDueDate < selfDueDate) errors.supervisorDueDate = "Supervisor ratings can't be due before self-ratings.";
  if (completeByRaw && !completeByDate) errors.completeByDate = "Enter a valid date.";
  if (completeByDate && supervisorDueDate && completeByDate < supervisorDueDate) errors.completeByDate = "Sign-off can't be due before the supervisor ratings.";
  if (Object.keys(errors).length) return fail("Check the highlighted fields.", errors);
  const updated = await prisma.$transaction(async (tx) => {
    await tx.appraisalRound.update({ where: { id: round.id }, data: { title, selfDueDate: selfDueDate!, supervisorDueDate: supervisorDueDate!, completeByDate } });
    const moved = await tx.performanceAppraisal.updateMany({
      where: { roundId: round.id, stage: { notIn: ["APPROVED", "CANCELLED"] } },
      data: { title, selfDueDate: selfDueDate!, supervisorDueDate: supervisorDueDate!, reviewDueDate: completeByDate ?? supervisorDueDate! },
    });
    return moved.count;
  });
  await audit(session.actor, session.organizationId, { type: "AppraisalRound", id: round.id }, "appraisal.round.update", `Appraisal round "${title}" edited.`, {
    oldValues: { title: round.title, selfDueDate: round.selfDueDate.toISOString().slice(0, 10), supervisorDueDate: round.supervisorDueDate.toISOString().slice(0, 10), completeByDate: round.completeByDate?.toISOString().slice(0, 10) ?? null },
    newValues: { title, selfDueDate: selfDueDate!.toISOString().slice(0, 10), supervisorDueDate: supervisorDueDate!.toISOString().slice(0, 10), completeByDate: completeByDate?.toISOString().slice(0, 10) ?? null, appraisalsUpdated: updated },
  });
  refresh(undefined, round.id);
  return ok(`Round saved${updated ? `; ${updated} appraisal${updated === 1 ? "" : "s"} updated` : ""}.`);
}

export async function closeAppraisalRound(_previous: AppraisalFormState, formData: FormData): Promise<AppraisalFormState> {
  const session = await hrActor();
  if (!session.ok) return fail(session.message);
  const roundId = text(formData, "roundId", 40);
  const round = await prisma.appraisalRound.findFirst({ where: { id: roundId, organizationId: session.organizationId }, select: { id: true, title: true, status: true } });
  if (!round) return fail("This round no longer exists.");
  if (round.status !== "OPEN") return fail("This round is already closed.");
  await prisma.appraisalRound.update({ where: { id: round.id }, data: { status: "CLOSED" } });
  await audit(session.actor, session.organizationId, { type: "AppraisalRound", id: round.id }, "appraisal.round.close", `Appraisal round "${round.title}" closed.`);
  refresh(undefined, round.id);
  return ok("Round closed. Appraisals in it carry on to the end.");
}

// ---------------------------------------------------------------------------
// The flow
// ---------------------------------------------------------------------------

type Step = {
  actor: UserCapabilities;
  organizationId: string;
  appraisalId: string;
  governed: boolean;
  facts: FlowFacts;
  updatedAt: Date;
  roundId: string | null;
  route: ApprovalRoute | null;
  employeeUserId: string | null;
  employeeName: string;
  title: string;
};

/** Load the appraisal, check the actor may take `action` now. */
async function beginStep(formData: FormData, action: AppraisalAction): Promise<{ ok: true; step: Step } | { ok: false; state: AppraisalFormState }> {
  const result = await requireActor();
  if (!result.ok) return { ok: false, state: fail(result.message) };
  const appraisalId = text(formData, "appraisalId", 40);
  const access = await loadAppraisalAccess(appraisalId, result.actor);
  if (!access) return { ok: false, state: fail("This appraisal is not available to you.") };
  // On a Workflow Studio route only HR's tools come through here. Stages go to workOnAppraisal.
  if (access.row.governed && action !== "CHANGE_SUPERVISOR" && action !== "CANCEL" && action !== "DELETE") return { ok: false, state: fail("That step is not yours to take now. Reload the page to see where it is.") };
  if (!mayAct(access.roles, access.facts, action)) return { ok: false, state: fail("That step is not yours to take now. Reload the page to see where it is.") };
  const expected = text(formData, "updatedAt", 40);
  if (expected && expected !== access.row.updatedAt.toISOString()) return { ok: false, state: fail(CONFLICT) };
  const info = await prisma.performanceAppraisal.findUnique({
    where: { id: appraisalId },
    select: { title: true, employee: { select: { firstName: true, lastName: true, preferredName: true, user: { select: { id: true } } } } },
  });
  return {
    ok: true,
    step: {
      actor: result.actor,
      organizationId: access.organizationId,
      appraisalId,
      governed: access.row.governed,
      facts: access.facts,
      updatedAt: access.row.updatedAt,
      roundId: access.row.roundId,
      route: parseApprovalRoute(access.row.approvalRoute),
      employeeUserId: info?.employee.user?.id ?? null,
      employeeName: personName(info?.employee),
      title: info?.title ?? "Appraisal",
    },
  };
}

/**
 * Move to the next stage only if nobody else moved it first (same stage and
 * updatedAt as loaded). Returns false on a clash.
 */
async function commitStage(
  tx: Prisma.TransactionClient,
  step: Step,
  stage: AppraisalStageValue,
  data: Prisma.PerformanceAppraisalUncheckedUpdateManyInput,
): Promise<boolean> {
  const status = stage === "APPROVED" ? "COMPLETED" : stage === "CANCELLED" ? "CANCELLED" : "IN_PROGRESS";
  const result = await tx.performanceAppraisal.updateMany({
    where: { id: step.appraisalId, stage: step.facts.stage, updatedAt: step.updatedAt },
    data: { ...data, stage, status },
  });
  return result.count === 1;
}

class Conflict extends Error {}

async function runStep(step: Step, event: FlowEvent, work: (tx: Prisma.TransactionClient, stage: AppraisalStageValue) => Promise<Prisma.PerformanceAppraisalUncheckedUpdateManyInput>) {
  const transition = nextStage(step.facts, event);
  if (!transition.ok) return { ok: false as const, message: transition.message };
  try {
    await prisma.$transaction(async (tx) => {
      const data = await work(tx, transition.stage);
      if (!(await commitStage(tx, step, transition.stage, data))) throw new Conflict();
    });
  } catch (error) {
    if (error instanceof Conflict) return { ok: false as const, message: CONFLICT };
    throw error;
  }
  return { ok: true as const, stage: transition.stage };
}

type RatingsPayload = Record<string, { rating?: unknown; comment?: unknown }>;

async function loadCriteria(appraisalId: string) {
  return prisma.performanceAppraisalCriterion.findMany({
    where: { appraisalId },
    orderBy: [{ sectionSortOrder: "asc" }, { sortOrder: "asc" }],
    select: { id: true, weight: true, sectionTitle: true, sectionWeight: true, allowComment: true, employeeRating: true, supervisorRating: true, finalRating: true },
  });
}

const routeAudience = (s: ApprovalRoute["hr"] | undefined): AppraisalAudience[] => (s ? [{ userId: s.userId, capabilityCode: s.capabilityCode }] : [{ userId: null, capabilityCode: APPRAISAL_HR_PERMISSION }]);

/** Save or submit one side's ratings (employee: SELF_RATE; supervisor: SUPERVISOR_RATE). */
export async function saveAppraisalRatings(_previous: AppraisalFormState, formData: FormData): Promise<AppraisalFormState> {
  const side = text(formData, "side", 20) === "supervisor" ? "supervisor" : "employee";
  const begun = await beginStep(formData, side === "employee" ? "SELF_RATE" : "SUPERVISOR_RATE");
  if (!begun.ok) return begun.state;
  const step = begun.step;
  const submit = text(formData, "intent", 10) === "submit";
  const payload = jsonField<RatingsPayload>(formData, "ratings") ?? {};
  const criteria = await loadCriteria(step.appraisalId);
  const template = await prisma.performanceAppraisal.findUnique({ where: { id: step.appraisalId }, select: { template: { select: { requireCommentAtExtremes: true } } } });

  const entries = criteria.map((c) => {
    const p = payload[c.id] ?? {};
    const rating = numberOrNull(p.rating);
    const comment = typeof p.comment === "string" ? p.comment.trim().slice(0, TEXT_MAX) : "";
    return { questionId: c.id, rating, comment: comment || null, allowComment: c.allowComment };
  });
  const badDraft = entries.find((e) => e.rating != null && !isWholeRating(e.rating));
  if (badDraft) return fail("Ratings are whole numbers from 1 to 5.", { [badDraft.questionId]: "Ratings are whole numbers from 1 to 5." });
  if (submit) {
    const errors = validateRatings(entries, { requireCommentAtExtremes: template?.template?.requireCommentAtExtremes ?? true });
    if (Object.keys(errors).length) return fail(`Answer every question before you submit (${Object.keys(errors).length} to fix).`, errors);
  }

  const ratingCol = side === "employee" ? "employeeRating" : "supervisorRating";
  const commentCol = side === "employee" ? "employeeComments" : "supervisorComments";
  const writeRatings = async (tx: Prisma.TransactionClient) => {
    for (const e of entries) {
      await tx.performanceAppraisalCriterion.update({
        where: { id: e.questionId },
        data: { [ratingCol]: e.rating == null ? null : new Prisma.Decimal(e.rating), [commentCol]: e.comment },
      });
    }
  };

  if (!submit) {
    const savedAt = new Date();
    try {
      await prisma.$transaction(async (tx) => {
        await writeRatings(tx);
        // Touch the row so a stale tab is told someone saved since.
        const touched = await tx.performanceAppraisal.updateMany({ where: { id: step.appraisalId, stage: "RATING", updatedAt: step.updatedAt }, data: { updatedAt: savedAt } });
        if (touched.count !== 1) throw new Conflict();
      });
    } catch (error) {
      if (error instanceof Conflict) return fail(CONFLICT);
      throw error;
    }
    refresh(step.appraisalId);
    return { ...ok("Draft saved. Nobody else can see it until you submit."), updatedAt: savedAt.toISOString() };
  }

  const result = await runStep(step, { type: side === "employee" ? "EMPLOYEE_SUBMITTED" : "SUPERVISOR_SUBMITTED" }, async (tx, stage) => {
    await writeRatings(tx);
    const now = new Date();
    if (stage === "FINALISING") {
      // Both have rated: pre-fill each final as 70% supervisor + 30% employee.
      const fresh = await tx.performanceAppraisalCriterion.findMany({ where: { appraisalId: step.appraisalId }, select: { id: true, employeeRating: true, supervisorRating: true } });
      for (const c of fresh) {
        if (c.employeeRating == null || c.supervisorRating == null) continue;
        const suggested = suggestedFinalRating(Number(c.supervisorRating), Number(c.employeeRating));
        await tx.performanceAppraisalCriterion.update({
          where: { id: c.id },
          data: { suggestedRating: new Prisma.Decimal(suggested), finalRating: new Prisma.Decimal(suggested) },
        });
      }
    }
    return side === "employee" ? { employeeSubmittedAt: now } : { supervisorSubmittedAt: now, supervisorReviewedAt: now };
  });
  if (!result.ok) return fail(result.message);

  await audit(step.actor, step.organizationId, { type: "PerformanceAppraisal", id: step.appraisalId }, `appraisal.${side}_rated`, `${side === "employee" ? "Self-rating" : "Supervisor rating"} submitted for ${step.employeeName}.`);
  if (result.stage === "FINALISING") {
    const supervisorId = step.facts.supervisorUserId;
    await notifyAppraisal({
      organizationId: step.organizationId,
      appraisalId: step.appraisalId,
      to: [{ userId: supervisorId }],
      title: `Appraisal ready to finalise: ${step.employeeName}`,
      message: "Both ratings are in. Compare them side by side, talk through any gaps of 2 or more, and set the final ratings.",
      actorUserId: step.actor.userId,
    });
    await notifyAppraisal({
      organizationId: step.organizationId,
      appraisalId: step.appraisalId,
      to: [{ userId: step.employeeUserId }],
      title: "Both ratings are in for your appraisal",
      message: "You can now see your supervisor's ratings. Your supervisor will set the final ratings and discuss them with you.",
      actorUserId: step.actor.userId,
    });
  }
  refresh(step.appraisalId, step.roundId);
  return ok(result.stage === "FINALISING" ? "Submitted. Both ratings are in, so they can now be compared." : "Submitted. The other ratings stay hidden until they are in too.");
}

type FinalsPayload = Record<string, unknown>;

function parseFinals(formData: FormData, criteria: { id: string }[]) {
  const payload = jsonField<FinalsPayload>(formData, "finals") ?? {};
  return criteria.map((c) => ({ questionId: c.id, rating: numberOrNull(payload[c.id]) }));
}

function scoreWith(criteria: Awaited<ReturnType<typeof loadCriteria>>, finals: { questionId: string; rating: number | null }[]) {
  const byId = new Map(finals.map((f) => [f.questionId, f.rating]));
  return overallScore(
    criteria.map((c) => ({
      id: c.id,
      section: c.sectionTitle ?? "",
      sectionWeight: Number(c.sectionWeight ?? 1),
      weight: Number(c.weight),
      finalRating: byId.get(c.id) ?? null,
    })),
  );
}

/** The supervisor saves (draft) or submits the final ratings. */
export async function finaliseAppraisal(_previous: AppraisalFormState, formData: FormData): Promise<AppraisalFormState> {
  const begun = await beginStep(formData, "FINALISE");
  if (!begun.ok) return begun.state;
  const step = begun.step;
  const submit = text(formData, "intent", 10) === "submit";
  const criteria = await loadCriteria(step.appraisalId);
  const finals = parseFinals(formData, criteria);
  const bad = finals.find((f) => f.rating != null && !isFinalRating(f.rating));
  if (bad) return fail("Final ratings are from 1.0 to 5.0, one decimal.", { [bad.questionId]: "From 1.0 to 5.0, one decimal." });
  const texts = {
    supervisorComments: text(formData, "supervisorComments") || null,
    developmentPlan: text(formData, "developmentPlan") || null,
    nextPeriodGoals: text(formData, "nextPeriodGoals") || null,
  };
  const writeFinals = async (tx: Prisma.TransactionClient) => {
    for (const f of finals) {
      await tx.performanceAppraisalCriterion.update({ where: { id: f.questionId }, data: { finalRating: f.rating == null ? null : new Prisma.Decimal(f.rating) } });
    }
  };

  if (!submit) {
    const savedAt = new Date();
    try {
      await prisma.$transaction(async (tx) => {
        await writeFinals(tx);
        const touched = await tx.performanceAppraisal.updateMany({ where: { id: step.appraisalId, stage: "FINALISING", updatedAt: step.updatedAt }, data: { ...texts, updatedAt: savedAt } });
        if (touched.count !== 1) throw new Conflict();
      });
    } catch (error) {
      if (error instanceof Conflict) return fail(CONFLICT);
      throw error;
    }
    refresh(step.appraisalId);
    return { ...ok("Draft saved. The employee sees the final ratings only when you submit."), updatedAt: savedAt.toISOString() };
  }

  const errors = validateFinalRatings(finals);
  if (Object.keys(errors).length) return fail("Set a final rating for every question.", errors);
  const overall = scoreWith(criteria, finals);
  if (!overall) return fail("The overall score could not be worked out. Check every final rating.");

  const result = await runStep(step, { type: "FINALISED" }, async (tx) => {
    await writeFinals(tx);
    return {
      ...texts,
      overallScore: new Prisma.Decimal(overall.score),
      overallBand: overall.band,
      finalisedAt: new Date(),
      finalisedByUserId: step.actor.userId,
      returnedAt: null,
      returnedReason: null,
    };
  });
  if (!result.ok) return fail(result.message);
  await audit(step.actor, step.organizationId, { type: "PerformanceAppraisal", id: step.appraisalId }, "appraisal.finalised", `Final ratings set for ${step.employeeName}.`);
  await notifyAppraisal({
    organizationId: step.organizationId,
    appraisalId: step.appraisalId,
    to: [{ userId: step.employeeUserId }],
    title: "Your appraisal results are ready",
    message: "Your supervisor has set the final ratings. Review them, then accept them or raise a query.",
    actorUserId: step.actor.userId,
  });
  refresh(step.appraisalId, step.roundId);
  return ok("Final ratings sent to the employee.");
}

/** The employee accepts the final ratings or raises one query. */
export async function respondToAppraisal(_previous: AppraisalFormState, formData: FormData): Promise<AppraisalFormState> {
  const decision = text(formData, "decision", 10) === "QUERY" ? "QUERY" : "ACCEPT";
  const begun = await beginStep(formData, decision);
  if (!begun.ok) return begun.state;
  const step = begun.step;
  if (decision === "ACCEPT") {
    const result = await runStep(step, { type: "ACCEPTED" }, async () => ({ employeeAcceptedAt: new Date() }));
    if (!result.ok) return fail(result.message);
    await audit(step.actor, step.organizationId, { type: "PerformanceAppraisal", id: step.appraisalId }, "appraisal.accepted", `${step.employeeName} accepted the final ratings.`);
    await notifyAppraisal({
      organizationId: step.organizationId,
      appraisalId: step.appraisalId,
      to: [{ userId: step.facts.supervisorUserId }],
      title: `Appraisal accepted: ${step.employeeName}`,
      message: "The employee accepted the final ratings. Sign the appraisal to send it on to HR.",
      actorUserId: step.actor.userId,
    });
    refresh(step.appraisalId, step.roundId);
    return ok("Accepted. Now sign to acknowledge it.");
  }
  const reason = text(formData, "queryReason");
  const problem = checkQueryReason(reason);
  if (problem) return fail(problem, { queryReason: problem });
  const result = await runStep(step, { type: "QUERIED" }, async () => ({ queryReason: reason, queryRaisedAt: new Date() }));
  if (!result.ok) return fail(result.message);
  await audit(step.actor, step.organizationId, { type: "PerformanceAppraisal", id: step.appraisalId }, "appraisal.queried", `${step.employeeName} raised a query on the final ratings.`);
  await notifyAppraisal({
    organizationId: step.organizationId,
    appraisalId: step.appraisalId,
    to: [{ userId: step.facts.supervisorUserId }],
    title: `Appraisal query: ${step.employeeName}`,
    message: "The employee has queried the final ratings. Answer it: adjust or keep the ratings, with a comment.",
    actorUserId: step.actor.userId,
  });
  refresh(step.appraisalId, step.roundId);
  return ok("Query sent to your supervisor.");
}

/** The supervisor answers the one query: adjust or keep, with a comment. */
export async function answerAppraisalQuery(_previous: AppraisalFormState, formData: FormData): Promise<AppraisalFormState> {
  const begun = await beginStep(formData, "ANSWER_QUERY");
  if (!begun.ok) return begun.state;
  const step = begun.step;
  const outcome = text(formData, "queryOutcome", 10);
  const response = text(formData, "queryResponse");
  const errors = checkQueryAnswer({ outcome, response });
  if (Object.keys(errors).length) return fail(Object.values(errors)[0]!, errors);
  const criteria = await loadCriteria(step.appraisalId);
  let finals = criteria.map((c) => ({ questionId: c.id, rating: c.finalRating == null ? null : Number(c.finalRating) }));
  if (outcome === "ADJUSTED") {
    finals = parseFinals(formData, criteria);
    const finalErrors = validateFinalRatings(finals);
    if (Object.keys(finalErrors).length) return fail("Set a final rating for every question.", finalErrors);
  }
  const overall = scoreWith(criteria, finals);
  if (!overall) return fail("The overall score could not be worked out. Check every final rating.");
  const result = await runStep(step, { type: "QUERY_ANSWERED" }, async (tx) => {
    if (outcome === "ADJUSTED") {
      for (const f of finals) await tx.performanceAppraisalCriterion.update({ where: { id: f.questionId }, data: { finalRating: new Prisma.Decimal(f.rating!) } });
    }
    return { queryOutcome: outcome, queryResponse: response, queryAnsweredAt: new Date(), overallScore: new Prisma.Decimal(overall.score), overallBand: overall.band };
  });
  if (!result.ok) return fail(result.message);
  await audit(step.actor, step.organizationId, { type: "PerformanceAppraisal", id: step.appraisalId }, "appraisal.query_answered", `Query answered for ${step.employeeName} (${outcome === "ADJUSTED" ? "ratings adjusted" : "ratings kept"}).`);
  await notifyAppraisal({
    organizationId: step.organizationId,
    appraisalId: step.appraisalId,
    to: [{ userId: step.employeeUserId }],
    title: "Your supervisor answered your appraisal query",
    message: `${outcome === "ADJUSTED" ? "The ratings were adjusted." : "The ratings were kept."} Read the answer, then acknowledge and sign the appraisal.`,
    actorUserId: step.actor.userId,
  });
  refresh(step.appraisalId, step.roundId);
  return ok("Answer sent. The employee now acknowledges and signs.");
}

/** The employee acknowledges (not "agrees") or the supervisor signs. */
export async function signAppraisal(_previous: AppraisalFormState, formData: FormData): Promise<AppraisalFormState> {
  const side = text(formData, "side", 20) === "supervisor" ? "supervisor" : "employee";
  const begun = await beginStep(formData, side === "employee" ? "EMPLOYEE_SIGN" : "SUPERVISOR_SIGN");
  if (!begun.ok) return begun.state;
  const step = begun.step;
  const typedName = text(formData, "typedName", 200);
  const agreed = formData.get("agreed") === "on" || formData.get("agreed") === "true";
  const person =
    side === "employee"
      ? await prisma.employee.findUnique({ where: { id: step.facts.employeeId }, select: { firstName: true, lastName: true, preferredName: true, middleName: true } })
      : await prisma.user
          .findUnique({ where: { id: step.actor.userId }, select: { firstName: true, lastName: true, employee: { select: { firstName: true, lastName: true, preferredName: true, middleName: true } } } })
          .then((u) => (u ? (u.employee ?? { firstName: u.firstName, lastName: u.lastName, preferredName: null, middleName: null }) : null));
  if (!person) return fail("Your sign-in isn't linked to an employee record yet. Ask HR to link it for you.");
  const problem = validateSignature({ agreed, typedName, person });
  if (problem) return fail(problem, { typedName: problem });
  const comment = side === "employee" ? text(formData, "employeeComments") || null : null;

  let route = step.route;
  const result = await runStep(step, { type: side === "employee" ? "EMPLOYEE_SIGNED" : "SUPERVISOR_SIGNED" }, async (_tx, stage) => {
    const now = new Date();
    const data: Prisma.PerformanceAppraisalUncheckedUpdateManyInput =
      side === "employee"
        ? { employeeAcknowledgedAt: now, employeeSignedName: typedName, employeeComments: comment }
        : { supervisorSignedAt: now, supervisorSignedName: typedName };
    if (stage === "HR_REVIEW") {
      // Re-read the route now: Settings → Approval routes may have changed.
      route = await resolveApprovalRoute(step.organizationId, step.facts.employeeId);
      data.approvalRoute = route as unknown as Prisma.InputJsonValue;
      data.gmApproverUserId = route.final.userId;
    }
    return data;
  });
  if (!result.ok) return fail(result.message);
  await audit(step.actor, step.organizationId, { type: "PerformanceAppraisal", id: step.appraisalId }, `appraisal.${side}_signed`, `${side === "employee" ? "Employee acknowledged and signed" : "Supervisor signed"} the appraisal for ${step.employeeName}.`);
  if (result.stage === "HR_REVIEW") {
    await notifyAppraisal({
      organizationId: step.organizationId,
      appraisalId: step.appraisalId,
      to: routeAudience(route?.hr),
      title: `Appraisal signed off, ready for HR: ${step.employeeName}`,
      message: "The employee and supervisor have both signed. Check it, then send it to the General Manager or return it to the supervisor.",
      actorUserId: step.actor.userId,
      email: true,
      excludeUserIds: [step.employeeUserId, step.facts.supervisorUserId].filter((v): v is string => Boolean(v)),
    });
  } else {
    const other = side === "employee" ? step.facts.supervisorUserId : step.employeeUserId;
    await notifyAppraisal({
      organizationId: step.organizationId,
      appraisalId: step.appraisalId,
      to: [{ userId: other }],
      title: side === "employee" ? `Appraisal acknowledged: ${step.employeeName}` : "Your supervisor signed your appraisal",
      message: side === "employee" ? "The employee has acknowledged and signed. Sign it to send it to HR." : "Acknowledge and sign it to send it to HR.",
      actorUserId: step.actor.userId,
    });
  }
  refresh(step.appraisalId, step.roundId);
  return ok(result.stage === "HR_REVIEW" ? "Signed. It has gone to HR for review." : "Signed. Waiting for the other signature.");
}

async function returnToSupervisor(step: Step, reason: string): Promise<AppraisalFormState> {
  if (reason.length < 5) return fail("Say why you are returning it.", { comment: "Say why you are returning it." });
  const result = await runStep(step, { type: "RETURNED" }, async () => ({
    returnedAt: new Date(),
    returnedReason: reason,
    employeeAcceptedAt: null,
    employeeAcknowledgedAt: null,
    employeeSignedName: null,
    supervisorSignedAt: null,
    supervisorSignedName: null,
    hrReviewedAt: null,
    hrReviewedByUserId: null,
    hrComment: null,
  }));
  if (!result.ok) return fail(result.message);
  await audit(step.actor, step.organizationId, { type: "PerformanceAppraisal", id: step.appraisalId }, "appraisal.returned", `Appraisal for ${step.employeeName} returned to the supervisor.`);
  await notifyAppraisal({
    organizationId: step.organizationId,
    appraisalId: step.appraisalId,
    to: [{ userId: step.facts.supervisorUserId }, { userId: step.employeeUserId }],
    title: `Appraisal returned to the supervisor: ${step.employeeName}`,
    message: "It was returned for changes. The supervisor reviews the final ratings again; then the employee reviews and both sign again.",
    actorUserId: step.actor.userId,
  });
  refresh(step.appraisalId, step.roundId);
  return ok("Returned to the supervisor.");
}

/** HR review: send to the General Manager, or return to the supervisor. */
export async function reviewAppraisalAsHr(_previous: AppraisalFormState, formData: FormData): Promise<AppraisalFormState> {
  const decision = text(formData, "decision", 10) === "RETURN" ? "RETURN" : "APPROVE";
  const begun = await beginStep(formData, decision === "RETURN" ? "RETURN" : "HR_APPROVE");
  if (!begun.ok) return begun.state;
  const step = begun.step;
  if (step.facts.stage !== "HR_REVIEW") return fail("This appraisal is not with HR.");
  const comment = text(formData, "comment");
  if (decision === "RETURN") return returnToSupervisor(step, comment);
  const result = await runStep(step, { type: "HR_APPROVED" }, async () => ({ hrReviewedAt: new Date(), hrReviewedByUserId: step.actor.userId, hrComment: comment || null }));
  if (!result.ok) return fail(result.message);
  await audit(step.actor, step.organizationId, { type: "PerformanceAppraisal", id: step.appraisalId }, "appraisal.hr_reviewed", `HR reviewed the appraisal for ${step.employeeName}.`);
  await notifyAppraisal({
    organizationId: step.organizationId,
    appraisalId: step.appraisalId,
    to: routeAudience(step.route?.final),
    title: `Appraisal for approval: ${step.employeeName}`,
    message: "HR has reviewed this appraisal. Approve it to lock it and put it on the employee file, or return it to the supervisor.",
    actorUserId: step.actor.userId,
    excludeUserIds: [step.employeeUserId].filter((v): v is string => Boolean(v)),
  });
  refresh(step.appraisalId, step.roundId);
  return ok("Reviewed. It has gone to the General Manager.");
}

/** General Manager: approve (locks it) or return to the supervisor. */
export async function approveAppraisalAsGm(_previous: AppraisalFormState, formData: FormData): Promise<AppraisalFormState> {
  const decision = text(formData, "decision", 10) === "RETURN" ? "RETURN" : "APPROVE";
  const begun = await beginStep(formData, decision === "RETURN" ? "RETURN" : "GM_APPROVE");
  if (!begun.ok) return begun.state;
  const step = begun.step;
  if (step.facts.stage !== "GM_APPROVAL") return fail("This appraisal is not waiting for approval.");
  const comment = text(formData, "comment");
  if (decision === "RETURN") return returnToSupervisor(step, comment);
  const now = new Date();
  const result = await runStep(step, { type: "GM_APPROVED" }, async () => ({
    gmApprovedAt: now,
    gmApprovedByUserId: step.actor.userId,
    gmComment: comment || null,
    lockedAt: now,
    completedAt: now,
  }));
  if (!result.ok) return fail(result.message);
  await audit(step.actor, step.organizationId, { type: "PerformanceAppraisal", id: step.appraisalId }, "appraisal.approved", `Appraisal for ${step.employeeName} approved and locked.`);
  await notifyAppraisal({
    organizationId: step.organizationId,
    appraisalId: step.appraisalId,
    to: [
      { userId: step.employeeUserId },
      { userId: step.facts.supervisorUserId },
      { userId: (await prisma.performanceAppraisal.findUnique({ where: { id: step.appraisalId }, select: { hrReviewedByUserId: true } }))?.hrReviewedByUserId ?? null },
    ],
    title: `Appraisal approved: ${step.title}`,
    message: "The appraisal is approved and locked. A printable copy is on the employee file.",
    actorUserId: step.actor.userId,
  });
  refresh(step.appraisalId, step.roundId);
  return ok("Approved and locked.");
}

/** HR changes the supervising officer (before the final ratings are sent). */
export async function changeAppraisalSupervisor(_previous: AppraisalFormState, formData: FormData): Promise<AppraisalFormState> {
  const begun = await beginStep(formData, "CHANGE_SUPERVISOR");
  if (!begun.ok) return begun.state;
  const step = begun.step;
  const supervisorUserId = text(formData, "supervisorUserId", 40);
  const reason = text(formData, "reason", 500);
  const errors: Record<string, string> = {};
  if (!supervisorUserId) errors.supervisorUserId = "Choose the supervisor.";
  if (reason.length < 5) errors.reason = "Say why (for the record).";
  if (Object.keys(errors).length) return fail("Check the highlighted fields.", errors);
  if (supervisorUserId === step.facts.supervisorUserId) return fail("That is already the supervisor.", { supervisorUserId: "That is already the supervisor." });
  const candidates = await supervisorCandidates(step.organizationId, step.facts.employeeId);
  const chosen = candidates.find((c) => c.userId === supervisorUserId);
  if (!chosen) return fail("Choose a current member of staff with a login.", { supervisorUserId: "Choose a current member of staff with a login." });

  if (step.governed) {
    const changed = await changeSupervisor({ userId: step.actor.userId, organizationId: step.organizationId, audit: await getAuditRequestMetadata() }, { appraisalId: step.appraisalId, supervisorUserId, reason });
    if (!changed.ok) return fail(changed.message);
    await deliverSoon(step.organizationId);
    refresh(step.appraisalId, step.roundId);
    return ok(`${chosen.name} is now the supervisor.`);
  }

  // A new supervisor rates afresh while rating is open; once both ratings are
  // in, the new supervisor takes over finalising.
  const resetRatings = step.facts.stage === "RATING";
  try {
    await prisma.$transaction(async (tx) => {
      if (resetRatings) {
        await tx.performanceAppraisalCriterion.updateMany({ where: { appraisalId: step.appraisalId }, data: { supervisorRating: null, supervisorComments: null } });
      }
      const updated = await tx.performanceAppraisal.updateMany({
        where: { id: step.appraisalId, stage: step.facts.stage, updatedAt: step.updatedAt },
        data: {
          supervisorUserId,
          supervisorSource: "HR_OVERRIDE",
          supervisorOverrideReason: reason,
          ...(resetRatings ? { supervisorSubmittedAt: null, supervisorReviewedAt: null } : {}),
        },
      });
      if (updated.count !== 1) throw new Conflict();
    });
  } catch (error) {
    if (error instanceof Conflict) return fail(CONFLICT);
    throw error;
  }
  await audit(step.actor, step.organizationId, { type: "PerformanceAppraisal", id: step.appraisalId }, "appraisal.supervisor_changed", `Supervisor for ${step.employeeName}'s appraisal changed to ${chosen.name}.`, {
    oldValues: { supervisorUserId: step.facts.supervisorUserId },
    newValues: { supervisorUserId, reason },
  });
  await notifyAppraisal({
    organizationId: step.organizationId,
    appraisalId: step.appraisalId,
    to: [{ userId: supervisorUserId }],
    title: `Appraisal to ${resetRatings ? "rate" : "finalise"}: ${step.employeeName}`,
    message: `HR made you the supervising officer for ${step.employeeName}'s appraisal (${step.title}).`,
    actorUserId: step.actor.userId,
  });
  refresh(step.appraisalId, step.roundId);
  return ok(`${chosen.name} is now the supervisor.`);
}

/**
 * HR deletes an appraisal permanently, at any stage: to start one over or to
 * clear test data. Its ratings go with it (cascade) and so do the in-app
 * notifications that link to it. An audit event keeps a snapshot of what it
 * was. HR cannot delete their own (they only hold the employee role there).
 */
export async function deleteAppraisal(_previous: AppraisalFormState, formData: FormData): Promise<AppraisalFormState> {
  const begun = await beginStep(formData, "DELETE");
  if (!begun.ok) return begun.state;
  const step = begun.step;
  if (!(await isRecordDeletionAllowed(step.organizationId))) return fail(RECORD_DELETION_OFF_MESSAGE);
  if (text(formData, "confirm", 20) !== "DELETE") return fail("Type DELETE to confirm.", { confirm: "Type DELETE to confirm." });
  const reason = text(formData, "reason", 500);
  if (reason.length < 5) return fail("Say why it is being deleted.", { reason: "Say why it is being deleted." });
  const snapshot = await prisma.performanceAppraisal.findUnique({
    where: { id: step.appraisalId },
    select: {
      title: true,
      stage: true,
      employeeId: true,
      supervisorUserId: true,
      roundId: true,
      periodStart: true,
      periodEnd: true,
      overallScore: true,
      overallBand: true,
      criteria: { select: { title: true, employeeRating: true, supervisorRating: true, finalRating: true } },
    },
  });
  if (!snapshot) return fail("This appraisal is no longer there. Reload the page.");
  try {
    await prisma.$transaction(async (tx) => {
      if (step.governed) await removeAppraisalWorkflows(tx, [step.appraisalId]);
      const gone = await tx.performanceAppraisal.deleteMany({ where: { id: step.appraisalId, updatedAt: step.updatedAt } });
      if (gone.count !== 1) throw new Conflict();
      await tx.notification.deleteMany({ where: { relatedType: APPRAISAL_RELATED_TYPE, relatedId: step.appraisalId } });
    });
  } catch (error) {
    if (error instanceof Conflict) return fail(CONFLICT);
    throw error;
  }
  await audit(step.actor, step.organizationId, { type: "PerformanceAppraisal", id: step.appraisalId }, "appraisal.deleted", `Appraisal for ${step.employeeName} (${step.title}) deleted permanently.`, {
    oldValues: JSON.parse(JSON.stringify(snapshot)) as Prisma.InputJsonValue,
    newValues: { reason },
  });
  refresh(undefined, step.roundId);
  return ok(`Appraisal for ${step.employeeName} deleted.`, step.roundId ?? undefined);
}

/** HR cancels an appraisal (kept for the record). */
export async function cancelAppraisal(_previous: AppraisalFormState, formData: FormData): Promise<AppraisalFormState> {
  const begun = await beginStep(formData, "CANCEL");
  if (!begun.ok) return begun.state;
  const step = begun.step;
  const reason = text(formData, "reason", 500);
  if (reason.length < 5) return fail("Say why it is cancelled.", { reason: "Say why it is cancelled." });
  if (step.governed) {
    const cancelled = await cancelGoverned({ userId: step.actor.userId, organizationId: step.organizationId, audit: await getAuditRequestMetadata() }, { appraisalId: step.appraisalId, reason, title: step.title });
    if (!cancelled.ok) return fail(cancelled.message);
    await deliverSoon(step.organizationId);
    refresh(step.appraisalId, step.roundId);
    return ok(cancelled.message);
  }
  const result = await runStep(step, { type: "CANCELLED" }, async () => ({ cancelledAt: new Date(), cancelReason: reason }));
  if (!result.ok) return fail(result.message);
  await audit(step.actor, step.organizationId, { type: "PerformanceAppraisal", id: step.appraisalId }, "appraisal.cancelled", `Appraisal for ${step.employeeName} cancelled.`, { newValues: { reason } });
  await notifyAppraisal({
    organizationId: step.organizationId,
    appraisalId: step.appraisalId,
    to: [{ userId: step.employeeUserId }, { userId: step.facts.supervisorUserId }],
    title: `Appraisal cancelled: ${step.title}`,
    message: "HR cancelled this appraisal. Nothing more is needed from you.",
    actorUserId: step.actor.userId,
  });
  refresh(step.appraisalId, step.roundId);
  return ok("Appraisal cancelled.");
}
