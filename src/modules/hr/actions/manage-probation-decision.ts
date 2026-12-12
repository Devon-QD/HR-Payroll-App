"use server";

import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import type { ProbationAuthorityInput } from "@/src/modules/hr/lib/probation-decision";
import {
  recordProbationDecision,
  updateProbationAuthority,
  withdrawProbationDecision,
  type ProbationActor,
  type ProbationResult,
} from "@/src/modules/hr/services/probation-decisions";
import { getRegistryViewer, hasWorkspaceAccess } from "@/src/modules/registry/data/registry-access";

export type ProbationFormState = {
  status: "idle" | "success" | "error";
  message: string;
  fieldErrors?: Record<string, string>;
};

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function authority(formData: FormData): ProbationAuthorityInput {
  return {
    authorityType: text(formData, "authorityType"),
    authorityNumber: text(formData, "authorityNumber"),
    authorityDate: text(formData, "authorityDate"),
    registryRecordId: text(formData, "registryRecordId"),
  };
}

/** The same people who may close or amend a contract. */
async function run(
  formData: FormData,
  task: (actor: ProbationActor) => Promise<ProbationResult>,
): Promise<ProbationFormState> {
  const actor = await requireActor("contracts.manage", "people.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  try {
    const viewer = await getRegistryViewer();
    const result = await task({
      userId: actor.actor.userId,
      organizationId: await requireSessionOrganizationId(),
      audit: await getAuditRequestMetadata(formData),
      registry: viewer?.settings.enabled && hasWorkspaceAccess(viewer) ? viewer : null,
    });
    if (!result.ok) return { status: "error", message: result.message, fieldErrors: result.fieldErrors };
    revalidatePath("/");
    revalidatePath("/contracts");
    revalidatePath("/notifications");
    revalidatePath(`/people/employees/${result.employeeId}`, "layout");
    return { status: "success", message: result.message };
  } catch (error) {
    console.error("Probation decision failed:", error);
    return { status: "error", message: "The decision could not be saved." };
  }
}

export async function recordProbationDecisionAction(
  _previous: ProbationFormState,
  formData: FormData,
): Promise<ProbationFormState> {
  return run(formData, (actor) =>
    recordProbationDecision(actor, {
      contractId: text(formData, "contractId"),
      contractUpdatedAt: text(formData, "updatedAt"),
      outcome: text(formData, "outcome"),
      newProbationEndDate: text(formData, "newProbationEndDate"),
      lastWorkingDay: text(formData, "lastWorkingDay"),
      reason: text(formData, "reason"),
      ...authority(formData),
    }),
  );
}

export async function updateProbationAuthorityAction(
  _previous: ProbationFormState,
  formData: FormData,
): Promise<ProbationFormState> {
  return run(formData, (actor) =>
    updateProbationAuthority(actor, { decisionId: text(formData, "decisionId"), ...authority(formData) }),
  );
}

export async function withdrawProbationDecisionAction(
  _previous: ProbationFormState,
  formData: FormData,
): Promise<ProbationFormState> {
  return run(formData, (actor) =>
    withdrawProbationDecision(actor, {
      decisionId: text(formData, "decisionId"),
      reason: text(formData, "voidReason"),
    }),
  );
}
