"use server";

import { revalidatePath } from "next/cache";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { getSetupChecklist } from "@/src/modules/admin/data/get-setup-checklist";
import {
  applySetupChange,
  isSkippableStep,
  parseSetupChecklist,
  SETUP_CHECKLIST_SETTING_CODE,
  type SetupChange,
} from "@/src/modules/admin/lib/setup-checklist";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export type SetupChecklistResult = { ok: true } | { ok: false; message: string };

/** Says the rates were checked, or that a step is not needed; both can be taken back. Audited. */
export async function changeSetupChecklist(change: SetupChange): Promise<SetupChecklistResult> {
  const actor = await requireActor("administration.manage", "administration.manage_organization");
  if (!actor.ok) return { ok: false, message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { ok: false, message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more." };
  // The argument comes from the browser, so its type is only a promise.
  const valid = typeof change?.on === "boolean" && (change.kind === "rates" || (change.kind === "skip" && isSkippableStep(change.step)));
  if (!valid) return { ok: false, message: "That step can't be changed here." };
  const userId = actor.actor.userId;

  if (change.kind === "rates" && change.on) {
    const { steps } = await getSetupChecklist(organizationId, userId);
    const rates = steps.find((step) => step.id === "rates");
    if (!rates?.canCheck && !rates?.done) return { ok: false, message: "Add the missing rates first, then check them." };
  }

  const what =
    change.kind === "rates"
      ? change.on ? "marked the statutory rates as checked" : "took back that the statutory rates were checked"
      : change.on ? `marked "${change.step}" as not needed` : `put "${change.step}" back on the list`;
  const metadata = await getAuditRequestMetadata();
  const where = { organizationId_settingCode: { organizationId, settingCode: SETUP_CHECKLIST_SETTING_CODE } };
  await prisma.$transaction(async (tx) => {
    const row = await tx.domainSetting.findUnique({ where, select: { value: true } });
    const before = parseSetupChecklist(row?.value);
    const after = applySetupChange(before, change, { byUserId: userId, at: new Date().toISOString() });
    await tx.domainSetting.upsert({
      where,
      update: { value: after, version: { increment: 1 }, status: ConfigurationStatus.ACTIVE },
      create: {
        organizationId,
        settingCode: SETUP_CHECKLIST_SETTING_CODE,
        moduleKey: "administration",
        name: "Get set up",
        description: "Who checked the statutory rates, and the setup steps this organisation does not need.",
        dataType: SettingDataType.JSON,
        value: after,
        status: ConfigurationStatus.ACTIVE,
      },
    });
    await recordAuditEvent(tx, {
      userId,
      organizationId,
      moduleKey: "administration",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: SETUP_CHECKLIST_SETTING_CODE,
      description: `Get set up: ${what}.`,
      oldValues: before,
      newValues: after,
      ...metadata,
    });
  });
  revalidatePath("/settings/setup");
  revalidatePath("/");
  return { ok: true };
}
