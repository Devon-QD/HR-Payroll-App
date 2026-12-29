"use server";

import { revalidatePath } from "next/cache";

import type { AssetCondition } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import type { AssetAccess } from "@/src/modules/assets/authz/asset-access";
import { requireAssetActor } from "@/src/modules/assets/authz/get-asset-access";
import { getDepartmentOptions } from "@/src/modules/assets/data/get-departments";
import { getLocationOptions } from "@/src/modules/assets/data/get-locations";
import { ASSET_CONDITIONS, labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { noteAssetMove } from "@/src/modules/assets/lib/asset-place";
import { MAX_CHANGE, planChanges, type ChangeAsset, type ChangeOptions } from "@/src/modules/assets/lib/change-many";

export type ChangeManyState = { status: "idle" | "error" | "success"; message?: string };

const fail = (message: string): ChangeManyState => ({ status: "error", message });
const cleanIds = (values: readonly unknown[]) => [...new Set(values.map(String).filter((id) => /^[a-z0-9]{10,40}$/.test(id)))];
const DISPOSED = ["RETIRED", "LOST", "STOLEN"] as const;

async function readAssets(access: AssetAccess, ids: string[], db: Pick<typeof prisma, "asset"> = prisma) {
  const rows = await db.asset.findMany({
    where: { AND: [{ id: { in: ids }, organizationId: access.organizationId, archivedAt: null, status: { notIn: [...DISPOSED] } }, access.where("edit")] },
    orderBy: { assetNumber: "asc" },
    select: {
      id: true,
      assetNumber: true,
      manufacturer: true,
      modelName: true,
      category: true,
      categoryDefinitionId: true,
      condition: true,
      status: true,
      updatedAt: true,
      locationId: true,
      location: { select: { name: true } },
      responsibleDepartmentId: true,
      responsibleDepartment: { select: { name: true } },
      assignedEmployee: { select: { firstName: true, lastName: true } },
      assignments: { where: { returnedAt: null }, orderBy: { assignedAt: "desc" }, take: 1, select: { location: { select: { name: true } } } },
    },
  });
  const assets = rows.map((row): ChangeAsset => ({
    id: row.id,
    label: [[row.manufacturer, row.modelName].filter(Boolean).join(" "), row.assetNumber].filter(Boolean).join(" · "),
    updatedAt: row.updatedAt.toISOString(),
    locationId: row.locationId,
    place: row.location?.name ?? null,
    departmentId: row.responsibleDepartmentId,
    department: row.responsibleDepartment?.name ?? null,
    condition: row.condition,
    heldBy: row.assignedEmployee ? `${row.assignedEmployee.firstName} ${row.assignedEmployee.lastName}`.trim() : row.status === "ASSIGNED" ? (row.assignments[0]?.location?.name ?? "an office") : null,
  }));
  return { rows, assets };
}

const loadNames = async (organizationId: string) => {
  const [places, departments] = await Promise.all([getLocationOptions(organizationId), getDepartmentOptions(organizationId)]);
  return { places: places.map((p) => ({ id: p.id, label: p.name })), departments: departments.map((d) => ({ id: d.id, label: d.label })) };
};

/** What the window offers for the picked assets, and how each one is now. */
export async function loadChangeOptions(rawIds: string[]): Promise<{ ok: true; options: ChangeOptions } | { ok: false; message: string }> {
  const actor = await requireAssetActor("edit");
  if (!actor.ok) return actor;
  const ids = cleanIds(Array.isArray(rawIds) ? rawIds : []);
  if (ids.length === 0) return { ok: false, message: "Tick at least one asset." };
  if (ids.length > MAX_CHANGE) return { ok: false, message: `Change at most ${MAX_CHANGE} assets at a time.` };
  const [{ assets }, names] = await Promise.all([readAssets(actor.access, ids), loadNames(actor.access.organizationId)]);
  if (assets.length === 0) return { ok: false, message: "None of these can be changed. They are no longer used, or you don't have access." };
  return { ok: true, options: { assets, skipped: ids.length - assets.length, ...names, conditions: ASSET_CONDITIONS.map((id) => ({ id, label: labelAssetEnum(id) })) } };
}

/** Saves what the preview showed: all of it, or nothing. */
export async function changeMany(_previous: ChangeManyState, formData: FormData): Promise<ChangeManyState> {
  const actor = await requireAssetActor("edit");
  if (!actor.ok) return fail(actor.message);
  const { access } = actor;
  // "id@when it was last changed", as the preview showed it.
  const seen = new Map(formData.getAll("asset").map((value) => String(value).split("@") as [string, string]));
  const ids = cleanIds([...seen.keys()]);
  if (ids.length === 0 || ids.length > MAX_CHANGE) return fail("Close this window, tick the assets and try again.");
  const text = (key: string) => String(formData.get(key) ?? "").trim();
  const choice = { locationId: text("locationId"), departmentId: text("departmentId"), condition: text("condition") };
  if (choice.condition && !(ASSET_CONDITIONS as readonly string[]).includes(choice.condition)) return fail("Choose a condition from the list.");
  const names = await loadNames(access.organizationId);
  if (choice.locationId && !names.places.some((p) => p.id === choice.locationId)) return fail("Choose a place from the list.");
  if (choice.departmentId && !names.departments.some((d) => d.id === choice.departmentId)) return fail("Choose a department from the list.");
  const audit = await getAuditRequestMetadata(formData);

  class Stop extends Error {}
  try {
    const changed = await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "assets"."assets" WHERE "id" = ANY(${ids}) ORDER BY "id" FOR UPDATE`;
        const { rows, assets } = await readAssets(access, ids, tx);
        if (assets.length !== ids.length || assets.some((asset) => asset.updatedAt !== seen.get(asset.id))) {
          throw new Stop("Some of these were changed by someone else since you opened this. Nothing was saved. Close the window and try again.");
        }
        const plans = planChanges(assets, choice, names).filter((plan) => plan.changes.length > 0);
        if (plans.length === 0) throw new Stop("Nothing would change.");
        await noteAssetMove(tx, actor.actor.userId, "EDIT");
        for (const plan of plans) {
          const row = rows.find((r) => r.id === plan.id)!;
          // Edit access is needed where the asset is and where it goes.
          if (!access.canMove("edit", row, { ...row, ...plan.data })) throw new Stop(`Your asset access does not cover where ${row.assetNumber} would go. Nothing was saved.`);
          const { condition, ...place } = plan.data;
          await tx.asset.update({ where: { id: plan.id }, data: { ...place, ...(condition ? { condition: condition as AssetCondition } : {}) } });
          await tx.auditEvent.create({
            data: {
              userId: actor.actor.userId,
              organizationId: access.organizationId,
              moduleKey: "assets",
              action: "ASSET_UPDATED",
              entityType: "Asset",
              entityId: plan.id,
              description: `Changed ${plan.changes.map((c) => `${c.what.toLowerCase()} to ${c.to}`).join(", ")} on ${row.assetNumber}, with others.`,
              oldValues: { locationId: row.locationId, responsibleDepartmentId: row.responsibleDepartmentId, condition: row.condition },
              newValues: plan.data,
              ...audit,
            },
          });
        }
        return plans.length;
      },
      { timeout: 60_000, maxWait: 10_000 },
    );
    revalidatePath("/assets", "layout");
    return { status: "success", message: `${changed} ${changed === 1 ? "asset" : "assets"} changed.` };
  } catch (error) {
    if (error instanceof Stop) return fail(error.message);
    throw error;
  }
}
