import { cookies } from "next/headers";

import {
  createSessionToken,
  parseSessionToken,
  SESSION_COOKIE_NAME,
  type SessionPayload,
} from "@/src/modules/auth/lib/session";

/**
 * `Secure` cookies are discarded by browsers on http:// origins other than
 * localhost. Production on this LAN is http:// (see AUTH_COOKIE_SECURE in the
 * compose stack). When the flag is unset, keep the previous production default.
 */
export function sessionCookieSecure(): boolean {
  const flag = process.env.AUTH_COOKIE_SECURE?.trim().toLowerCase();

  if (flag === "true" || flag === "1") {
    return true;
  }

  if (flag === "false" || flag === "0") {
    return false;
  }

  return process.env.NODE_ENV === "production";
}

function sessionCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: sessionCookieSecure(),
    path: "/",
    maxAge,
  };
}

export async function setSessionCookie(input: {
  sessionId: string;
  userId: string;
  expiresAt: number;
  mustChangePassword?: boolean;
}) {
  const cookieStore = await cookies();
  const maxAge = Math.max(0, input.expiresAt - Math.floor(Date.now() / 1000));
  cookieStore.set(
    SESSION_COOKIE_NAME,
    createSessionToken(input),
    sessionCookieOptions(maxAge),
  );
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  // Match Secure/Path so an HTTP browser actually drops the cookie.
  cookieStore.set(SESSION_COOKIE_NAME, "", sessionCookieOptions(0));
}

/** Verified cookie payload (signature + expiry only; revocation is checked in getCurrentUser). */
export async function readSessionToken(): Promise<SessionPayload | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    return parseSessionToken(token);
  } catch {
    // Scripts / background jobs have no Next request store.
    return null;
  }
}

export async function readSessionUserId(): Promise<string | null> {
  return (await readSessionToken())?.userId ?? null;
}
