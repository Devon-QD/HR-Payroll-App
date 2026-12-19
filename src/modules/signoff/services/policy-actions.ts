/**
 * What people do with policies: acknowledge, ask what something means,
 * answer, check, and send policies to chosen people. Session-free; callers
 * have already settled who is acting.
 */
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { loadAudienceCandidates } from "@/src/modules/communication/announcements/services/announcement-audience";
import { findUsersWithAnyPermission } from "@/src/modules/hr/data/find-users-with-permission";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";
import { askLabel, doneLabel, nextStepLine, parseMode, scoreQuiz, statementFor, type QuizQuestion } from "@/src/modules/signoff/lib/policy-modes";
import { expectedSignature, POLICY_ADMIN_PERMISSIONS, validateSignature } from "@/src/modules/signoff/lib/sign-off";
import { askable, isOpen, loadPolicyStandings, policySigners, standingFor } from "@/src/modules/signoff/services/policy-standing";

export type Result = { ok: boolean; message: string };
export type Actor = { organizationId: string; userId: string; employeeId: string | null; isHr: boolean; audit: AuditRequestMetadata };

const policyHref = (id: string) => `/announcements/policies/${id}`;
const no = (message: string): Result => ({ ok: false, message });

async function tell(userIds: string[], input: { title: string; message: string; policyId?: string; href?: string }) {
  const to = [...new Set(userIds)];
  if (to.length === 0) return;
  // A message that can't be sent never undoes what was saved.
  await createSystemNotification({
    title: input.title,
    message: input.message,
    moduleKey: "hr",
    actionUrl: input.href ?? policyHref(input.policyId!),
    relatedType: "Policy",
    relatedId: input.policyId ?? null,
    recipients: to.map((userId) => ({ userId, sendEmail: false })),
  }).catch((error) => console.error("[policies] notification failed:", error));
}

function audit(tx: Prisma.TransactionClient, actor: Actor, action: string, policyId: string, description: string, newValues: Prisma.InputJsonObject = {}) {
  return recordAuditEvent(tx, { userId: actor.userId, organizationId: actor.organizationId, moduleKey: "hr", action, entityType: "Policy", entityId: policyId, description, newValues, ...actor.audit });
}

const person = (employeeId: string, organizationId: string) =>
  prisma.employee.findFirst({
    where: { id: employeeId, organizationId, ...staffOnlyEmployeeWhere() },
    select: { firstName: true, lastName: true, preferredName: true, middleName: true, user: { select: { id: true, isActive: true } } },
  });

