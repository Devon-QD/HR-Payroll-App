"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import {
  isThemePaletteId,
  type OrgThemePalette,
} from "@/src/lib/theme/palettes";
import {
  loadOrgTheme,
  saveOrgThemePalette,
} from "@/src/modules/appearance/data/get-org-theme";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export type SaveOrgThemeState = {
  status: "idle" | "success" | "error";
  message?: string;
};

/** Settings → Appearance. Same permission as editing the company profile. */
export async function saveOrgTheme(
  _previous: SaveOrgThemeState,
  formData: FormData,
): Promise<SaveOrgThemeState> {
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

  const raw = String(formData.get("palette") ?? "");
  if (!isThemePaletteId(raw) && raw !== "custom") {
    return { status: "error", message: "Choose one of the themes." };
  }
  const palette: OrgThemePalette = raw;

  if (palette === "custom") {
    const current = await loadOrgTheme(organizationId);
    if (!current.customHex) {
      return {
        status: "error",
        message: "There is no existing brand accent to use as a custom theme.",
      };
    }
  }

  try {
    const { previous } = await saveOrgThemePalette({ organizationId, palette });
    const metadata = await getAuditRequestMetadata(formData);
    await recordAuditEvent(prisma, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "administration",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: "ui.theme_palette",
      description: `Changed the organisation colour theme to ${palette}.`,
      oldValues: previous ? { palette: previous } : null,
      newValues: { palette },
      ...metadata,
    });
  } catch (error) {
    console.error("Unable to save organisation theme:", error);
    return {
      status: "error",
      message: "The theme could not be saved. Please try again. If it keeps happening, tell whoever looks after the app.",
    };
  }

  revalidatePath("/", "layout");
  return { status: "success", message: "Theme saved. Everyone now sees it." };
}
