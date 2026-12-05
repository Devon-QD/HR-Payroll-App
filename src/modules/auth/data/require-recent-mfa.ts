import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { isMfaEnforced } from "@/src/modules/auth/data/mfa-switch";
import {
  isStepUpFresh,
  STEP_UP_MAX_AGE_MS,
} from "@/src/modules/auth/lib/mfa-policy";
import { relativeRedirect } from "@/src/lib/relative-redirect";

export const MFA_VERIFY_PATH = "/account/security/verify";
export const MFA_SETUP_PATH = "/account/security";

export type RecentMfaResult =
  | { ok: true }
  | {
      ok: false;
      reason: "not_signed_in" | "not_enrolled" | "stale";
      message: string;
      /** Where to send the user to fix it (carries `next`). */
      href: string;
    };

export function stepUpVerifyHref(next?: string | null): string {
  return next
    ? `${MFA_VERIFY_PATH}?next=${encodeURIComponent(next)}`
    : MFA_VERIFY_PATH;
}

/**
 * Step-up gate for sensitive actions: unmasking bank numbers, approving pay
 * runs / ACH batches, changing bank details, and changing roles or
 * permissions. Passes only when this browser session completed a
 * second-factor check within the last 15 minutes. Fails closed.
 */
export async function requireRecentMfa(options?: {
  maxAgeMs?: number;
  /** Page to return to after verifying. */
  next?: string | null;
  now?: Date;
}): Promise<RecentMfaResult> {
  const user = await getCurrentUser();

  if (!user) {
    return {
      ok: false,
      reason: "not_signed_in",
      message: "Sign in again to continue.",
      href: "/login",
    };
  }

  // Organisation has two-step verification switched off (testing).
  if (!(await isMfaEnforced(user.organizationId))) {
    return { ok: true };
  }

  if (!user.mfaEnrolled) {
    return {
      ok: false,
      reason: "not_enrolled",
      message:
        "This action needs two-step verification. Set up an authenticator app under Account → Security, then try again.",
      href: options?.next
        ? `${MFA_SETUP_PATH}?next=${encodeURIComponent(options.next)}`
        : MFA_SETUP_PATH,
    };
  }

  if (
    !isStepUpFresh(
      user.sessionMfaVerifiedAt,
      options?.now,
      options?.maxAgeMs ?? STEP_UP_MAX_AGE_MS,
    )
  ) {
    return {
      ok: false,
      reason: "stale",
      message:
        "Confirm it's you first: enter a code from your authenticator app (Account → Security → Verify), then try again. Verification lasts 15 minutes.",
      href: stepUpVerifyHref(options?.next),
    };
  }

  return { ok: true };
}

/**
 * Route-handler form of the step-up gate for downloads that unmask bank
 * account numbers: returns a 303 to the verify page (which comes back to
 * this URL), or null when the session is freshly verified.
 */
export async function stepUpRedirectForDownload(
  request: Request,
): Promise<Response | null> {
  const url = new URL(request.url);
  const result = await requireRecentMfa({
    next: `${url.pathname}${url.search}`,
  });

  if (result.ok) {
    return null;
  }

  return relativeRedirect(result.href, 303);
}
