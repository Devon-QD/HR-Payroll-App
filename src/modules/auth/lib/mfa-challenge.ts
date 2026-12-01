/**
 * Short-lived signed "password accepted, second factor pending" token.
 *
 * Sign-in does not create a session until the second factor passes: the
 * password step only issues this token (5 minutes, HttpOnly cookie). The
 * token alone grants nothing — `getCurrentUser` never reads it.
 */

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { resolveAuthCookiePrefix } from "./cookie-prefix";

export const MFA_CHALLENGE_COOKIE_NAME = `${resolveAuthCookiePrefix()}_mfa_challenge`;
export const MFA_CHALLENGE_MAX_AGE_SECONDS = 5 * 60;

export type MfaChallengePayload = {
  userId: string;
  /** Unix seconds. */
  expiresAt: number;
  /** Post-sign-in destination (already sanitised). */
  next: string;
  nonce: string;
};

function secret(): string {
  const value = process.env.AUTH_SECRET;

  if (!value || value.length < 16) {
    throw new Error("AUTH_SECRET is not configured.");
  }

  return value;
}

function sign(body: string, key: string): string {
  return createHmac("sha256", `mfa-challenge:${key}`)
    .update(body)
    .digest("base64url");
}

export function createMfaChallengeToken(
  input: Omit<MfaChallengePayload, "expiresAt" | "nonce"> & {
    nowMs?: number;
  },
): { token: string; payload: MfaChallengePayload } {
  const payload: MfaChallengePayload = {
    userId: input.userId,
    next: input.next,
    expiresAt:
      Math.floor((input.nowMs ?? Date.now()) / 1000) +
      MFA_CHALLENGE_MAX_AGE_SECONDS,
    nonce: randomBytes(12).toString("base64url"),
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");

  return { token: `${body}.${sign(body, secret())}`, payload };
}

export function parseMfaChallengeToken(
  token: string | null | undefined,
  nowMs: number = Date.now(),
): MfaChallengePayload | null {
  if (!token) {
    return null;
  }

  const [body, signature, extra] = token.split(".");

  if (!body || !signature || extra !== undefined) {
    return null;
  }

  let key: string;
  try {
    key = secret();
  } catch {
    return null;
  }

  const expected = Buffer.from(sign(body, key));
  const provided = Buffer.from(signature);

  if (
    expected.length !== provided.length ||
    !timingSafeEqual(expected, provided)
  ) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(body, "base64url").toString("utf8"),
    ) as Partial<MfaChallengePayload>;

    if (
      typeof payload.userId !== "string" ||
      typeof payload.expiresAt !== "number" ||
      typeof payload.next !== "string" ||
      typeof payload.nonce !== "string" ||
      payload.expiresAt * 1000 <= nowMs
    ) {
      return null;
    }

    return payload as MfaChallengePayload;
  } catch {
    return null;
  }
}
