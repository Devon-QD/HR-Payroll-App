"use server";

import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { assertSession } from "@/src/modules/auth/lib/assert-session";
import { getUserCapabilities, requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import type { PlanInput, ReviewInput } from "@/src/modules/hr/lib/probation-plan";
import type { TaskResult } from "@/src/modules/hr/services/lifecycle-tasks";
import { completeReview, reopenReview, saveProbationPlan } from "@/src/modules/hr/services/probation-plans";

const text = (value: unknown, max = 500) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const HR = ["contracts.manage", "people.manage"] as const;

async function hrActor() {
  const gate = await requireActor(...HR);
  if (!gate.ok) return gate;
  return { ok: true as const, actor: { userId: gate.actor.userId, employeeId: gate.actor.employeeId, organizationId: await requireSessionOrganizationId(), audit: await getAuditRequestMetadata() } };
}

function refresh() {
  revalidatePath("/people/employees/[id]/contracts/[contractId]", "layout");
  revalidatePath("/people/employees/[id]/lifecycle", "page");
  revalidatePath("/me/probation-reviews/[reviewId]", "page");
  revalidatePath("/notifications");
}

export async function savePlan(input: PlanInput & { contractId: string; seen: string | null }): Promise<TaskResult> {
  const gate = await hrActor();
  if (!gate.ok) return { ok: false, message: gate.message };
  const result = await saveProbationPlan(gate.actor, {
    contractId: text(input?.contractId, 60), seen: input.seen ? text(input.seen, 40) : null, startsOn: text(input.startsOn, 10), reviewerUserId: text(input.reviewerUserId, 60), secondPerson: input.secondPerson === true, notes: text(input.notes, 2000),
    objectives: [...new Set((Array.isArray(input.objectives) ? input.objectives : []).map((o) => text(o, 300)).filter(Boolean))],
    reviews: (Array.isArray(input.reviews) ? input.reviews : []).slice(0, 30).map((r) => ({ id: r?.id ? text(r.id, 60) : null, label: text(r?.label, 120), dueOn: text(r?.dueOn, 10), needsAppraisal: r?.needsAppraisal === true })),
  });
  if (result.ok) refresh();
  return result;
}

/** The reviewer needs no HR permission: the service checks that they are the one named. */
export async function saveReview(input: ReviewInput & { reviewId: string }): Promise<TaskResult> {
  await assertSession();
  const who = await getUserCapabilities();
  if (!who) return { ok: false, message: "Sign in again." };
  const result = await completeReview(
    { userId: who.userId, employeeId: who.employeeId, organizationId: await requireSessionOrganizationId(), audit: await getAuditRequestMetadata(), isHr: who.canAny(...HR) },
    {
      reviewId: text(input?.reviewId, 60), result: text(input?.result, 20), comments: text(input?.comments, 4000), recommendation: text(input?.recommendation, 20), reference: text(input?.reference, 200), appraisalId: text(input?.appraisalId, 60),
      objectives: (Array.isArray(input?.objectives) ? input.objectives : []).slice(0, 30).map((o) => ({ text: text(o?.text, 300), result: text(o?.result, 20) })),
    },
  );
  if (result.ok) refresh();
  return result;
}

export async function reopenProbationReview(input: { reviewId: string; reason: string }): Promise<TaskResult> {
  const gate = await hrActor();
  if (!gate.ok) return { ok: false, message: gate.message };
  const result = await reopenReview(gate.actor, { reviewId: text(input?.reviewId, 60), reason: text(input?.reason) });
  if (result.ok) refresh();
  return result;
}
