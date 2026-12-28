"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireAssetActor } from "@/src/modules/assets/authz/get-asset-access";
import { effectiveGroupId } from "@/src/modules/assets/authz/asset-scope";
import { loadCategoryCatalogue } from "@/src/modules/assets/data/get-asset-categories";
import { effectiveFields, groupFor, legacyCategoryFor } from "@/src/modules/assets/lib/asset-fields";
import {
  followingCategories,
  MAX_MOVE,
  registerCategories,
  topKinds,
  type MoveOptions,
} from "@/src/modules/assets/lib/move-register";
import { moveAssetsToCategory, moveKindsToRegister, MoveRefusal } from "@/src/modules/assets/services/move-register";

export type MoveRegisterState = { status: "idle" | "error" | "success"; message?: string };

const fail = (message: string): MoveRegisterState => ({ status: "error", message });
const ID_PATTERN = /^[a-z0-9]{10,40}$/;
const cleanIds = (values: readonly unknown[]) => [...new Set(values.map(String).filter((id) => ID_PATTERN.test(id)))];

const ASSET_FACTS = {
  id: true,
  assetNumber: true,
  manufacturer: true,
  modelName: true,
  category: true,
  locationId: true,
  categoryDefinitionId: true,
  responsibleDepartmentId: true,
  attributes: true,
} as const;

