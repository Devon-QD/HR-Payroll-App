"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { requireAssetActor } from "@/src/modules/assets/authz/get-asset-access";
import { getDefaultOrganizationId } from "@/src/modules/assets/data/get-assets";
import { setAsideRefusal, STARTER_CASE_STATUSES } from "@/src/modules/assets/lib/set-aside";

export type SetAsideState = { status: "idle" | "success" | "error"; message: string };

const NOT_FOUND = "We couldn't find this asset. It may have been deleted — refresh the page.";
const who = (e: { firstName: string; lastName: string; preferredName: string | null }) => `${e.preferredName?.trim() || e.firstName} ${e.lastName}`.trim();

async function gate() {
  if (!(await isFeatureEnabled("assets"))) return { ok: false as const, message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  const actor = await requireAssetActor("assign");
  if (!actor.ok) return { ok: false as const, message: actor.message };
  const organizationId = await getDefaultOrganizationId();
  if (!organizationId) return { ok: false as const, message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  return { ...actor, ok: true as const, organizationId };
}

function refresh(assetId: string, employeeId: string | null) {
  revalidatePath(`/assets/${assetId}`);
  revalidatePath("/assets");
  if (employeeId) revalidatePath(`/people/employees/${employeeId}/lifecycle`);
}

/** Keep an available asset for someone joining (an open joining case). */
export async function setAsideAsset(_prev: SetAsideState, formData: FormData): Promise<SetAsideState> {
  const g = await gate();
  if (!g.ok) return { status: "error", message: g.message };
  const assetId = String(formData.get("assetId") ?? "");
  const employeeId = String(formData.get("employeeId") ?? "");
  if (!employeeId) return { status: "error", message: "Choose who it is for." };

  const asset = await prisma.asset.findFirst({
    where: { AND: [{ id: assetId, organizationId: g.organizationId, archivedAt: null }, g.access.where("assign")] },
    select: { id: true, assetNumber: true, status: true, parentAssetId: true, setAsideForEmployeeId: true },
  });
  if (!asset) return { status: "error", message: NOT_FOUND };
  const refusal = setAsideRefusal(asset, employeeId);
  if (refusal) return { status: "error", message: refusal };
  const starter = await prisma.employee.findFirst({
    where: { id: employeeId, organizationId: g.organizationId, onboardingCases: { some: { status: { in: [...STARTER_CASE_STATUSES] } } } },
    select: { id: true, firstName: true, lastName: true, preferredName: true },
  });
  if (!starter) return { status: "error", message: "Choose someone who is joining (an open joining case)." };

  const audit = await getAuditRequestMetadata(formData);
  const done = await prisma.$transaction(async (tx) => {
    // Claim it only while it is still available and kept for nobody.
    const claimed = await tx.asset.updateMany({
      where: { id: asset.id, status: "AVAILABLE", setAsideForEmployeeId: null },
      data: { setAsideForEmployeeId: starter.id, setAsideAt: new Date(), setAsideByUserId: g.actor.userId },
    });
    if (claimed.count !== 1) return false;
    await tx.auditEvent.create({
      data: {
        userId: g.actor.userId,
        organizationId: g.organizationId,
        moduleKey: "assets",
        action: "ASSET_SET_ASIDE",
        entityType: "Asset",
        entityId: asset.id,
        description: `Set ${asset.assetNumber} aside for ${who(starter)}.`,
        newValues: { setAsideForEmployeeId: starter.id },
        ...audit,
      },
    });
    return true;
  });
  if (!done) return { status: "error", message: "It changed while you were looking. Reload and try again." };
  refresh(asset.id, starter.id);
  return { status: "success", message: `${asset.assetNumber} is set aside for ${who(starter)}.` };
}

/** Stop keeping an asset for someone. */
export async function stopSettingAside(_prev: SetAsideState, formData: FormData): Promise<SetAsideState> {
  const g = await gate();
  if (!g.ok) return { status: "error", message: g.message };
  const assetId = String(formData.get("assetId") ?? "");
  const asset = await prisma.asset.findFirst({
    where: { AND: [{ id: assetId, organizationId: g.organizationId }, g.access.where("assign")] },
    select: { id: true, assetNumber: true, setAsideForEmployeeId: true, setAsideFor: { select: { firstName: true, lastName: true, preferredName: true } } },
  });
  if (!asset) return { status: "error", message: NOT_FOUND };
  if (!asset.setAsideForEmployeeId) return { status: "success", message: "It is not set aside." };
  const audit = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.asset.update({ where: { id: asset.id }, data: { setAsideForEmployeeId: null, setAsideAt: null, setAsideByUserId: null } });
    await tx.auditEvent.create({
      data: {
        userId: g.actor.userId,
        organizationId: g.organizationId,
        moduleKey: "assets",
        action: "ASSET_SET_ASIDE_ENDED",
        entityType: "Asset",
        entityId: asset.id,
        description: `${asset.assetNumber} is no longer set aside${asset.setAsideFor ? ` for ${who(asset.setAsideFor)}` : ""}.`,
        oldValues: { setAsideForEmployeeId: asset.setAsideForEmployeeId },
        ...audit,
      },
    });
  });
  refresh(asset.id, asset.setAsideForEmployeeId);
  return { status: "success", message: `${asset.assetNumber} is no longer set aside.` };
}
