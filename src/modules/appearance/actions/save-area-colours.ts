"use server";

import { revalidatePath } from "next/cache";

import type { Prisma } from "@/generated/prisma/client";

import { prisma } from "@/lib/prisma";
import { normalizeHex } from "@/src/lib/color/hsv";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { APP_AREAS, ensureAreaContrast, type AppArea } from "@/src/lib/theme/area-colours";
import { saveAreaColoursSetting } from "@/src/modules/appearance/data/get-area-colours";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export type SaveAreaColoursState = {
  status: "idle" | "success" | "error";
  message?: string;
};

/** Settings → Appearance → Area colours. Same permission as the theme. */
export async function saveAreaColours(
  _previous: SaveAreaColoursState,
  formData: FormData,
): Promise<SaveAreaColoursState> {
  const actor = await requireActor(
    "administration.manage",
    "administration.manage_organization",
  );
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const organizationId = await getSessionOrganizationId();
  if (!organizationId) {
    return { status: "error", message: "No organisation is linked to your session." };
  }

  const enabled = formData.get("enabled") === "on";
  const colours = {} as Record<AppArea, string>;
  for (const area of APP_AREAS) {
    const hex = normalizeHex(String(formData.get(area) ?? ""));
    if (!hex) {
      return { status: "error", message: "Each area needs a colour like #0b6b8a." };
    }
    // Stored already darkened for contrast, so what is saved is what shows.
    colours[area] = ensureAreaContrast(hex).hex;
  }

  try {
    const { previous } = await saveAreaColoursSetting({ organizationId, enabled, colours });
    const metadata = await getAuditRequestMetadata(formData);
    await recordAuditEvent(prisma, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "administration",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: "ui.area_colours",
      description: enabled
        ? "Changed the area colours."
        : "Turned area colours off.",
      oldValues: (previous ?? null) as Prisma.InputJsonValue | null,
      newValues: { enabled, ...colours },
      ...metadata,
    });
  } catch (error) {
    console.error("Unable to save area colours:", error);
    return {
      status: "error",
      message: "The area colours could not be saved. Please try again. If it keeps happening, tell whoever looks after the app.",
    };
  }

  revalidatePath("/", "layout");
  return {
    status: "success",
    message: enabled ? "Area colours saved. Everyone now sees them." : "Area colours are off.",
  };
}
