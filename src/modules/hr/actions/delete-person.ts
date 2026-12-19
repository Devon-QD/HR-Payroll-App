"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { parsePersonDeleteReason } from "@/src/modules/hr/lib/person-delete-rules";
import { deletePerson as deletePersonRecord } from "@/src/modules/hr/services/delete-person";

export type DeletePersonFormState = {
  status: "idle" | "success" | "error";
  message: string;
};

/**
 * HR deletes a person added in error, from their record (people.manage).
 * Soft delete with a reason; see services/delete-person.ts for what changes.
 * On success it redirects to People (or Board members for a Board member).
 */
export async function deletePerson(
  _previous: DeletePersonFormState,
  formData: FormData,
): Promise<DeletePersonFormState> {
  const who = await requireActor("people.manage");
  if (!who.ok) return { status: "error", message: who.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };

  const employeeId = String(formData.get("employeeId") ?? "").trim();
  if (!employeeId) return { status: "error", message: "We couldn't find this person. Their record may have been deleted — refresh the page." };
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
  revalidatePath("/payroll/board");
  revalidatePath("/payroll");
  // Their record is gone now: leave it on the server, before the page
  // re-renders as "not found". redirect() throws, so nothing runs after it.
  redirect(board ? "/payroll/board" : "/people");
}
