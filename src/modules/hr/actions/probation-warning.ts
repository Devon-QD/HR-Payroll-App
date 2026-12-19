"use server";

import { revalidatePath } from "next/cache";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getProbationWarningDays } from "@/src/modules/hr/data/probation-warning";
import {
  describeProbationWindow,
  PROBATION_WARNING_SETTING_CODE,
  readProbationWarningDays,
} from "@/src/modules/hr/lib/probation-warning";

export type ProbationWarningState = { status: "idle" | "error" | "success"; message: string };

/** How many days before a probation ends the app starts warning. Audited. */
export async function setProbationWarningDays(
  _previous: ProbationWarningState,
  formData: FormData,
): Promise<ProbationWarningState> {
  const actor = await requireActor("employment_config.manage");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more. If it keeps happening, ask an administrator to check your account." };
  const read = readProbationWarningDays(String(formData.get("days") ?? ""));
  if (!read.ok) return { status: "error", message: read.message };
  const before = await getProbationWarningDays(organizationId);
  if (before === read.days) return { status: "success", message: "No change." };
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.domainSetting.upsert({
      where: { organizationId_settingCode: { organizationId, settingCode: PROBATION_WARNING_SETTING_CODE } },
      update: { value: { days: read.days }, version: { increment: 1 }, status: ConfigurationStatus.ACTIVE },
      create: {
        organizationId,
        settingCode: PROBATION_WARNING_SETTING_CODE,
        moduleKey: "hr",
        name: "Probation ending warning",
        description: "How many days before a probation ends it shows as ending soon on Home, the inbox, team space and contracts, and the reminder is sent.",
        dataType: SettingDataType.JSON,
        value: { days: read.days },
        status: ConfigurationStatus.ACTIVE,
      },
    });
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "hr",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: PROBATION_WARNING_SETTING_CODE,
      description: `Probation ending warning changed from ${describeProbationWindow(before)} to ${describeProbationWindow(read.days)}.`,
      oldValues: { days: before },
      newValues: { days: read.days },
      ...metadata,
    });
  });
  revalidatePath("/settings/employment");
  revalidatePath("/", "layout");
  return { status: "success", message: `Saved: probation warns ${describeProbationWindow(read.days)} before it ends.` };
}
