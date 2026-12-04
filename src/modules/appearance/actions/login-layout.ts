"use server";

import { revalidatePath } from "next/cache";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import {
  isLoginLayout,
  LOGIN_LAYOUT_LABELS,
  LOGIN_LAYOUT_SETTING_CODE,
  parseLoginLayoutSetting,
  type LoginLayout,
} from "@/src/modules/appearance/lib/login-layout";

export type LoginLayoutState = {
  status: "idle" | "success" | "error";
  message: string;
  /** The layout now saved, so the form can mark it current. */
  layout?: LoginLayout;
};

/** Settings → Appearance → Sign-in layout. Audited; only the layout field changes. */
export async function saveLoginLayout(_previous: LoginLayoutState, formData: FormData): Promise<LoginLayoutState> {
  const session = await requireActor("administration.manage", "administration.manage_organization");
  if (!session.ok) return { status: "error", message: session.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "No organisation for this session." };

  const layout = formData.get("layout");
  if (!isLoginLayout(layout)) return { status: "error", message: "Choose a layout." };

  const existing = await prisma.domainSetting.findUnique({
    where: { organizationId_settingCode: { organizationId, settingCode: LOGIN_LAYOUT_SETTING_CODE } },
    select: { id: true, version: true, value: true },
  });
  const was = parseLoginLayoutSetting(existing?.value);
  if (was.layout === layout) return { status: "success", message: "No change.", layout };

  const value = { layout, version: was.version + 1 } as unknown as Prisma.InputJsonValue;
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    if (existing) {
      await tx.domainSetting.update({ where: { id: existing.id }, data: { value, version: existing.version + 1 } });
    } else {
      await tx.domainSetting.create({
        data: {
          organizationId,
          settingCode: LOGIN_LAYOUT_SETTING_CODE,
          moduleKey: "core",
          name: "Sign-in layout",
          dataType: "JSON",
          value,
        },
      });
    }
    await recordAuditEvent(tx, {
      userId: session.actor.userId,
      organizationId,
      moduleKey: "administration",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: LOGIN_LAYOUT_SETTING_CODE,
      description: `Sign-in layout: ${LOGIN_LAYOUT_LABELS[was.layout].name} → ${LOGIN_LAYOUT_LABELS[layout].name}.`,
      oldValues: { layout: was.layout },
      newValues: { layout },
      ...metadata,
    });
  });
  revalidatePath("/login", "layout");
  revalidatePath("/administration/appearance");
  return { status: "success", message: `Sign-in layout saved: ${LOGIN_LAYOUT_LABELS[layout].name}.`, layout };
}
