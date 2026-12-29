"use server";

import { revalidatePath } from "next/cache";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireAssetActor } from "@/src/modules/assets/authz/get-asset-access";
import { DETAIL_SELECT, detailValues } from "@/src/modules/assets/data/get-missing-details";
import { normalizeCost, normalizeHistoricalDate } from "@/src/modules/assets/lib/asset-certainty";
import { assetIdentifierConflictMessage } from "@/src/modules/assets/lib/asset-identifier-conflict";
import { noteAssetMove } from "@/src/modules/assets/lib/asset-place";
import { DETAIL_LABELS, isDetailKey, isMissing, type DetailKey } from "@/src/modules/assets/lib/must-have";
import { supplierIdFor } from "@/src/modules/inventory/services/supplier-link";

export type FillState = { status: "idle" | "success" | "error"; message: string; problems?: Record<string, string> };

class Refused extends Error {}

const asDate = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00.000Z`) : null);

/**
 * Fills blanks on many assets at once. Only a detail that is still missing is
 * written; anything recorded meanwhile is kept. Each asset is saved on its
 * own, so one wrong serial number does not lose the rest.
 */
export async function fillMissingDetails(_previous: FillState, formData: FormData): Promise<FillState> {
  const gate = await requireAssetActor("edit");
  if (!gate.ok) return { status: "error", message: gate.message };
  const { access } = gate;
  const { organizationId } = access;

  const typed = new Map<string, Map<DetailKey, string>>();
  for (const [name, raw] of formData.entries()) {
    const [mark, id, key] = name.split(":");
    if ((mark !== "v" && mark !== "u") || !id || !isDetailKey(key) || typeof raw !== "string") continue;
    const value = mark === "u" ? "UNKNOWN" : raw.trim().slice(0, 200);
    if (!value) continue;
    const own = typed.get(id) ?? new Map<DetailKey, string>();
    if (mark === "u" || !own.has(key)) own.set(key, value);
    typed.set(id, own);
  }
  if (typed.size === 0) return { status: "error", message: "Nothing was filled in yet." };
  if (typed.size > 100) return { status: "error", message: "Save up to 100 assets at a time." };

  const audit = await getAuditRequestMetadata(formData);
  const problems: Record<string, string> = {};
  let saved = 0;
  for (const [id, values] of typed) {
    try {
      const done = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "assets"."assets" WHERE "id" = ${id} FOR UPDATE`;
        const asset = await tx.asset.findFirst({ where: { AND: [{ id, organizationId, archivedAt: null }, access.where("edit")] }, select: DETAIL_SELECT });
        if (!asset) throw new Refused("You can no longer change this asset.");
        const now = detailValues(asset);
        const data: Prisma.AssetUncheckedUpdateInput = {};
        const filled: DetailKey[] = [];
        for (const [key, value] of values) {
          if (!isMissing(now, key)) continue;
          const unknown = value === "UNKNOWN";
          if (key === "purchaseCost") {
            if (!access.canOn("edit_financial", asset)) throw new Refused("You don't have access to enter what it cost.");
            const cost = normalizeCost(unknown ? null : value, unknown ? "UNKNOWN" : null);
            if (!cost.ok) throw new Refused(cost.message);
            data.purchaseCost = cost.value.cost;
            data.purchaseCostCertainty = cost.value.certainty;
          } else if (key === "purchaseDate" || key === "warranty") {
            const date = normalizeHistoricalDate(DETAIL_LABELS[key], unknown ? null : value, unknown ? "UNKNOWN" : null);
            if (!date.ok) throw new Refused(date.message);
            if (key === "purchaseDate") {
              data.purchaseDate = asDate(date.value.date);
              data.purchaseDatePrecision = date.value.precision;
            } else {
              data.warrantyEndsOn = asDate(date.value.date);
              data.warrantyEndsOnPrecision = date.value.precision;
            }
          } else if (key === "supplier") {
            data.supplierName = value;
            data.supplierId = await supplierIdFor(tx, organizationId, value);
          } else if (key === "department") {
            const department = await tx.department.findFirst({ where: { id: value, organizationId, isActive: true }, select: { id: true } });
            if (!department) throw new Refused("Choose an active department.");
            if (!access.canMove("edit", asset, { ...asset, responsibleDepartmentId: value })) throw new Refused("Your asset access does not cover that department.");
            data.responsibleDepartmentId = value;
          } else {
            data[key] = value;
          }
          filled.push(key);
        }
        if (filled.length === 0) return false;
        await noteAssetMove(tx, access.capabilities.userId, "EDIT");
        await tx.asset.update({ where: { id }, data });
        await tx.auditEvent.create({
          data: {
            userId: access.capabilities.userId,
            organizationId,
            moduleKey: "assets",
            action: "ASSET_UPDATED",
            entityType: "Asset",
            entityId: id,
            description: `Filled in ${filled.map((key) => DETAIL_LABELS[key].toLowerCase()).join(", ")} on ${asset.assetNumber}.`,
            newValues: Object.fromEntries(filled.map((key) => [key, values.get(key)!])),
            ...audit,
          },
        });
        return true;
      });
      if (done) saved += 1;
    } catch (error) {
      const message = error instanceof Refused ? error.message : assetIdentifierConflictMessage(error);
      if (!message) console.error("[assets] missing details failed:", error);
      problems[id] = message ?? "This one could not be saved. Try again.";
    }
  }
  if (saved > 0) {
    revalidatePath("/assets", "layout");
    revalidatePath("/reports/assets", "layout");
  }
  const count = Object.keys(problems).length;
  const saidSaved = `${saved} ${saved === 1 ? "asset" : "assets"} updated.`;
  if (count > 0) return { status: "error", message: `${saved > 0 ? `${saidSaved} ` : ""}${count} need${count === 1 ? "s" : ""} a look.`, problems };
  return { status: "success", message: saved > 0 ? saidSaved : "These were already filled in." };
}
