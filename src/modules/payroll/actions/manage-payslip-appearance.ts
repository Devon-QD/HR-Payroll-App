"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import {
  loadPayslipAppearanceSettings,
  savePayslipAppearanceSettings,
} from "@/src/modules/payroll/data/get-payslip-appearance";
import {
  PAYSLIP_APPEARANCE_SETTING_CODE,
  PAYSLIP_LINE_DETAIL_KEYS,
  parsePayslipLineDetails,
  type PayslipAppearanceSettings,
} from "@/src/modules/payroll/lib/payslip-appearance";
import {
  deletePayslipWatermarkFile,
  storePayslipWatermarkFile,
} from "@/src/modules/payroll/lib/store-payslip-watermark";

export type PayslipAppearanceFormState = {
  status: "idle" | "success" | "error";
  message: string;
};

function revalidatePayslipAppearancePaths() {
  revalidatePath("/payroll/settings");
  revalidatePath("/payroll/settings/payslip-appearance");
  revalidatePath("/payroll/settings/payslip-appearance/watermark");
}

export async function uploadPayslipWatermark(
  _previous: PayslipAppearanceFormState,
  formData: FormData,
): Promise<PayslipAppearanceFormState> {
  const actor = await requireActor("payroll.manage", "payroll.setup");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const currentUser = await getCurrentUser();
  const organizationId = currentUser?.organizationId;
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more." };
  }

  const file = formData.get("watermark");
  if (!(file instanceof File) || file.size <= 0) {
    return {
      status: "error",
      message: "Choose a PNG, JPEG, or WebP image to upload.",
    };
  }

  const existing = await loadPayslipAppearanceSettings(organizationId);

  try {
    const stored = await storePayslipWatermarkFile({ organizationId, file });
    if (
      existing.customStorageKey &&
      existing.customStorageKey !== stored.storageKey
    ) {
      await deletePayslipWatermarkFile(existing.customStorageKey);
    }

    const saved = await savePayslipAppearanceSettings({
      organizationId,
      settings: {
        ...existing,
        watermarkMode: "custom",
        customFileName: stored.fileName,
        customMimeType: stored.mimeType,
        customStorageKey: stored.storageKey,
        updatedAt: null,
        displayAnnualTd1Deductions: existing.displayAnnualTd1Deductions,
      },
    });

    const metadata = await getAuditRequestMetadata(formData);
    await recordAuditEvent(prisma, {
      userId: actor.actor.userId,
      organizationId,
      moduleKey: "payroll",
      action: "UPDATE_PAYSLIP_WATERMARK",
      entityType: "DomainSetting",
      entityId: PAYSLIP_APPEARANCE_SETTING_CODE,
      description: `Uploaded payslip watermark (${stored.fileName}).`,
      newValues: saved as unknown as import("@/generated/prisma/client").Prisma.InputJsonValue,
      ...metadata,
    });

    revalidatePayslipAppearancePaths();
    return {
      status: "success",
      message: "Payslip background image updated.",
    };
  } catch (error) {
    return {
      status: "error",
      message:
        error instanceof Error
          ? error.message
          : "Could not save the watermark image.",
    };
  }
}

export async function setPayslipWatermarkMode(
  _previous: PayslipAppearanceFormState,
  formData: FormData,
): Promise<PayslipAppearanceFormState> {
  const actor = await requireActor("payroll.manage", "payroll.setup");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const currentUser = await getCurrentUser();
  const organizationId = currentUser?.organizationId;
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more." };
  }

  const modeRaw = formData.get("watermarkMode");
  const mode =
    modeRaw === "none" || modeRaw === "default" || modeRaw === "custom"
      ? modeRaw
      : null;
  if (!mode) {
    return { status: "error", message: "Choose a valid watermark option." };
  }

  const existing = await loadPayslipAppearanceSettings(organizationId);

  if (mode === "custom" && !existing.customStorageKey) {
    return {
      status: "error",
      message: "Upload a custom image before selecting Custom.",
    };
  }

  const removeFile = formData.get("removeFile") === "1";
  let next: PayslipAppearanceSettings = { ...existing, watermarkMode: mode };

  if (removeFile && existing.customStorageKey) {
    await deletePayslipWatermarkFile(existing.customStorageKey);
    next = {
      ...existing,
      watermarkMode: mode === "custom" ? "default" : mode,
      customFileName: null,
      customMimeType: null,
      customStorageKey: null,
      updatedAt: existing.updatedAt,
      displayAnnualTd1Deductions: existing.displayAnnualTd1Deductions,
    };
  }

  const saved = await savePayslipAppearanceSettings({
    organizationId,
    settings: next,
  });

  const metadata = await getAuditRequestMetadata(formData);
  await recordAuditEvent(prisma, {
    userId: actor.actor.userId,
    organizationId,
    moduleKey: "payroll",
    action: "UPDATE_PAYSLIP_APPEARANCE",
    entityType: "DomainSetting",
    entityId: PAYSLIP_APPEARANCE_SETTING_CODE,
    description: `Set payslip watermark mode to ${saved.watermarkMode}.`,
    newValues: saved as unknown as import("@/generated/prisma/client").Prisma.InputJsonValue,
    ...metadata,
  });

  revalidatePayslipAppearancePaths();
  return {
    status: "success",
    message:
      saved.watermarkMode === "none"
        ? "Payslip background image turned off."
        : saved.watermarkMode === "default"
          ? "Restored the default payslip background."
          : "Using the custom payslip background.",
  };
}

