"use server";

import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { parsePersonDeleteReason } from "@/src/modules/hr/lib/person-delete-rules";
import { deletePerson as deletePersonRecord } from "@/src/modules/hr/services/delete-person";

export type DeletePersonFormState = {
  status: "idle" | "success" | "error";
  message: string;
  /** Where to go after a successful delete (People or Board members). */
  redirectTo?: string;
};

/**
 * HR deletes a person added in error, from their record (people.manage).
 * Soft delete with a reason; see services/delete-person.ts for what changes.
 */
export async function deletePerson(
  _previous: DeletePersonFormState,
  formData: FormData,
): Promise<DeletePersonFormState> {
  const who = await requireActor("people.manage");
  if (!who.ok) return { status: "error", message: who.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "No organisation for this session." };

  const employeeId = String(formData.get("employeeId") ?? "").trim();
  if (!employeeId) return { status: "error", message: "Person not found." };
  const reason = parsePersonDeleteReason(formData.get("reason"));
  if (!reason) return { status: "error", message: "Say why this person is being deleted." };

  const result = await deletePersonRecord({
    employeeId,
    organizationId,
    reason,
    actor: {
      userId: who.actor.userId,
      employeeId: who.actor.employeeId,
      canManagePeople: who.actor.permissions.includes("people.manage"),
    },
    metadata: await getAuditRequestMetadata(formData),
  });
  if (!result.ok) return { status: "error", message: result.message };

  const board = result.workforceCategory === "BOARD";
  revalidatePath("/people");
  revalidatePath(`/people/employees/${employeeId}`);
  revalidatePath("/payroll/board");
  revalidatePath("/payroll");
  return {
    status: "success",
    // Board members are never shown a number.
    message: board ? `${result.displayName} deleted.` : `${result.displayName} (${result.employeeNumber}) deleted.`,
    redirectTo: board ? "/payroll/board" : "/people",
  };
}