/** Sign, acknowledge, confirm or mark as read, whichever this version asks for. */
export async function acknowledgePolicy(
  actor: Actor,
  input: { policyId: string; version: number; agreed: boolean; typedName: string; answers: (number | null)[] },
): Promise<Result> {
  const { organizationId, employeeId } = actor;
  if (!employeeId) return no("Only employees sign policies.");
  const [found, version, me] = await Promise.all([
    standingFor(organizationId, input.policyId, employeeId),
    prisma.policyVersion.findUnique({ where: { policyId_version: { policyId: input.policyId, version: input.version || 0 } } }),
    person(employeeId, organizationId),
  ]);
  if (!found) return no("This policy is no longer open for signing.");
  if (!version || version.version !== found.policy.currentVersion) return no("A newer version was just published. Reload to read it before you go on.");
  if (!me) return no("Your sign-in isn't linked to an employee record yet. Ask HR to link it for you.");
  const mine = found.person;
  if (!isOpen(mine?.standing)) {
    if (mine?.standing) return no("You have already done this policy.");
    return no("You are not asked to sign this policy.");
  }
  if (mine!.questionOpen) return no("You asked a question about this policy. Wait for the answer, or take the question back first.");

  const mode = parseMode(version.mode);
  const { title } = found.policy;
  if (mode === "SIGN") {
    const problem = validateSignature({ agreed: input.agreed, typedName: input.typedName, person: me });
    if (problem) return no(problem);
  } else if (!input.agreed) return no("Tick the box to confirm.");

  let score: number | null = null;
  const quiz = mode === "QUIZ" ? ((version.quiz ?? []) as QuizQuestion[]) : [];
  if (mode === "QUIZ") {
    if (quiz.some((_, i) => input.answers[i] == null)) return no("Answer every question.");
    score = scoreQuiz(quiz, input.answers);
    const pass = version.passMark ?? quiz.length;
    if (score < pass) {
      await prisma.policyQuizAttempt.create({ data: { policyVersionId: version.id, employeeId, score, outOf: quiz.length } });
      return no(`You got ${score} of ${quiz.length} right and need ${pass}. Read the policy again, then try once more.`);
    }
  }

  const onboarding = await prisma.employeeOnboardingCase.findFirst({
    where: { organizationId, employeeId, status: { in: ["OPEN", "READY"] } },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  const statement = statementFor(mode, title, version.version);
  try {
    const saved = await prisma.$transaction(async (tx) => {
      // Holds off a new version, an archive or a delete until this is in.
      const live = await tx.$queryRaw<unknown[]>`
        SELECT 1 FROM "hr"."policies" WHERE "id" = ${found.policy.id} AND "status" = 'ACTIVE' AND "currentVersion" = ${version.version} FOR SHARE`;
      if (live.length === 0) return false;
      const signature = await tx.policySignature.create({
        data: {
          policyId: found.policy.id,
          policyVersionId: version.id,
          version: version.version,
          // A second click works out the same round and is refused by the database.
          round: mine!.signatures.filter((s) => s.version === version.version).length + 1,
          employeeId,
          userId: actor.userId,
          signedName: mode === "SIGN" ? input.typedName.trim().replace(/\s+/g, " ") : expectedSignature(me),
          documentSha256: version.sha256,
          ipAddress: actor.audit.ipAddress ?? null,
          userAgent: actor.audit.userAgent ?? null,
          mode,
          statement,
          score,
          scoreOutOf: score == null ? null : quiz.length,
          onboardingCaseId: onboarding?.id ?? null,
          verifyBy: mode === "VERIFY" ? (version.verifyBy ?? "HR") : null,
        },
      });
      await audit(tx, actor, "SIGN", found.policy.id, `${doneLabel(mode)} policy "${title}" version ${version.version}.`, { signatureId: signature.id, version: version.version, mode, sha256: version.sha256 });
      return true;
    });
    if (!saved) return no("This policy just changed. Reload to read it before you go on.");
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") return no("You have already done this version.");
    throw error;
  }
  if (mode === "VERIFY") return { ok: true, message: `Thank you. ${version.verifyBy === "MANAGER" ? "Your manager" : "HR"} will check it.` };
  return { ok: true, message: `${doneLabel(mode)}. A record is kept with ${title}.` };
}

/** Who answers a question: the policy's contact, else HR. Never the person asking. */
async function answerers(organizationId: string, contactUserId: string | null, askedBy: string): Promise<string[]> {
  if (contactUserId && contactUserId !== askedBy) {
    const contact = await prisma.user.count({ where: { id: contactUserId, organizationId, isActive: true, archivedAt: null } });
    if (contact) return [contactUserId];
  }
  return (await findUsersWithAnyPermission(organizationId, [...POLICY_ADMIN_PERMISSIONS])).map((u) => u.id).filter((id) => id !== askedBy);
}

export async function askAboutPolicy(actor: Actor, policyId: string, text: string): Promise<Result> {
  const question = text.trim().slice(0, 2000);
  if (question.length < 3) return no("Say what you would like explained.");
  if (!actor.employeeId) return no("Only employees ask about policies here.");
  const found = await standingFor(actor.organizationId, policyId, actor.employeeId);
  if (!found?.person || (!found.person.asked && !found.person.signatures.length)) return no("We couldn't find this policy. It may have been deleted — refresh the page.");
  if (found.person.questionOpen) return no("You already have a question waiting for an answer.");
  const to = await answerers(actor.organizationId, found.policy.contactUserId, actor.userId);
  const me = await person(actor.employeeId, actor.organizationId);
  await prisma.$transaction(async (tx) => {
    await tx.policyQuestion.create({
      data: { organizationId: actor.organizationId, policyId, version: found.policy.currentVersion, employeeId: actor.employeeId!, askedByUserId: actor.userId, text: question },
    });
    await audit(tx, actor, "ASK", policyId, `Asked a question about policy "${found.policy.title}".`, { version: found.policy.currentVersion });
  });
  await tell(to, { policyId, title: `Question about ${found.policy.title}`, message: `${me ? expectedSignature(me) : "Someone"} would like something explained.` });
  return { ok: true, message: "Sent. You will be told when it is answered." };
}

export async function withdrawQuestion(actor: Actor, questionId: string): Promise<Result> {
  const { count } = await prisma.policyQuestion.updateMany({
    where: { id: questionId, organizationId: actor.organizationId, askedByUserId: actor.userId, status: "OPEN" },
    data: { status: "WITHDRAWN", answeredAt: new Date() },
  });
  return count ? { ok: true, message: "Question taken back." } : no("It has already been answered.");
}

export async function answerQuestion(actor: Actor, questionId: string, text: string): Promise<Result> {
  const answer = text.trim().slice(0, 4000);
  if (answer.length < 2) return no("Write an answer.");
  const question = await prisma.policyQuestion.findFirst({ where: { id: questionId, organizationId: actor.organizationId }, include: { policy: { select: { id: true, title: true, contactUserId: true } } } });
  if (!question || (!actor.isHr && question.policy.contactUserId !== actor.userId)) return no("We couldn't find this question. It may have been deleted — refresh the page.");
  if (question.askedByUserId === actor.userId) return no("Someone else has to answer your own question.");
  const saved = await prisma.$transaction(async (tx) => {
    const { count } = await tx.policyQuestion.updateMany({ where: { id: question.id, status: "OPEN" }, data: { status: "ANSWERED", answer, answeredByUserId: actor.userId, answeredAt: new Date() } });
    if (count) await audit(tx, actor, "ANSWER", question.policyId, `Answered a question about policy "${question.policy.title}".`, { questionId: question.id });
    return count > 0;
  });
  if (!saved) return no("It has already been answered or taken back.");
  await tell([question.askedByUserId], { policyId: question.policyId, title: `Your question about ${question.policy.title} was answered`, message: "Read the answer, then finish the policy." });
  return { ok: true, message: "Answer sent." };
}

/** May this person check it: HR always, a manager for their own people when the version says so. Never their own. */
export function mayCheck(actor: Pick<Actor, "isHr" | "employeeId">, signature: { employeeId: string; verifyBy: string | null }, supervisors: ReadonlyMap<string, string>): boolean {
  if (!signature.verifyBy || signature.employeeId === actor.employeeId) return false;
  return actor.isHr || (signature.verifyBy === "MANAGER" && actor.employeeId != null && supervisors.get(signature.employeeId) === actor.employeeId);
}

/** Confirm an acknowledgement, or send it back with a reason so they do it again. */
export async function checkAcknowledgement(actor: Actor, signatureId: string, decision: { confirm: boolean; note: string }, supervisors: ReadonlyMap<string, string>): Promise<Result> {
  const row = await prisma.policySignature.findFirst({
    where: { id: signatureId, policy: { organizationId: actor.organizationId, status: "ACTIVE" }, employee: staffOnlyEmployeeWhere() },
    select: { id: true, employeeId: true, verifyBy: true, version: true, policyId: true, policy: { select: { title: true } }, employee: { select: { firstName: true, lastName: true, preferredName: true, user: { select: { id: true, isActive: true } } } } },
  });
  if (!row || !mayCheck(actor, row, supervisors)) return no("This is not yours to check.");
  const note = decision.note.trim().slice(0, 1000);
  if (!decision.confirm && note.length < 3) return no("Say why, so they know what to look at again.");
  const name = expectedSignature(row.employee);
  const saved = await prisma.$transaction(async (tx) => {
    const now = new Date();
    const { count } = await tx.policySignature.updateMany({
      where: { id: row.id, verifiedAt: null, returnedAt: null },
      data: decision.confirm ? { verifiedAt: now, verifiedByUserId: actor.userId } : { returnedAt: now, returnedByUserId: actor.userId, returnNote: note },
    });
    if (count) await audit(tx, actor, decision.confirm ? "VERIFY" : "RETURN", row.policyId, `${decision.confirm ? "Confirmed" : "Sent back"} ${name}'s acknowledgement of "${row.policy.title}" version ${row.version}.`, { signatureId: row.id, ...(decision.confirm ? {} : { note }) });
    return count > 0;
  });
  if (!saved) return no("Someone has already checked it.");
  if (!decision.confirm && row.employee.user?.isActive) await tell([row.employee.user.id], { policyId: row.policyId, title: `Please look at ${row.policy.title} again`, message: note });
  return { ok: true, message: decision.confirm ? `${name}'s acknowledgement is confirmed.` : `Sent back to ${name}.` };
}

export type CampaignInput = { name: string; policyIds: string[]; audienceKind: string; audienceIds: string[]; dueOn: string; renew: boolean };
const CAMPAIGN_KINDS = ["ALL", "DEPARTMENT", "POSITION", "LOCATION", "ROLE", "PEOPLE"];

async function resolveCampaign(organizationId: string, input: CampaignInput) {
  if (!CAMPAIGN_KINDS.includes(input.audienceKind)) return { ok: false as const, message: "Choose who to ask." };
  if (input.audienceKind !== "ALL" && input.audienceIds.length === 0) return { ok: false as const, message: "Choose who to ask." };
  if (input.dueOn && (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueOn) || Number.isNaN(Date.parse(input.dueOn)) || input.dueOn < todayIsoDate())) return { ok: false as const, message: "Choose a date that is not in the past." };
  const candidates = await loadAudienceCandidates(organizationId);
  const standings = await loadPolicyStandings(organizationId, { where: { id: { in: input.policyIds }, mode: { not: "INFO" } }, candidates });
  if (standings.length === 0 || standings.length !== new Set(input.policyIds).size) return { ok: false as const, message: "Choose at least one policy that is still active." };
  const chosen = new Set(input.audienceIds);
  const people = input.audienceKind === "PEOPLE" ? askable(candidates).filter((c) => chosen.has(c.employeeId)) : policySigners(candidates, input);
  if (people.length === 0) return { ok: false as const, message: "Nobody there can be asked. They need an active login." };
  // Without "do it again", people who already have it are included but not disturbed.
  const toDo = people.filter((p) => input.renew || standings.some(({ people: on }) => { const s = on.get(p.employeeId)?.standing; return !s || isOpen(s); }));
  return { ok: true as const, standings, people, toDo };
}

/** How many would be asked, before anything is sent. */
export async function previewCampaign(organizationId: string, input: CampaignInput) {
  const found = await resolveCampaign(organizationId, input);
  return found.ok ? { ok: true as const, message: "", people: found.people.length, toDo: found.toDo.length } : found;
}

async function audienceNames(input: CampaignInput): Promise<string> {
  const where = { where: { id: { in: input.audienceIds } } };
  switch (input.audienceKind) {
    case "DEPARTMENT": return (await prisma.department.findMany({ ...where, select: { name: true } })).map((r) => r.name).join(", ");
    case "LOCATION": return (await prisma.location.findMany({ ...where, select: { name: true } })).map((r) => r.name).join(", ");
    case "ROLE": return (await prisma.role.findMany({ ...where, select: { name: true } })).map((r) => r.name).join(", ");
    case "POSITION": return (await prisma.position.findMany({ ...where, select: { title: true } })).map((r) => r.title).join(", ");
    case "PEOPLE": return "Chosen people";
    default: return "All staff";
  }
}

export async function startCampaign(actor: Actor, input: CampaignInput, expected: number): Promise<Result & { id?: string }> {
  const name = input.name.trim().slice(0, 160);
  if (name.length < 3) return no("Give it a name.");
  const found = await resolveCampaign(actor.organizationId, input);
  if (!found.ok) return found;
  if (found.toDo.length !== expected) return no("Who would be asked has just changed. Check the number again.");
  const dueOn = input.dueOn ? new Date(`${input.dueOn}T00:00:00.000Z`) : null;
  const audience = await audienceNames(input);
  const campaign = await prisma.$transaction(async (tx) => {
    const now = new Date();
    const row = await tx.policyCampaign.create({ data: { organizationId: actor.organizationId, name, audience, dueOn, renew: input.renew, createdByUserId: actor.userId, createdAt: now } });
    await tx.policyRequest.createMany({
      data: found.standings.flatMap(({ policy }) =>
        found.people.map((p) => ({
          organizationId: actor.organizationId, policyId: policy.id, employeeId: p.employeeId, campaignId: row.id, dueOn,
          sinceVersion: policy.signBaselineVersion, countsFrom: input.renew ? now : null, requestedByUserId: actor.userId, createdAt: now,
        })),
      ),
    });
    await recordAuditEvent(tx, {
      userId: actor.userId, organizationId: actor.organizationId, moduleKey: "hr", action: "CREATE", entityType: "PolicyCampaign", entityId: row.id,
      description: `Started policy campaign "${name}" for ${found.people.length} people.`,
      newValues: { policies: found.standings.map((s) => s.policy.title), audience, dueOn: input.dueOn || null, renew: input.renew, asked: found.toDo.length },
      ...actor.audit,
    });
    return row;
  });
  const [only] = found.standings;
  const single = found.standings.length === 1;
  await tell(found.toDo.map((p) => p.userId), {
    policyId: single ? only!.policy.id : undefined,
    href: single ? undefined : "/announcements?view=policies",
    title: single ? `${askLabel(only!.policy.mode)}: ${only!.policy.title}` : `${found.standings.length} policies to read`,
    message: [single ? nextStepLine(parseMode(only!.policy.mode)) : "Open each one to see what it asks of you.", dueOn ? `Please finish by ${formatDisplayDate(input.dueOn)}.` : ""].filter(Boolean).join(" "),
  });
  return { ok: true, id: campaign.id, message: `Started. ${found.toDo.length} ${found.toDo.length === 1 ? "person has" : "people have"} been asked.` };
}

/** Stop asking. What was acknowledged stays. */
export async function closeCampaign(actor: Actor, id: string): Promise<Result> {
  const closed = await prisma.$transaction(async (tx) => {
    const { count } = await tx.policyCampaign.updateMany({ where: { id, organizationId: actor.organizationId, closedAt: null }, data: { closedAt: new Date(), closedByUserId: actor.userId } });
    if (count) await recordAuditEvent(tx, { userId: actor.userId, organizationId: actor.organizationId, moduleKey: "hr", action: "CLOSE", entityType: "PolicyCampaign", entityId: id, description: "Closed a policy campaign.", ...actor.audit });
    return count > 0;
  });
  return closed ? { ok: true, message: "Closed. Nobody is asked through it any more." } : no("It is already closed.");
}

/** HR asks one person for chosen policies, whatever each policy's own audience is. */
export async function requestPolicies(actor: Actor, employeeId: string, policyIds: string[], due: string): Promise<Result> {
  if (due && (!/^\d{4}-\d{2}-\d{2}$/.test(due) || Number.isNaN(Date.parse(due)) || due < todayIsoDate())) return no("Choose a date that is not in the past.");
  const who = await prisma.employee.findFirst({ where: { id: employeeId, organizationId: actor.organizationId, deletedAt: null, AND: staffOnlyEmployeeWhere() }, select: { id: true, user: { select: { id: true, isActive: true } } } });
  if (!who) return no("We couldn't find this person. Their record may have been deleted — refresh the page.");
  const [standings, already] = await Promise.all([
    loadPolicyStandings(actor.organizationId, { where: { id: { in: policyIds }, mode: { not: "INFO" } }, employeeId }),
    prisma.policyRequest.findMany({ where: { employeeId, campaignId: null, withdrawnAt: null, policyId: { in: policyIds } }, select: { policyId: true } }),
  ]);
  const asked = new Set(already.map((r) => r.policyId));
  const fresh = standings.filter(({ policy, people }) => !asked.has(policy.id) && !people.get(employeeId)?.standing);
  if (fresh.length === 0) return no("They have already been asked for, or have done, what you chose.");
  await prisma.$transaction(async (tx) => {
    await tx.policyRequest.createMany({
      data: fresh.map(({ policy }) => ({ organizationId: actor.organizationId, policyId: policy.id, employeeId, dueOn: due ? new Date(`${due}T00:00:00.000Z`) : null, sinceVersion: policy.signBaselineVersion, requestedByUserId: actor.userId })),
    });
    await recordAuditEvent(tx, { userId: actor.userId, organizationId: actor.organizationId, moduleKey: "hr", action: "REQUEST_POLICIES", entityType: "Employee", entityId: employeeId, description: `Asked for ${fresh.length} ${fresh.length === 1 ? "policy" : "policies"}.`, newValues: { policies: fresh.map((f) => f.policy.title), dueOn: due || null }, ...actor.audit });
  });
  if (!who.user?.isActive) return { ok: true, message: "Saved. They will see it once they have an active login." };
  const single = fresh.length === 1;
  await tell([who.user.id], { policyId: single ? fresh[0]!.policy.id : undefined, href: single ? undefined : "/announcements?view=policies", title: single ? `${askLabel(fresh[0]!.policy.mode)}: ${fresh[0]!.policy.title}` : `${fresh.length} policies to read`, message: [single ? nextStepLine(parseMode(fresh[0]!.policy.mode)) : "Open each one to see what it asks of you.", due ? `Please finish by ${formatDisplayDate(due)}.` : ""].filter(Boolean).join(" ") });
  return { ok: true, message: "They have been asked." };
}
