"use server";

import { revalidatePath } from "next/cache";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { requireAssetActor } from "@/src/modules/assets/authz/get-asset-access";
import { loadKeptApart, NAMES_KEPT_APART_SETTING_CODE } from "@/src/modules/assets/data/get-name-groups";
import { tidyName } from "@/src/modules/assets/lib/model-names";

export type TidyNamesState = { status: "idle" | "error" | "success"; message: string };

const PATH = "/assets/setup/names";
const fail = (message: string): TidyNamesState => ({ status: "error", message });

function values(formData: FormData, key: string): string[] {
  return [...new Set(formData.getAll(key).filter((v): v is string => typeof v === "string" && v.length > 0))];
}

/**
 * Renaming touches every machine of a name, so it is for someone who may
 * edit the whole register.
 */
async function wholeRegisterEditor() {
  const actor = await requireAssetActor("edit");
  if (!actor.ok) return actor;
  if (!actor.access.canEverywhere("edit")) {
    return { ok: false as const, message: "Only someone who may edit every asset can tidy names." };
  }
  return actor;
}

/**
 * One spelling for the ticked spellings of a make or model: every asset
 * (archived too) and every toner or stock fit written with them takes the
 * spelling kept. Each asset's change is in its history.
 */
export async function applyNameSpelling(_previous: TidyNamesState, formData: FormData): Promise<TidyNamesState> {
  const actor = await wholeRegisterEditor();
  if (!actor.ok) return fail(actor.message);
  const organizationId = actor.access.organizationId;

  const field = formData.get("field") === "manufacturer" ? "manufacturer" : formData.get("field") === "modelName" ? "modelName" : null;
  if (!field) return fail("Something went wrong with this group. Refresh the page and try again.");
  const typed = tidyName(String(formData.get("customSpelling") ?? ""));
  const keep = typed ?? tidyName(String(formData.get("keep") ?? ""));
  if (!keep) return fail("Choose the spelling to keep.");
  if (keep.length > 200) return fail("Keep the name under 200 characters.");
  const change = values(formData, "change").filter((v) => v !== keep);
  if (change.length === 0) return fail("Tick at least one spelling to change.");
  // A model is renamed only under its own make.
  let makes: (string | null)[] = [];
  if (field === "modelName") {
    try {
      const parsed: unknown = JSON.parse(String(formData.get("makes") ?? "[]"));
      makes = Array.isArray(parsed) ? parsed.filter((m): m is string | null => m === null || typeof m === "string") : [];
    } catch {
      makes = [];
    }
    if (makes.length === 0) return fail("Something went wrong with this group. Refresh the page and try again.");
  }
  const underMake: Prisma.AssetWhereInput =
    field === "modelName"
      ? { OR: [{ manufacturer: { in: makes.filter((m): m is string => m !== null) } }, ...(makes.includes(null) ? [{ manufacturer: null }] : [])] }
      : {};

  const audit = await getAuditRequestMetadata(formData);
  const done = await prisma.$transaction(async (tx) => {
    const assets = await tx.asset.findMany({
      where: { organizationId, [field]: { in: change }, ...underMake },
      select: { id: true, assetNumber: true, manufacturer: true, modelName: true },
    });
    if (assets.length === 0) return 0;
    await tx.asset.updateMany({ where: { id: { in: assets.map((a) => a.id) } }, data: { [field]: keep } });
    // Model-wide fits written with an old spelling follow, so toner still fits.
    await tx.inventoryCompatibility.updateMany({
      where: {
        organizationId,
        assetId: null,
        [field]: { in: change },
        ...(field === "modelName"
          ? { OR: [{ manufacturer: { in: makes.filter((m): m is string => m !== null) } }, { manufacturer: null }] }
          : {}),
      },
      data: { [field]: keep },
    });
    const label = field === "manufacturer" ? "make" : "model";
    await tx.auditEvent.createMany({
      data: assets.map((asset) => ({
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "assets",
        action: "ASSET_UPDATED",
        entityType: "Asset",
        entityId: asset.id,
        description: `Model names: ${asset.assetNumber}'s ${label} "${asset[field]}" is now written "${keep}".`,
        oldValues: { [field]: asset[field] },
        newValues: { [field]: keep },
        ...audit,
      })),
    });
    return assets.length;
  });

  revalidatePath(PATH);
  revalidatePath("/assets");
  if (done === 0) return fail("Nothing to change: these spellings may have been tidied already. Refresh the page.");
  return { status: "success", message: done === 1 ? `1 asset now says "${keep}".` : `${done} assets now say "${keep}".` };
}

/** These spellings are different names: stop offering them as one. */
export async function keepNamesApart(_previous: TidyNamesState, formData: FormData): Promise<TidyNamesState> {
  const actor = await wholeRegisterEditor();
  if (!actor.ok) return fail(actor.message);
  const organizationId = actor.access.organizationId;
  const signature = String(formData.get("signature") ?? "");
  if (!signature || signature.length > 4000) return fail("Something went wrong with this group. Refresh the page and try again.");

  const kept = await loadKeptApart(organizationId);
  if (!kept.includes(signature)) {
    const value = [...kept, signature].slice(-1000);
    await prisma.domainSetting.upsert({
      where: { organizationId_settingCode: { organizationId, settingCode: NAMES_KEPT_APART_SETTING_CODE } },
      update: { value, version: { increment: 1 }, status: ConfigurationStatus.ACTIVE },
      create: {
        organizationId,
        settingCode: NAMES_KEPT_APART_SETTING_CODE,
        moduleKey: "assets",
        name: "Model names kept apart",
        description: "Makes and models someone confirmed are different names, so Model names stops offering them as one.",
        dataType: SettingDataType.JSON,
        value,
        status: ConfigurationStatus.ACTIVE,
      },
    });
    await prisma.auditEvent.create({
      data: {
        userId: actor.actor.userId,
        organizationId,
        moduleKey: "assets",
        action: "SETTING_UPDATED",
        entityType: "DomainSetting",
        entityId: NAMES_KEPT_APART_SETTING_CODE,
        description: "Model names: kept a group of names apart.",
        newValues: { signature },
        ...(await getAuditRequestMetadata(formData)),
      },
    });
  }
  revalidatePath(PATH);
  return { status: "success", message: "Kept apart. They won't be offered as one name again." };
}
