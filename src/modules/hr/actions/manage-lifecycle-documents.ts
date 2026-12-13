"use server";

import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getAssetReach } from "@/src/modules/hr/data/get-asset-reach";
import { isDocumentKind } from "@/src/modules/hr/lib/lifecycle-documents";
import { cancelDocument, issueDocument, type IssueResult } from "@/src/modules/hr/services/lifecycle-documents";

const id = (value: unknown) => (typeof value === "string" ? value.slice(0, 60) : "");

export async function issueLifecycleDocument(employeeId: string, kind: string): Promise<IssueResult> {
  const gate = await requireActor("people.manage");
  if (!gate.ok) return { ok: false, message: gate.message };
  if (!isDocumentKind(kind)) return { ok: false, message: "Choose a document." };
  const actor = { userId: gate.actor.userId, employeeId: gate.actor.employeeId, organizationId: await requireSessionOrganizationId(), audit: await getAuditRequestMetadata() };
  const result = await issueDocument(actor, { employeeId: id(employeeId), kind }, await getAssetReach());
  if (result.ok) revalidatePath("/people/employees/[id]/lifecycle", "page");
  return result;
}

export async function cancelLifecycleDocument(documentId: string, reason: string): Promise<{ ok: boolean; message: string }> {
  const gate = await requireActor("people.manage");
  if (!gate.ok) return { ok: false, message: gate.message };
  const actor = { userId: gate.actor.userId, employeeId: gate.actor.employeeId, organizationId: await requireSessionOrganizationId(), audit: await getAuditRequestMetadata() };
  const result = await cancelDocument(actor, { id: id(documentId), reason: typeof reason === "string" ? reason.slice(0, 500) : "" });
  if (result.ok) revalidatePath("/people/employees/[id]/lifecycle", "page");
  return result;
}
