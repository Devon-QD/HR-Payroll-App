"use server";

import QRCode from "qrcode";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { safeRedirectPath } from "@/src/lib/safe-redirect";
import { recordAuditEvent } from "@/src/modules/audit/services/record-audit-event";
import { getCurrentSessionId } from "@/src/modules/auth/data/get-current-user";
import { requireRecentMfa } from "@/src/modules/auth/data/require-recent-mfa";
import { assertSession } from "@/src/modules/auth/lib/assert-session";
import { MfaKeyMissingError } from "@/src/modules/auth/lib/mfa-crypto";
import {
  buildOtpAuthUri,
  formatSecretForDisplay,
} from "@/src/modules/auth/lib/totp";
import {
  beginTotpEnrolment,
  confirmTotpEnrolment,
  markSessionMfaVerified,
  regenerateRecoveryCodes,
  verifySecondFactor,
} from "@/src/modules/auth/services/user-mfa";

export type MfaEnrolmentStartState = {
  status: "idle" | "error" | "ready";
  message: string;
  qrDataUrl?: string;
  manualKey?: string;
};

export type MfaCodeFormState = {
  status: "idle" | "error" | "success";
  message: string;
  recoveryCodes?: string[];
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

async function auditMfa(input: {
  userId: string;
  organizationId: string;
  action: string;
  description: string;
  newValues?: Record<string, string | number | boolean | null>;
  formData?: FormData;
}) {
  const metadata = await getAuditRequestMetadata(input.formData);
  await recordAuditEvent(prisma, {
    userId: input.userId,
    organizationId: input.organizationId,
    moduleKey: "auth",
    action: input.action,
    entityType: "User",
    entityId: input.userId,
    description: input.description,
    newValues: input.newValues ?? null,
    ipAddress: metadata.ipAddress,
    userAgent: metadata.userAgent,
    clientHostName: metadata.clientHostName,
  });
}

function keyErrorMessage(error: unknown): string {
  return error instanceof MfaKeyMissingError
    ? "Two-step verification is not configured on this server yet (MFA_ENCRYPTION_KEY). Contact your administrator."
    : "Two-step verification setup failed. Try again.";
}

/** Issue a new authenticator secret and return its QR code. */
export async function startMfaEnrolment(
  _previousState: MfaEnrolmentStartState,
  _formData: FormData,
): Promise<MfaEnrolmentStartState> {
  void _formData;
  const user = await assertSession();

  try {
    const result = await beginTotpEnrolment(user.id);

    if (!result.ok) {
      return { status: "error", message: result.message };
    }

    const issuer =
      (
        await prisma.organization.findUnique({
          where: { id: user.organizationId },
          select: { name: true },
        })
      )?.name ?? "HR Payroll";
    const uri = buildOtpAuthUri({
      secretBase32: result.secret,
      accountName: user.email,
      issuer,
    });

    return {
      status: "ready",
      message: "",
      qrDataUrl: await QRCode.toDataURL(uri, { margin: 1, width: 220 }),
      manualKey: formatSecretForDisplay(result.secret),
    };
  } catch (error) {
    console.error("MFA enrolment start failed:", error);
    return { status: "error", message: keyErrorMessage(error) };
  }
}

/** Confirm enrolment with the first app code; returns 10 recovery codes once. */
export async function confirmMfaEnrolment(
  _previousState: MfaCodeFormState,
  formData: FormData,
): Promise<MfaCodeFormState> {
  const user = await assertSession();
  const code = textValue(formData, "code");

  try {
    const result = await confirmTotpEnrolment({
      userId: user.id,
      code,
      sessionId: await getCurrentSessionId(),
    });

    if (!result.ok) {
      return { status: "error", message: result.message };
    }

    await auditMfa({
      userId: user.id,
      organizationId: user.organizationId,
      action: "MFA_ENROLLED",
      description: `Turned on two-step verification (authenticator app) for ${user.email}. Other sessions were signed out.`,
      newValues: { method: "TOTP", recoveryCodesIssued: result.recoveryCodes.length },
      formData,
    });

    revalidatePath("/account/security");

    return {
      status: "success",
      message: "Two-step verification is on.",
      recoveryCodes: result.recoveryCodes,
    };
  } catch (error) {
    console.error("MFA enrolment confirm failed:", error);
    return { status: "error", message: keyErrorMessage(error) };
  }
}

/** Step-up: re-check the second factor for this session (valid 15 minutes). */
export async function verifyStepUp(
  _previousState: MfaCodeFormState,
  formData: FormData,
): Promise<MfaCodeFormState> {
  const user = await assertSession();
  const sessionId = await getCurrentSessionId();
  const next = safeRedirectPath(textValue(formData, "next"), "/account/security");

  if (!sessionId) {
    return { status: "error", message: "Sign in again to continue." };
  }

  const result = await verifySecondFactor({
    userId: user.id,
    code: textValue(formData, "code"),
  });

  if (!result.ok) {
    await auditMfa({
      userId: user.id,
      organizationId: user.organizationId,
      action: "MFA_STEP_UP_FAILED",
      description: `Failed step-up verification for ${user.email} (${result.reason}).`,
      newValues: { reason: result.reason },
      formData,
    });
    return { status: "error", message: result.message };
  }

  await markSessionMfaVerified(sessionId, user.id);
  await auditMfa({
    userId: user.id,
    organizationId: user.organizationId,
    action: "MFA_STEP_UP",
    description: `Confirmed identity with two-step verification (${result.method === "totp" ? "authenticator code" : "recovery code"}).`,
    newValues: {
      method: result.method,
      ...(result.remainingRecoveryCodes != null
        ? { remainingRecoveryCodes: result.remainingRecoveryCodes }
        : {}),
    },
    formData,
  });

  redirect(next);
}

/** Replace all unused recovery codes (requires a fresh step-up). */
export async function regenerateMfaRecoveryCodes(
  _previousState: MfaCodeFormState,
  formData: FormData,
): Promise<MfaCodeFormState> {
  const user = await assertSession();
  const stepUp = await requireRecentMfa({ next: "/account/security" });

  if (!stepUp.ok) {
    return { status: "error", message: stepUp.message };
  }

  const recoveryCodes = await regenerateRecoveryCodes(user.id);

  await auditMfa({
    userId: user.id,
    organizationId: user.organizationId,
    action: "MFA_RECOVERY_CODES_REGENERATED",
    description: `Issued new recovery codes for ${user.email}; previous unused codes no longer work.`,
    newValues: { recoveryCodesIssued: recoveryCodes.length },
    formData,
  });

  revalidatePath("/account/security");

  return {
    status: "success",
    message: "New recovery codes issued. The old ones no longer work.",
    recoveryCodes,
  };
}