export async function setPayslipTd1Disclosure(
  _previous: PayslipAppearanceFormState,
  formData: FormData,
): Promise<PayslipAppearanceFormState> {
  const actor = await requireActor("payroll.manage", "payroll.setup");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }
  const currentUser = await getCurrentUser();
  const organizationId = currentUser?.organizationId;
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more." };
  }

  const existing = await loadPayslipAppearanceSettings(organizationId);
  const enabled = formData.get("displayAnnualTd1Deductions") === "on";
  const saved = await savePayslipAppearanceSettings({
    organizationId,
    settings: { ...existing, displayAnnualTd1Deductions: enabled },
  });
  const metadata = await getAuditRequestMetadata(formData);
  await recordAuditEvent(prisma, {
    userId: actor.actor.userId,
    organizationId,
    moduleKey: "payroll",
    action: "UPDATE_PAYSLIP_APPEARANCE",
    entityType: "DomainSetting",
    entityId: PAYSLIP_APPEARANCE_SETTING_CODE,
    description: enabled
      ? "Enabled annual TD1 disclosure on payslips."
      : "Hid annual TD1 disclosure on payslips.",
    oldValues: {
      displayAnnualTd1Deductions: existing.displayAnnualTd1Deductions,
    },
    newValues: {
      displayAnnualTd1Deductions: saved.displayAnnualTd1Deductions,
    },
    ...metadata,
  });
  revalidatePayslipAppearancePaths();
  revalidatePath("/payroll/employees", "layout");
  return {
    status: "success",
    message: enabled
      ? "Payslips will show the annual TD1 line under PAYE."
      : "Payslips will hide the annual TD1 line. PAYE amounts are unchanged.",
  };
}

export async function removePayslipWatermark(
  _previous: PayslipAppearanceFormState,
  formData: FormData,
): Promise<PayslipAppearanceFormState> {
  formData.set("watermarkMode", "none");
  formData.set("removeFile", "1");
  return setPayslipWatermarkMode(_previous, formData);
}

export async function updatePayslipDisplayPreferences(
  _previous: PayslipAppearanceFormState,
  formData: FormData,
): Promise<PayslipAppearanceFormState> {
  const actor = await requireActor("payroll.manage", "payroll.setup");
  if (!actor.ok) {
    return { status: "error", message: actor.message };
  }

  const currentUser = await getCurrentUser();
  const organizationId = currentUser?.organizationId;
  if (!organizationId) {
    return { status: "error", message: "We couldn't tell which organisation you belong to. Sign out, sign in again, and try once more." };
  }

  const existing = await loadPayslipAppearanceSettings(organizationId);
  const saved = await savePayslipAppearanceSettings({
    organizationId,
    settings: {
      ...existing,
      displayAnnualTd1Deductions:
        formData.get("displayAnnualTd1Deductions") === "on",
      lineDetails: parsePayslipLineDetails(
        Object.fromEntries(
          PAYSLIP_LINE_DETAIL_KEYS.map((key) => [
            key,
            formData.get(`lineDetails.${key}`) === "on",
          ]),
        ),
      ),
      showSoftwareAttribution: formData.get("showSoftwareAttribution") === "on",
      printFormat:
        formData.get("printFormat") === "compact" ? "compact" : "standard",
    },
  });

  const metadata = await getAuditRequestMetadata(formData);
  await recordAuditEvent(prisma, {
    userId: actor.actor.userId,
    organizationId,
    moduleKey: "payroll",
    action: "UPDATE_PAYSLIP_APPEARANCE",
    entityType: "DomainSetting",
    entityId: PAYSLIP_APPEARANCE_SETTING_CODE,
    description: "Updated payslip display preferences.",
    newValues: saved as unknown as import("@/generated/prisma/client").Prisma.InputJsonValue,
    ...metadata,
  });

  revalidatePayslipAppearancePaths();
  return { status: "success", message: "Payslip display preferences saved." };
}

export async function restoreDefaultPayslipWatermark(
  _previous: PayslipAppearanceFormState,
  formData: FormData,
): Promise<PayslipAppearanceFormState> {
  // Keep any uploaded file on disk so “Use uploaded image” can restore it.
  formData.set("watermarkMode", "default");
  formData.delete("removeFile");
  return setPayslipWatermarkMode(_previous, formData);
}
