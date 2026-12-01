import { cookies } from "next/headers";

import {
  createMfaChallengeToken,
  MFA_CHALLENGE_COOKIE_NAME,
  MFA_CHALLENGE_MAX_AGE_SECONDS,
  parseMfaChallengeToken,
  type MfaChallengePayload,
} from "@/src/modules/auth/lib/mfa-challenge";
import { resolveSessionCookieSecure } from "@/src/modules/auth/lib/session-cookie-secure";

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: resolveSessionCookieSecure(),
    path: "/login",
    maxAge,
  };
}

export async function setMfaChallengeCookie(input: {
  userId: string;
  next: string;
}): Promise<void> {
  const cookieStore = await cookies();
  const { token } = createMfaChallengeToken(input);
  cookieStore.set(
    MFA_CHALLENGE_COOKIE_NAME,
    token,
    cookieOptions(MFA_CHALLENGE_MAX_AGE_SECONDS),
  );
}

export async function readMfaChallenge(): Promise<MfaChallengePayload | null> {
  try {
    const cookieStore = await cookies();
    return parseMfaChallengeToken(
      cookieStore.get(MFA_CHALLENGE_COOKIE_NAME)?.value,
    );
  } catch {
    return null;
  }
}

export async function clearMfaChallengeCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(MFA_CHALLENGE_COOKIE_NAME, "", cookieOptions(0));
}
