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
  CALENDAR_ART_IMAGE_PREFIX,
  CALENDAR_ART_MAX_BYTES,
  CALENDAR_ART_SETTING_CODE,
  calendarArtSlotLabel,
  detectCalendarArtType,
  isCalendarArtSlot,
  parseCalendarArtIndex,
  type CalendarArtIndex,
  type CalendarArtSlot,
} from "@/src/modules/appearance/lib/calendar-art";

export type CalendarArtState = { status: "idle" | "success" | "error"; message: string };

async function editor() {
  const session = await requireActor("administration.manage", "administration.manage_organization");
  if (!session.ok) return { ok: false as const, message: session.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { ok: false as const, message: "No organisation for this session." };
  return { ok: true as const, actor: session.actor, organizationId };
}

type Tx = Prisma.TransactionClient;

async function writeSetting(tx: Tx, organizationId: string, settingCode: string, name: string, value: Prisma.InputJsonValue) {
  const existing = await tx.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode } },
    select: { id: true, version: true },
  });
  if (existing) {
    await tx.domainSetting.update({ where: { id: existing.id }, data: { value, version: existing.version + 1 } });
  } else {
    await tx.domainSetting.create({
      data: { organizationId, settingCode, moduleKey: "core", name, dataType: "JSON", value },
    });
  }
}

/**
 * Change the index (and the picture for one slot, when given) in one
 * transaction, with an audit line.
 */
async function save(input: {
  organizationId: string;
  userId: string;
  change: (was: CalendarArtIndex, version: number) => Omit<CalendarArtIndex, "version">;
  image?: { slot: CalendarArtSlot; value: Prisma.InputJsonValue | null };
  description: string;
  formData: FormData;
}) {
  const metadata = await getAuditRequestMetadata(input.formData);
  await prisma.$transaction(async (tx) => {
    const row = await tx.domainSetting.findUnique({
      where: { organizationId_settingCode: { organizationId: input.organizationId, settingCode: CALENDAR_ART_SETTING_CODE } },
      select: { value: true },
    });
    const was = parseCalendarArtIndex(row?.value);
    const version = was.version + 1;
    const next = { ...input.change(was, version), version };
    await writeSetting(tx, input.organizationId, CALENDAR_ART_SETTING_CODE, "Calendar pictures", next as unknown as Prisma.InputJsonValue);
    if (input.image) {
      const settingCode = `${CALENDAR_ART_IMAGE_PREFIX}${input.image.slot}`;
      if (input.image.value === null) {
        await tx.domainSetting.deleteMany({ where: { organizationId: input.organizationId, settingCode } });
      } else {
        await writeSetting(
          tx,
          input.organizationId,
          settingCode,
          `Calendar picture: ${calendarArtSlotLabel(input.image.slot)}`,
          input.image.value,
        );
      }
    }
    await recordAuditEvent(tx, {
      userId: input.userId,
      organizationId: input.organizationId,
      moduleKey: "administration",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: input.image ? `${CALENDAR_ART_IMAGE_PREFIX}${input.image.slot}` : CALENDAR_ART_SETTING_CODE,
      description: input.description,
      ...metadata,
    });
  });
  revalidatePath("/people/leave/calendar");
  revalidatePath("/administration/appearance");
}

export async function uploadCalendarArt(_previous: CalendarArtState, formData: FormData): Promise<CalendarArtState> {
  const who = await editor();
  if (!who.ok) return { status: "error", message: who.message };
  const slot = formData.get("slot");
  if (!isCalendarArtSlot(slot)) return { status: "error", message: "Choose which picture to replace." };
  const file = formData.get("picture");
  if (!(file instanceof File) || file.size === 0) return { status: "error", message: "Choose an image." };
  if (file.size > CALENDAR_ART_MAX_BYTES) return { status: "error", message: "The image must be 1 MB or smaller." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = detectCalendarArtType(bytes);
  if (!mime) return { status: "error", message: "Use a JPEG, PNG or WebP image." };
  try {
    await assertCleanUpload(bytes);
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "The image could not be checked." };
  }
  const label = calendarArtSlotLabel(slot);
  let replaced = false;
  await save({
    organizationId: who.organizationId,
    userId: who.actor.userId,
    change: (was, version) => {
      replaced = typeof was.uploads[slot] === "number";
      return { show: was.show, uploads: { ...was.uploads, [slot]: version } };
    },
    image: { slot, value: { mime, data: Buffer.from(bytes).toString("base64") } },
    description: `Calendar picture for ${label}: uploaded (${mime}, ${bytes.length} bytes).`,
    formData,
  });
  return { status: "success", message: `${replaced ? "Replaced" : "Saved"} the picture for ${label}.` };
}

export async function removeCalendarArt(_previous: CalendarArtState, formData: FormData): Promise<CalendarArtState> {
  const who = await editor();
  if (!who.ok) return { status: "error", message: who.message };
  const slot = formData.get("slot");
  if (!isCalendarArtSlot(slot)) return { status: "error", message: "Choose which picture to remove." };
  const label = calendarArtSlotLabel(slot);
  await save({
    organizationId: who.organizationId,
    userId: who.actor.userId,
    change: (was) => {
      const uploads = { ...was.uploads };
      delete uploads[slot];
      return { show: was.show, uploads };
    },
    image: { slot, value: null },
    description: `Calendar picture for ${label}: removed, the drawn picture shows again.`,
    formData,
  });
  return { status: "success", message: `Removed your picture for ${label}. The drawn one shows again.` };
}

/** Pictures on the Who's Out calendar on or off. Uploaded pictures are kept. */
export async function saveCalendarArtShown(_previous: CalendarArtState, formData: FormData): Promise<CalendarArtState> {
  const who = await editor();
  if (!who.ok) return { status: "error", message: who.message };
  const show = formData.get("show");
  if (show !== "on" && show !== "off") return { status: "error", message: "Choose on or off." };
  await save({
    organizationId: who.organizationId,
    userId: who.actor.userId,
    change: (was) => ({ show: show === "on", uploads: was.uploads }),
    description: `Pictures on the Who’s Out calendar turned ${show}.`,
    formData,
  });
  return { status: "success", message: `Calendar pictures turned ${show}.` };
}
