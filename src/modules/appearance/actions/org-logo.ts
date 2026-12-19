"use server";

import { revalidatePath } from "next/cache";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { assertCleanUpload } from "@/src/lib/virus-scan";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  detectLogoType,
  ORG_LOGO_MAX_BYTES,
  ORG_LOGO_SETTING_CODE,
  parseOrgLogoSetting,
} from "@/src/modules/appearance/lib/org-logo";

export type OrgLogoState = { status: "idle" | "success" | "error"; message: string };

async function editor() {
  const session = await requireActor("administration.manage", "administration.manage_organization");
  if (!session.ok) return { ok: false as const, message: session.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { ok: false as const, message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  return { ok: true as const, actor: session.actor, organizationId };
}

export async function uploadOrgLogo(_previous: OrgLogoState, formData: FormData): Promise<OrgLogoState> {
  const who = await editor();
  if (!who.ok) return { status: "error", message: who.message };
  const file = formData.get("logo");
  if (!(file instanceof File) || file.size === 0) return { status: "error", message: "Choose an image." };
  if (file.size > ORG_LOGO_MAX_BYTES) return { status: "error", message: "The logo must be 200 KB or smaller." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = detectLogoType(bytes);
  if (!mime) return { status: "error", message: "Use a PNG, JPEG or WebP image." };
  try {
    await assertCleanUpload(bytes);
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "The logo could not be checked." };
  }

  const existing = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId: who.organizationId, settingCode: ORG_LOGO_SETTING_CODE } },
    select: { id: true, version: true, value: true },
  });
  const previous = parseOrgLogoSetting(existing?.value);
  const version = (previous?.version ?? 0) + 1;
  // A replaced logo keeps the tile choice; a first logo shows as uploaded.
  const value = { mime, data: Buffer.from(bytes).toString("base64"), version, tile: previous?.tile ?? false } as unknown as Prisma.InputJsonValue;
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    if (existing) {
      await tx.domainSetting.update({ where: { id: existing.id }, data: { value, version: existing.version + 1 } });
    } else {
      await tx.domainSetting.create({
        data: {
          organizationId: who.organizationId,
          settingCode: ORG_LOGO_SETTING_CODE,
          moduleKey: "core",
          name: "Organisation logo",
          dataType: "JSON",
          value,
        },
      });
    }
    await recordAuditEvent(tx, {
      userId: who.actor.userId,
      organizationId: who.organizationId,
      moduleKey: "administration",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: ORG_LOGO_SETTING_CODE,
      description: `${existing ? "Replaced" : "Uploaded"} the organisation logo (${mime}, ${bytes.length} bytes).`,
      ...metadata,
    });
  });
  revalidatePath("/", "layout");
  return { status: "success", message: "Logo saved." };
}

export async function removeOrgLogo(_previous: OrgLogoState, formData: FormData): Promise<OrgLogoState> {
  const who = await editor();
  if (!who.ok) return { status: "error", message: who.message };
  const existing = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId: who.organizationId, settingCode: ORG_LOGO_SETTING_CODE } },
    select: { id: true, version: true, value: true },
  });
  const current = parseOrgLogoSetting(existing?.value);
  if (!existing || !current) return { status: "success", message: "There is no logo to remove." };
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    // Keep the row and version; an empty value means "no logo".
    await tx.domainSetting.update({
      where: { id: existing.id },
      data: { value: { version: current.version + 1 } as Prisma.InputJsonValue, version: existing.version + 1 },
    });
    await recordAuditEvent(tx, {
      userId: who.actor.userId,
      organizationId: who.organizationId,
      moduleKey: "administration",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: ORG_LOGO_SETTING_CODE,
      description: "Removed the organisation logo.",
      ...metadata,
    });
  });
  revalidatePath("/", "layout");
  return { status: "success", message: "Logo removed; the initials show instead." };
}

/** Show the logo on a white tile, or as uploaded (transparent). Audited. */
export async function setOrgLogoTile(_previous: OrgLogoState, formData: FormData): Promise<OrgLogoState> {
  const who = await editor();
  if (!who.ok) return { status: "error", message: who.message };
  const tile = formData.get("tile") === "on";
  const existing = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId: who.organizationId, settingCode: ORG_LOGO_SETTING_CODE } },
    select: { id: true, version: true, value: true },
  });
  const logo = parseOrgLogoSetting(existing?.value);
  if (!existing || !logo) return { status: "error", message: "Upload a logo first." };
  if (logo.tile === tile) return { status: "success", message: "No change." };
  const value = { ...logo, tile } as unknown as Prisma.InputJsonValue;
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.domainSetting.update({ where: { id: existing.id }, data: { value, version: existing.version + 1 } });
    await recordAuditEvent(tx, {
      userId: who.actor.userId,
      organizationId: who.organizationId,
      moduleKey: "administration",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: ORG_LOGO_SETTING_CODE,
      description: tile ? "Logo now shown on a white tile." : "Logo now shown as uploaded (transparent).",
      ...metadata,
    });
  });
  revalidatePath("/", "layout");
  return { status: "success", message: tile ? "The logo shows on a white tile." : "The logo shows as uploaded." };
}
