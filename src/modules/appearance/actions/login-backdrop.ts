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
  BACKDROP_FOCUS,
  BACKDROP_OVERLAYS,
  BACKDROP_TONES,
  detectBackdropType,
  LOGIN_BACKDROP_MAX_BYTES,
  LOGIN_BACKDROP_SETTING_CODE,
  parseLoginBackdropSetting,
  type LoginBackdropSetting,
} from "@/src/modules/appearance/lib/login-backdrop";

export type LoginBackdropState = { status: "idle" | "success" | "error"; message: string };

async function editor() {
  const session = await requireActor("administration.manage", "administration.manage_organization");
  if (!session.ok) return { ok: false as const, message: session.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { ok: false as const, message: "No organisation for this session." };
  return { ok: true as const, actor: session.actor, organizationId };
}

/** Write the whole setting (new version) with an audit line. */
async function save(input: {
  organizationId: string;
  userId: string;
  next: Omit<LoginBackdropSetting, "version">;
  description: string;
  formData: FormData;
}) {
  const existing = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId: input.organizationId, settingCode: LOGIN_BACKDROP_SETTING_CODE } },
    select: { id: true, version: true, value: true },
  });
  const version = parseLoginBackdropSetting(existing?.value).version + 1;
  const value = { ...input.next, version } as unknown as Prisma.InputJsonValue;
  const metadata = await getAuditRequestMetadata(input.formData);
  await prisma.$transaction(async (tx) => {
    if (existing) {
      await tx.domainSetting.update({ where: { id: existing.id }, data: { value, version: existing.version + 1 } });
    } else {
      await tx.domainSetting.create({
        data: {
          organizationId: input.organizationId,
          settingCode: LOGIN_BACKDROP_SETTING_CODE,
          moduleKey: "core",
          name: "Sign-in background",
          dataType: "JSON",
          value,
        },
      });
    }
    await recordAuditEvent(tx, {
      userId: input.userId,
      organizationId: input.organizationId,
      moduleKey: "administration",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: LOGIN_BACKDROP_SETTING_CODE,
      description: input.description,
      ...metadata,
    });
  });
  revalidatePath("/login");
  revalidatePath("/");
  revalidatePath("/administration/appearance");
}

async function current(organizationId: string) {
  const row = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: LOGIN_BACKDROP_SETTING_CODE } },
    select: { value: true },
  });
  return parseLoginBackdropSetting(row?.value);
}

export async function uploadLoginBackdrop(_previous: LoginBackdropState, formData: FormData): Promise<LoginBackdropState> {
  const who = await editor();
  if (!who.ok) return { status: "error", message: who.message };
  const file = formData.get("backdrop");
  if (!(file instanceof File) || file.size === 0) return { status: "error", message: "Choose an image." };
  if (file.size > LOGIN_BACKDROP_MAX_BYTES) return { status: "error", message: "The image must be 2 MB or smaller." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = detectBackdropType(bytes);
  if (!mime) return { status: "error", message: "Use a JPEG, PNG or WebP image." };
  try {
    await assertCleanUpload(bytes);
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "The image could not be checked." };
  }
  const was = await current(who.organizationId);
  await save({
    organizationId: who.organizationId,
    userId: who.actor.userId,
    next: { ...was, image: { mime, data: Buffer.from(bytes).toString("base64") } },
    description: `${was.image ? "Replaced" : "Uploaded"} the sign-in background (${mime}, ${bytes.length} bytes).`,
    formData,
  });
  return { status: "success", message: "Sign-in background saved." };
}

export async function removeLoginBackdrop(_previous: LoginBackdropState, formData: FormData): Promise<LoginBackdropState> {
  const who = await editor();
  if (!who.ok) return { status: "error", message: who.message };
  const was = await current(who.organizationId);
  if (!was.image) return { status: "success", message: "There is no image to remove." };
  await save({
    organizationId: who.organizationId,
    userId: who.actor.userId,
    next: { ...was, image: null },
    description: "Removed the sign-in background image; the illustration shows instead.",
    formData,
  });
  return { status: "success", message: "Image removed; the illustration shows instead." };
}

export async function saveLoginBackdropStyle(_previous: LoginBackdropState, formData: FormData): Promise<LoginBackdropState> {
  const who = await editor();
  if (!who.ok) return { status: "error", message: who.message };
  const pick = <T extends string>(key: string, allowed: readonly T[]): T | null => {
    const value = formData.get(key);
    return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : null;
  };
  const overlay = pick("overlay", BACKDROP_OVERLAYS);
  const tone = pick("tone", BACKDROP_TONES);
  const focus = pick("focus", BACKDROP_FOCUS);
  if (!overlay || !tone || !focus) return { status: "error", message: "Choose the overlay, its colour and the focus point." };
  const was = await current(who.organizationId);
  if (was.overlay === overlay && was.tone === tone && was.focus === focus) return { status: "success", message: "No change." };
  await save({
    organizationId: who.organizationId,
    userId: who.actor.userId,
    next: { ...was, overlay, tone, focus },
    description: `Sign-in background: overlay ${overlay}, ${tone} tone, focus ${focus}.`,
    formData,
  });
  return { status: "success", message: "Sign-in background settings saved." };
}

/** Turn the backdrop on or off in one place: the sign-in pages or the Home header. */
export async function saveLoginBackdropPlace(_previous: LoginBackdropState, formData: FormData): Promise<LoginBackdropState> {
  const who = await editor();
  if (!who.ok) return { status: "error", message: who.message };
  const place = formData.get("place");
  const show = formData.get("show");
  if ((place !== "signIn" && place !== "home") || (show !== "on" && show !== "off")) {
    return { status: "error", message: "Choose where the background shows." };
  }
  const key = place === "signIn" ? "showOnSignIn" : "showOnHome";
  const was = await current(who.organizationId);
  const on = show === "on";
  if (was[key] === on) return { status: "success", message: "No change." };
  const where = place === "signIn" ? "Sign-in page background" : "Home header image";
  await save({
    organizationId: who.organizationId,
    userId: who.actor.userId,
    next: { ...was, [key]: on },
    description: `${where} turned ${show}.`,
    formData,
  });
  return { status: "success", message: `${where} turned ${show}.` };
}
