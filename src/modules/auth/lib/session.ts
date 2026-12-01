import { createHmac, timingSafeEqual } from "node:crypto";
import { resolveAuthCookiePrefix } from "./cookie-prefix";

export const SESSION_COOKIE_NAME = `${resolveAuthCookiePrefix()}_session`;
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 12;

/**
 * Signed cookie payload. The signature proves the cookie was issued by this
 * server; `sessionId` points at a `UserSession` row so every sign-in is its own
 * revocable session (many devices / tabs / browsers per user are fine).
 */
export type SessionPayload = {
  sessionId: string;
  userId: string;
  expiresAt: number;
  mustChangePassword: boolean;
};

export type SessionTokenInput = {
  sessionId: string;
  userId: string;
  expiresAt: number;
  mustChangePassword?: boolean;
};

function requireSessionSecret(): string {
  const secret = process.env.AUTH_SECRET;

  if (!secret || secret.length < 16) {
    throw new Error(
      "AUTH_SECRET is not configured. Add a secret of at least 16 characters to .env.",
    );
  }

  return secret;
}

function sign(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

export function sessionExpiryFromNow(): number {
  return Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS;
}

export function createSessionToken(input: SessionTokenInput): string {
  const secret = requireSessionSecret();
  const mustChangePassword = input.mustChangePassword ? "1" : "0";
  const body = `${input.sessionId}.${input.userId}.${input.expiresAt}.${mustChangePassword}`;
  return `${body}.${sign(body, secret)}`;
}

type SessionParts = {
  sessionId: string;
  userId: string;
  expiresAtRaw: string;
  mustChangePasswordRaw: string;
  signature: string;
  body: string;
};

function parseSessionParts(token: string): SessionParts | null {
  const parts = token.split(".");

  // Format: sessionId.userId.expiresAt.mustChangePassword.signature
  if (parts.length !== 5) {
    return null;
  }

  const [sessionId, userId, expiresAtRaw, mustChangePasswordRaw, signature] =
    parts;

  if (
    !sessionId ||
    !userId ||
    !expiresAtRaw ||
    (mustChangePasswordRaw !== "0" && mustChangePasswordRaw !== "1") ||
    !signature
  ) {
    return null;
  }

  return {
    sessionId,
    userId,
    expiresAtRaw,
    mustChangePasswordRaw,
    signature,
    body: `${sessionId}.${userId}.${expiresAtRaw}.${mustChangePasswordRaw}`,
  };
}

function toPayload(parts: SessionParts): SessionPayload | null {
  const expiresAt = Number(parts.expiresAtRaw);

  if (!Number.isFinite(expiresAt) || expiresAt * 1000 <= Date.now()) {
    return null;
  }

  return {
    sessionId: parts.sessionId,
    userId: parts.userId,
    expiresAt,
    mustChangePassword: parts.mustChangePasswordRaw === "1",
  };
}

export function parseSessionToken(
  token: string | undefined | null,
): SessionPayload | null {
  if (!token) {
    return null;
  }

  const secret = process.env.AUTH_SECRET;

  if (!secret || secret.length < 16) {
    return null;
  }

  const parts = parseSessionParts(token);

  if (!parts) {
    return null;
  }

  const provided = Buffer.from(parts.signature);
  const expected = Buffer.from(sign(parts.body, secret));

  if (
    provided.length !== expected.length ||
    !timingSafeEqual(provided, expected)
  ) {
    return null;
  }

  return toPayload(parts);
}

/** Length-independent constant-time string compare (edge runtime has no timingSafeEqual). */
function constantTimeEqual(left: string, right: string): boolean {
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);

  for (let index = 0; index < length; index += 1) {
    diff |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  }

  return diff === 0;
}

/**
 * Edge-safe signature check using Web Crypto (for proxy.ts). This only proves
 * the cookie is authentic and unexpired — revocation is enforced on the Node
 * side in `getCurrentUser`, which looks the session row up.
 */
export async function parseSessionTokenEdge(
  token: string | undefined | null,
  secret: string,
): Promise<SessionPayload | null> {
  if (!token || !secret) {
    return null;
  }

  const parts = parseSessionParts(token);

  if (!parts) {
    return null;
  }

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    {
      name: "HMAC",
      hash: "SHA-256",
    },
    false,
    ["sign"],
  );

  const signed = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(parts.body),
  );

  if (!constantTimeEqual(arrayBufferToBase64Url(signed), parts.signature)) {
    return null;
  }

  return toPayload(parts);
}

function arrayBufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/g, "");
}
