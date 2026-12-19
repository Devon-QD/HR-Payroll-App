"use server";

import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { requireAssetActor } from "@/src/modules/assets/authz/get-asset-access";
import { parseDeployRows } from "@/src/modules/assets/lib/deploy-rows";
import { assignAssetCustody } from "@/src/modules/assets/services/assign-asset";
import { refreshExits } from "@/src/modules/hr/services/refresh-exits";

export type DeployResult = { assetId: string; assetNumber: string | null; ok: boolean; message: string };
export type DeployState = { status: "idle" | "success" | "error"; message: string; results: DeployResult[] };

/**
 * Deploy: give several machines from the shelf to people or places in one
 * go. Each one goes through the same rules as assigning it on its own page;
 * one refused machine doesn't stop the others.
 */
export async function deployAssets(_prev: DeployState, formData: FormData): Promise<DeployState> {
  if (!(await isFeatureEnabled("assets"))) return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings.", results: [] };
  const actor = await requireAssetActor("assign");
  if (!actor.ok) return { status: "error", message: actor.message, results: [] };

  const parsed = parseDeployRows(formData);
  if (!parsed.ok) return { status: "error", message: parsed.message, results: [] };
  const { rows, assignedAt, notes } = parsed;

  const organizationId = actor.access.organizationId;
  const audit = await getAuditRequestMetadata(formData);
  const results: DeployResult[] = [];
  for (const row of rows) {
    const result = await assignAssetCustody({
      organizationId,
      access: actor.access,
      actorUserId: actor.actor.userId,
      assetId: row.assetId,
      assigneeKind: row.kind,
      employeeId: row.employeeId,
      locationId: row.locationId,
      notes,
      assignedAt,
      originalAssignedOn: null,
      originalAssignedPrecision: null,
      expectedReturnAt: null,
      previousReturnedAt: null,
      assignmentType: "",
      responsibleDepartmentId: row.departmentId,
      audit,
    });
    if (result.ok) {
      await refreshExits(organizationId, { assetId: row.assetId, employeeIds: [result.previousEmployeeId, row.employeeId] });
      revalidatePath(`/assets/${row.assetId}`);
      if (row.employeeId) revalidatePath(`/people/employees/${row.employeeId}/assets`);
      results.push({ assetId: row.assetId, assetNumber: result.assetNumber, ok: true, message: "Deployed." });
    } else {
      results.push({ assetId: row.assetId, assetNumber: null, ok: false, message: result.message });
    }
  }
  revalidatePath("/assets");
  revalidatePath("/assets/deploy");

  const done = results.filter((r) => r.ok).length;
  const refused = results.length - done;
  if (done === 0) return { status: "error", message: refused === 1 ? results[0].message : `None were deployed. ${results[0].message}`, results };
  return {
    status: "success",
    message: `${done} deployed${refused ? `; ${refused} not deployed (see the list)` : ""}.`,
    results,
  };
}