/** What the window offers for the picked assets: only what this person may do. */
export async function loadMoveOptions(rawIds: string[]): Promise<{ ok: true; options: MoveOptions } | { ok: false; message: string }> {
  const actor = await requireAssetActor("edit");
  if (!actor.ok) return actor;
  const { access } = actor;
  const ids = cleanIds(Array.isArray(rawIds) ? rawIds : []);
  if (ids.length === 0) return { ok: false, message: "Tick at least one asset." };
  if (ids.length > MAX_MOVE) return { ok: false, message: `Move at most ${MAX_MOVE} assets at a time.` };

  const [assets, catalogue, groups] = await Promise.all([
    prisma.asset.findMany({
      where: { AND: [{ id: { in: ids }, organizationId: access.organizationId }, access.where("edit")] },
      select: ASSET_FACTS,
      orderBy: { assetNumber: "asc" },
    }),
    loadCategoryCatalogue(access.organizationId),
    prisma.assetManagementGroup.findMany({
      where: { organizationId: access.organizationId, isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }),
  ]);
  if (assets.length === 0) return { ok: false, message: "You don't have access to move these assets. Ask an administrator if you need it." };

  const { nodes } = catalogue;
  const groupName = new Map(groups.map((group) => [group.id, group.name]));
  const registerOf = assets.map((asset) => effectiveGroupId(asset, access.groups));
  const wholeKinds = access.canEverywhere("configure_categories") && assets.every((asset) => asset.categoryDefinitionId);

  let kinds: MoveOptions["kinds"] = null;
  if (wholeKinds) {
    kinds = [];
    for (const id of topKinds(assets.map((asset) => asset.categoryDefinitionId!), nodes)) {
      const follow = followingCategories(id, nodes);
      kinds.push({
        id,
        name: nodes.find((node) => node.id === id)?.name ?? "this kind",
        assetCount: await prisma.asset.count({
          where: { organizationId: access.organizationId, archivedAt: null, categoryDefinitionId: { in: follow } },
        }),
        also: nodes.filter((node) => node.isActive && node.id !== id && follow.includes(node.id)).map((node) => node.name),
      });
    }
  }

  const registers = groups.flatMap((group) => {
    const categories = registerCategories(group.id, nodes).filter((category) =>
      access.canInCategory("edit", { category: legacyCategoryFor(category.id, nodes), categoryDefinitionId: category.id }),
    );
    return wholeKinds || categories.length > 0 ? [{ ...group, categories }] : [];
  });

  return {
    ok: true,
    options: {
      assets: assets.map((asset, index) => ({
        id: asset.id,
        label: [[asset.manufacturer, asset.modelName].filter(Boolean).join(" "), asset.assetNumber].filter(Boolean).join(" · "),
        registerName: registerOf[index] ? (groupName.get(registerOf[index]!) ?? null) : null,
      })),
      skipped: ids.length - assets.length,
      kinds,
      registers,
      currentRegisterId: registerOf.every((id) => id === registerOf[0]) ? registerOf[0] : null,
    },
  };
}

/** Move the picked assets, or everything of their kind, to another register. */
export async function moveToRegister(_previous: MoveRegisterState, formData: FormData): Promise<MoveRegisterState> {
  const actor = await requireAssetActor("edit");
  if (!actor.ok) return fail(actor.message);
  const { access } = actor;
  const { organizationId } = access;
  const registerId = String(formData.get("registerId") ?? "");
  const scope = String(formData.get("scope") ?? "");
  const [catalogue, register] = await Promise.all([
    loadCategoryCatalogue(organizationId),
    prisma.assetManagementGroup.findFirst({ where: { id: registerId, organizationId, isActive: true }, select: { id: true, name: true } }),
  ]);
  if (!register) return fail("Choose the register to move to.");
  const { nodes } = catalogue;
  const by = { userId: actor.actor.userId, organizationId, audit: await getAuditRequestMetadata(formData) };

  try {
    if (scope === "kind") {
      // Same rule as Setup: a category decides who sees every asset in it.
      if (!access.canEverywhere("configure_categories")) return fail("You don't have access to move a whole kind. Move only the assets you picked.");
      const kindIds = topKinds(cleanIds(formData.getAll("kindId")).filter((id) => nodes.some((node) => node.id === id)), nodes);
      if (kindIds.length === 0) return fail("We couldn't find this kind of asset. Close this window and try again.");
      const moving = kindIds.filter((id) => groupFor(id, nodes) !== register.id);
      if (moving.length === 0) return fail(`Already in ${register.name}.`);
      await moveKindsToRegister(by, { categoryIds: moving, register, nodes });
      revalidatePath("/assets", "layout");
      const names = moving.map((id) => nodes.find((node) => node.id === id)?.name).join(" and ");
      return { status: "success", message: `${names} moved to ${register.name}.` };
    }

    if (scope !== "only") return fail("Choose what should move.");
    const ids = cleanIds(formData.getAll("assetId"));
    if (ids.length === 0) return fail("Tick at least one asset.");
    if (ids.length > MAX_MOVE) return fail(`Move at most ${MAX_MOVE} assets at a time.`);
    const categoryId = String(formData.get("categoryId") ?? "");
    if (!registerCategories(register.id, nodes).some((category) => category.id === categoryId)) {
      return fail(`Choose what kind of asset it is in ${register.name}.`);
    }
    const assets = await prisma.asset.findMany({
      where: { AND: [{ id: { in: ids }, organizationId }, access.where("edit")] },
      select: ASSET_FACTS,
    });
    const category = legacyCategoryFor(categoryId, nodes);
    // Rule 5: edit access is needed where the asset is and where it goes.
    const allowed = assets.length === ids.length && assets.every((asset) => access.canMove("edit", asset, { ...asset, category, categoryDefinitionId: categoryId }));
    if (!allowed) return fail(`You need Manage access to ${register.name} and to where ${ids.length === 1 ? "this asset is" : "these assets are"} now. Nothing was moved.`);
    const moving = assets.filter((asset) => asset.categoryDefinitionId !== categoryId);
    if (moving.length === 0) return fail(`Already in ${register.name}.`);
    await moveAssetsToCategory(by, { assets: moving, categoryId, category, registerName: register.name });
    revalidatePath("/assets", "layout");
    const required = effectiveFields(categoryId, nodes, catalogue.fields).filter((field) => field.required && field.fieldType !== "BOOLEAN");
    const blank = required.filter((field) =>
      moving.some((asset) => {
        const value = (asset.attributes as Record<string, unknown> | null)?.[field.key];
        return value === undefined || value === null || value === "";
      }),
    );
    return {
      status: "success",
      message:
        `${moving.length === 1 ? moving[0].assetNumber : `${moving.length} assets`} moved to ${register.name}.` +
        (blank.length > 0 ? ` Still to fill in with Edit asset: ${blank.map((field) => field.label).join(", ")}.` : ""),
    };
  } catch (error) {
    if (error instanceof MoveRefusal) return fail(error.message);
    throw error;
  }
}
