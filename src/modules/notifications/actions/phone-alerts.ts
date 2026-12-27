"use server";

import { revalidatePath } from "next/cache";

import { ConfigurationStatus, SettingDataType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { PHONE_ALERTS_SETTING_CODE, phoneAlertEndpoint } from "@/src/modules/notifications/lib/phone-alerts";
import { phoneAlertsAllowed, sendTestAlert } from "@/src/modules/notifications/services/phone-alerts";

export type PhoneAlertState = { status: "idle" | "success" | "error"; message: string };

const MAX_DEVICES = 10;

/** Turn alerts on for the phone or browser this was pressed on. */
export async function turnOnPhoneAlerts(endpoint: string): Promise<PhoneAlertState> {
  const user = await requireCurrentUser();
  if (!(await phoneAlertsAllowed(user.organizationId))) return { status: "error", message: "Your organisation has not turned on phone alerts." };
  const address = phoneAlertEndpoint(endpoint);
  if (!address) return { status: "error", message: "This browser's alert service is not one the app can use. Try Chrome, Edge, Firefox or Safari." };
  // A shared phone belongs to whoever turned it on last.
  await prisma.phoneAlertDevice.upsert({
    where: { endpoint: address },
    update: { userId: user.id, lastSentAt: null },
    create: { userId: user.id, endpoint: address },
  });
  const extra = await prisma.phoneAlertDevice.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, skip: MAX_DEVICES, select: { id: true } });
  if (extra.length > 0) await prisma.phoneAlertDevice.deleteMany({ where: { id: { in: extra.map((row) => row.id) } } });
  revalidatePath("/notifications/phone");
  return { status: "success", message: "Alerts are on for this device." };
}

/** Turn alerts off for one device, or for all of this person's devices. */
export async function turnOffPhoneAlerts(endpoint: string | null): Promise<PhoneAlertState> {
  const user = await requireCurrentUser();
  await prisma.phoneAlertDevice.deleteMany({ where: { userId: user.id, ...(typeof endpoint === "string" ? { endpoint } : {}) } });
  revalidatePath("/notifications/phone");
  return { status: "success", message: typeof endpoint === "string" ? "Alerts are off for this device." : "Alerts are off on all your devices." };
}

export async function testPhoneAlert(endpoint: string): Promise<PhoneAlertState> {
  const user = await requireCurrentUser();
  if (typeof endpoint !== "string" || !(await phoneAlertsAllowed(user.organizationId))) return { status: "error", message: "Phone alerts are off." };
  const result = await sendTestAlert(user.id, endpoint);
  if (result === "sent") return { status: "success", message: "Sent. It should arrive in a few seconds." };
  if (result === "gone") return { status: "error", message: "This device is no longer signed up. Turn alerts off and on again." };
  return { status: "error", message: "The alert could not be sent. The server may not be able to reach the internet." };
}

/** Settings → Communication → Phone alerts, for the whole organisation. Audited. */
export async function savePhoneAlertsSetting(_previous: PhoneAlertState, formData: FormData): Promise<PhoneAlertState> {
  const actor = await requireActor("administration.manage", "administration.manage_domain_setting");
  if (!actor.ok) return { status: "error", message: actor.message };
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return { status: "error", message: "No organisation is linked to your session." };
  const enabled = formData.get("enabled") === "on";
  const where = { organizationId_settingCode: { organizationId, settingCode: PHONE_ALERTS_SETTING_CODE } };
  const existing = await prisma.domainSetting.findUnique({ where, select: { value: true } });
  const metadata = await getAuditRequestMetadata(formData);
  await prisma.$transaction(async (tx) => {
    await tx.domainSetting.upsert({
      where,
      update: { value: { enabled }, version: { increment: 1 }, status: ConfigurationStatus.ACTIVE },
      create: {
        organizationId,
        settingCode: PHONE_ALERTS_SETTING_CODE,
        moduleKey: "notifications",
        name: "Phone alerts",
        description: "Whether people can turn on alerts on their own phone. An alert carries no details.",
        dataType: SettingDataType.JSON,
        value: { enabled },
        status: ConfigurationStatus.ACTIVE,
      },
    });
    await recordAuditEvent(tx, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "administration",
      action: "UPDATE",
      entityType: "DomainSetting",
      entityId: PHONE_ALERTS_SETTING_CODE,
      description: `Phone alerts turned ${enabled ? "on" : "off"}.`,
      oldValues: existing?.value ?? null,
      newValues: { enabled },
      ...metadata,
    });
  });
  revalidatePath("/administration/notifications/phone");
  revalidatePath("/notifications/phone");
  return { status: "success", message: `Phone alerts are ${enabled ? "on" : "off"}.` };
}
