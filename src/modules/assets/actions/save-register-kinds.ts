"use server";

import { revalidatePath } from "next/cache";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { lockAdvisoryXact } from "@/src/lib/db-concurrency";
import { requireAssetActor } from "@/src/modules/assets/authz/get-asset-access";
import { getRegisterKinds, kindRights } from "@/src/modules/assets/data/get-register-kinds";
import { COUNT_COLUMN, COUNT_KINDS, type CountKind } from "@/src/modules/assets/lib/count-due";
import { groupFor } from "@/src/modules/assets/lib/asset-fields";
import { parseRegisterKinds, planKinds, type KindNode } from "@/src/modules/assets/lib/register-kinds";
import { stockRegisterOf } from "@/src/modules/inventory/lib/stock-registers";
import { addStarterCategories } from "@/src/modules/inventory/services/add-starter-categories";

export type SaveRegisterKindsResult = { ok: boolean; message: string };

const DENIED = "Only someone who can set up registers may change what belongs to them.";
const CHANGED = "Someone else changed what belongs to this register. Close this and open it again to see their change.";

class Refused extends Error {}

function refresh() {
  for (const path of ["/assets/access", "/assets/setup", "/assets", "/assets/count"]) revalidatePath(path);
  revalidatePath("/assets/inventory", "layout");
}

async function actor() {
  const auth = await requireAssetActor("configure_categories");
  if (!auth.ok) return auth;
  const rights = kindRights(auth.access);
  if (!rights.equipment) return { ok: false as const, message: DENIED };
  return { ok: true as const, access: auth.access, rights, organizationId: auth.access.organizationId, userId: auth.access.capabilities.userId };
}

const select = { id: true, name: true, parentId: true, managementGroupId: true, isActive: true } as const;
type Row = KindNode & { name: string; isActive: boolean };

/** Puts kinds of equipment and supplies in one register, or takes them out. No asset or stock item is changed. */
export async function saveRegisterKinds(raw: string): Promise<SaveRegisterKindsResult> {
  const auth = await actor();
  if (!auth.ok) return { ok: false, message: auth.message };
  const input = parseRegisterKinds(raw);
  if (!input) return { ok: false, message: "Those choices couldn't be read. Refresh the page and try again." };
  const { organizationId, userId } = auth;
  const changesSupplies = input.supplies.add.length + input.supplies.remove.length + input.supplies.styles.length > 0;
  if (changesSupplies && !auth.rights.supplies) return { ok: false, message: "You can't change kinds of supplies. Ask someone who sets up stock." };
  const metadata = await getAuditRequestMetadata();

  try {
    const message = await prisma.$transaction(async (tx) => {
      await lockAdvisoryXact(tx, "asset-register-kinds", organizationId);
      const register = await tx.assetManagementGroup.findFirst({ where: { id: input.registerId, organizationId, isActive: true }, select: { id: true, name: true, countSelfServeMonths: true, countSuppliesMonths: true, checkEquipmentMonths: true } });
      if (!register) throw new Refused("We couldn't find this register. It may have been switched off. Refresh the page.");
      const [equipment, supplies] = await Promise.all([
        tx.assetCategoryDefinition.findMany({ where: { organizationId }, select: { ...select, code: true, legacyCategory: true, sortOrder: true } }),
        tx.inventoryCategory.findMany({ where: { organizationId }, select: { ...select, issueStyle: true } }),
      ]);
      const checked = <T extends Row>(rows: T[], registerOf: (id: string) => string | null, change: { add: string[]; remove: string[] }) => {
        const nodes = rows.map((row) => ({ ...row, registerId: registerOf(row.id) }));
        for (const id of [...change.add, ...change.remove]) {
          const node = nodes.find((one) => one.id === id);
          if (!node?.isActive) throw new Refused("A kind you chose is no longer in use. Refresh the page and choose again.");
          if (node.registerId !== (input.seen[id] ?? null)) throw new Refused(CHANGED);
        }
        return { nodes, plan: planKinds(register.id, nodes, change.add, change.remove) };
      };
      const assets = checked(equipment, (id) => groupFor(id, equipment), input.equipment);
      const stock = checked(supplies, (id) => stockRegisterOf(id, supplies), input.supplies);
      const styles = input.supplies.styles.filter((row) => supplies.find((one) => one.id === row.id)?.issueStyle !== row.style);
      if (styles.some((row) => !supplies.some((one) => one.id === row.id && one.isActive))) throw new Refused("A kind you chose is no longer in use. Refresh the page and choose again.");

      for (const change of assets.plan) await tx.assetCategoryDefinition.update({ where: { id: change.id }, data: { managementGroupId: change.to } });
      for (const change of stock.plan) await tx.inventoryCategory.update({ where: { id: change.id }, data: { managementGroupId: change.to } });
      for (const row of styles) await tx.inventoryCategory.update({ where: { id: row.id }, data: { issueStyle: row.style } });
      const every = Object.fromEntries(COUNT_KINDS.flatMap((kind) => (input.every[kind] === undefined || input.every[kind] === register[COUNT_COLUMN[kind]] ? [] : [[COUNT_COLUMN[kind], input.every[kind]]])));
      const timed = Object.keys(every).length > 0;
      if (timed) await tx.assetManagementGroup.update({ where: { id: register.id }, data: every });
      if (!timed && assets.plan.length + stock.plan.length + styles.length === 0) return "Nothing changed.";

      const was = (rows: Row[], id: string) => rows.find((row) => row.id === id);
      await tx.auditEvent.create({
        data: {
          userId, organizationId, moduleKey: "assets", action: "ASSET_REGISTER_KINDS_CHANGED", entityType: "AssetManagementGroup", entityId: register.id,
          description: `Changed what belongs to the ${register.name} register.`,
          oldValues: {
            equipment: assets.plan.map((c) => ({ id: c.id, name: was(equipment, c.id)?.name ?? "", registerId: was(equipment, c.id)?.managementGroupId ?? null })),
            supplies: stock.plan.map((c) => ({ id: c.id, name: was(supplies, c.id)?.name ?? "", registerId: was(supplies, c.id)?.managementGroupId ?? null })),
            givenOut: styles.map((row) => ({ id: row.id, style: supplies.find((one) => one.id === row.id)?.issueStyle ?? null })),
            every: Object.fromEntries(Object.keys(every).map((column) => [column, register[column as (typeof COUNT_COLUMN)[CountKind]]])),
          } as Prisma.InputJsonValue,
          newValues: { equipment: assets.plan, supplies: stock.plan, givenOut: styles, every } as unknown as Prisma.InputJsonValue,
          ...metadata,
        },
      });
      return `Saved what belongs to ${register.name}.`;
    });
    refresh();
    return { ok: true, message };
  } catch (error) {
    if (error instanceof Refused) return { ok: false, message: error.message };
    throw error;
  }
}

