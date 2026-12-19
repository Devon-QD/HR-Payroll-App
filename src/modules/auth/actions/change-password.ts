"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { safeRedirectPath } from "@/src/lib/safe-redirect";
import {
  hashPasswordAsync,
  validateNewPassword,
  verifyPasswordAsync,
} from "@/src/modules/auth/lib/password";
import { assertSession } from "@/src/modules/auth/lib/assert-session";
import {
  readSessionToken,
  setSessionCookie,
} from "@/src/modules/auth/lib/session-cookie";
import { revokeAllUserSessions } from "@/src/modules/auth/services/user-sessions";

export type ChangePasswordFormState = {
  status: "idle" | "error" | "success";
  message: string;
  fieldErrors?: Record<string, string>;
};

function textValue(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

export async function changePassword(
  _previousState: ChangePasswordFormState,
  formData: FormData,
): Promise<ChangePasswordFormState> {
  const user = await assertSession({ allowMustChangePassword: true });

  const currentPassword = textValue(formData, "currentPassword");
  const newPassword = textValue(formData, "newPassword");
  const confirmPassword = textValue(formData, "confirmPassword");
  const nextPath = safeRedirectPath(textValue(formData, "next"));
  const mode = textValue(formData, "mode");
  const inPlace = mode === "inplace";

  const fieldErrors: Record<string, string> = {};

  if (!currentPassword) {
    fieldErrors.currentPassword = "Enter your current password.";
  }

  const policyError = validateNewPassword(newPassword, { email: user.email });

  if (policyError) {
    fieldErrors.newPassword = policyError;
  }

  if (newPassword !== confirmPassword) {
    fieldErrors.confirmPassword = "New password and confirmation do not match.";
  }

  if (
    !policyError &&
    currentPassword &&
    newPassword === currentPassword
  ) {
    fieldErrors.newPassword =
      "Choose a password that is different from your current one.";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      status: "error",
      message: "Some details need attention. Check the highlighted boxes and try again.",
      fieldErrors,
    };
  }

  const account = await prisma.user.findUnique({
    where: {
      id: user.id,
    },
    select: {
      id: true,
      passwordHash: true,
      mustChangePassword: true,
    },
  });

  if (!account?.passwordHash) {
    return {
      status: "error",
      message: "This account cannot change its password.",
    };
  }

  if (!(await verifyPasswordAsync(currentPassword, account.passwordHash))) {
    return {
      status: "error",
      message: "Current password is incorrect.",
      fieldErrors: {
        currentPassword: "Current password is incorrect.",
      },
    };
  }

  await prisma.user.update({
    where: {
      id: account.id,
    },
    data: {
      passwordHash: await hashPasswordAsync(newPassword),
      mustChangePassword: false,
      failedLoginAttempts: 0,
      lockedUntil: null,
      version: { increment: 1 },
    },
  });

  // Keep this device signed in; end every other session that may have been
  // opened with the old password.
  const token = await readSessionToken();
  await revokeAllUserSessions(account.id, "password_changed", {
    exceptSessionId: token?.sessionId ?? null,
  });

  if (token) {
    await setSessionCookie({
      sessionId: token.sessionId,
      userId: account.id,
      expiresAt: token.expiresAt,
      mustChangePassword: false,
    });
  }
  revalidatePath("/", "layout");

  if (inPlace) {
    return {
      status: "success",
      message: "Your password has been updated.",
    };
  }

  redirect(nextPath);
}
