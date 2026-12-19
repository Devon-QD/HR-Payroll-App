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
  if (!organizationId) return { ok: false as const, message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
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
    description: `${was.image ? "Replaced" : "Uploaded"} the Home header image (${mime}, ${bytes.length} bytes).`,
    formData,
  });
  return { status: "success", message: "Image saved." };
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
    description: "Removed the Home header image.",
    formData,
  });
  return { status: "success", message: "Image removed." };
}

/** Which part of the image stays in view when the Home header crops it. */
export async function saveHomeImageFocus(_previous: LoginBackdropState, formData: FormData): Promise<LoginBackdropState> {
  const who = await editor();
  if (!who.ok) return { status: "error", message: who.message };
  const focus = BACKDROP_FOCUS.find((option) => option === formData.get("focus"));
  if (!focus) return { status: "error", message: "Choose which part to keep in view." };
  const was = await current(who.organizationId);
  if (was.focus === focus) return { status: "success", message: "No change." };
  await save({
    organizationId: who.organizationId,
    userId: who.actor.userId,
    next: { ...was, focus },
    description: `Home header image: keeps the ${focus} in view.`,
    formData,
  });
  return { status: "success", message: "Image position saved." };
}

/** Turn the image behind the greeting on Home on or off. The image is kept. */
export async function saveHomeImageShown(_previous: LoginBackdropState, formData: FormData): Promise<LoginBackdropState> {
  const who = await editor();
  if (!who.ok) return { status: "error", message: who.message };
  const show = formData.get("show");
  if (show !== "on" && show !== "off") return { status: "error", message: "Choose on or off." };
  const was = await current(who.organizationId);
  const on = show === "on";
  if (was.showOnHome === on) return { status: "success", message: "No change." };
  await save({
    organizationId: who.organizationId,
    userId: who.actor.userId,
    next: { ...was, showOnHome: on },
    description: `Home header image turned ${show}.`,
    formData,
  });
  return { status: "success", message: `Home header image turned ${show}.` };
}