/** Fills the gaps the page offered. Worked out again here, so a kind someone has since placed is left alone. */
export async function applyRegisterSuggestions(keys: string[]): Promise<SaveRegisterKindsResult> {
  const auth = await actor();
  if (!auth.ok) return { ok: false, message: auth.message };
  if (!Array.isArray(keys) || keys.length === 0 || keys.length > 50) return { ok: false, message: "Choose at least one suggestion." };
  const { organizationId, userId } = auth;
  const metadata = await getAuditRequestMetadata();
  const chosen = (await getRegisterKinds(auth.access)).suggestions.filter((one) => keys.includes(one.key));
  if (chosen.length === 0) return { ok: true, message: "These were already done." };
  await prisma.$transaction(async (tx) => {
    await lockAdvisoryXact(tx, "asset-register-kinds", organizationId);
    for (const one of chosen) {
      if (one.type === "equipment") {
        await tx.assetCategoryDefinition.updateMany({ where: { organizationId, id: { in: one.ids }, managementGroupId: null }, data: { managementGroupId: one.registerId } });
      } else {
        await tx.inventoryCategory.updateMany({ where: { organizationId, id: { in: one.ids }, managementGroupId: null }, data: { managementGroupId: one.registerId } });
        await addStarterCategories(tx, organizationId, { only: one.missing, managementGroupId: one.registerId, issueStyle: "SELF_SERVE" });
      }
      await tx.auditEvent.create({
        data: {
          userId, organizationId, moduleKey: "assets", action: "ASSET_REGISTER_KINDS_CHANGED", entityType: "AssetManagementGroup", entityId: one.registerId,
          description: `Used the suggestion for the ${one.registerName} register: ${one.names.join(", ")}.`,
          newValues: { type: one.type, names: one.names, ids: one.ids },
          ...metadata,
        },
      });
    }
  });
  refresh();
  return { ok: true, message: "Done. Your assets and stock items were not changed." };
}
