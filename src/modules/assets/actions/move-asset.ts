"use server";

import { revalidatePath } from "next/cache";

import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { todayIsoDate } from "@/src/lib/today";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import type { MaintenanceFormState } from "@/src/modules/assets/actions/manage-maintenance";
import { requireAssetActor } from "@/src/modules/assets/authz/get-asset-access";
import { moveAsset } from "@/src/modules/assets/services/move-asset";

export async function moveAssetTo(_previous: MaintenanceFormState, formData: FormData): Promise<MaintenanceFormState> {
  if (!(await isFeatureEnabled("assets"))) return { status: "error", message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  const actor = await requireAssetActor("edit");
  if (!actor.ok) return { status: "error", message: actor.message };
  const locationId = String(formData.get("locationId") ?? "");
  if (!locationId) return { status: "error", message: "Choose where it is going." };
  const result = await moveAsset({
    organizationId: actor.access.organizationId,
    actorUserId: actor.actor.userId,
    access: actor.access,
    assetId: String(formData.get("assetId") ?? ""),
    locationId,
    on: new Date(`${todayIsoDate()}T00:00:00.000Z`),
    audit: await getAuditRequestMetadata(formData),
  });
  if (result.ok) revalidatePath("/assets", "layout");
  return { status: result.ok ? "success" : "error", message: result.message };
}
