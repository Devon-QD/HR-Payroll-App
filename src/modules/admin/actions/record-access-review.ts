"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { ACCESS_REVIEW_AUDIT_ACTION, getAccessReview } from "@/src/modules/admin/data/get-access-review";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export type AccessReviewFormState = { status: "idle" | "success" | "error"; message: string };

/** Record that the access list was reviewed (one audit event with the counts). */
export async function recordAccessReview(
  _previous: AccessReviewFormState,
  formData: FormData,
): Promise<AccessReviewFormState> {
  const session = await requireActor("identity.role.manage");
  if (!session.ok) return { status: "error", message: session.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };

  const note = (typeof formData.get("note") === "string" ? String(formData.get("note")) : "").trim().slice(0, 1000) || null;
  const review = await getAccessReview(organizationId);
  const flagged = review.rows.filter((row) => row.flags.length > 0);
  if (flagged.length > 0 && !note) {
    return {
      status: "error",
      message: `${flagged.length} account${flagged.length === 1 ? " is" : "s are"} flagged. Fix them, or note why they're fine, before recording the review.`,
    };
  }

  const metadata = await getAuditRequestMetadata(formData);
  await recordAuditEvent(prisma, {
    userId: session.actor.userId,
    organizationId,
    moduleKey: "administration",
    action: ACCESS_REVIEW_AUDIT_ACTION,
    entityType: "Organization",
    entityId: organizationId,
    description: `Access review recorded: ${review.rows.length} active accounts, ${review.rows.filter((row) => row.privileged).length} privileged, ${flagged.length} flagged.`,
    newValues: {
      accounts: review.rows.length,
      privileged: review.rows.filter((row) => row.privileged).length,
      flagged: flagged.map((row) => ({ userId: row.id, flags: row.flags })),
      note,
    },
    ...metadata,
  });
  revalidatePath("/administration/access/review");
  revalidatePath("/");
  return { status: "success", message: "Access review recorded. The next one is due in 90 days." };
}
