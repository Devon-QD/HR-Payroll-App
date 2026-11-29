import { cookies } from "next/headers";

import {
  createSessionToken,
  parseSessionToken,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
  type SessionOptions,
} from "@/src/modules/auth/lib/session";
import { resolveSessionCookieSecure } from "@/src/modules/auth/lib/session-cookie-secure";

export { resolveSessionCookieSecure } from "@/src/modules/auth/lib/session-cookie-secure";

export async function setSessionCookie(
  userId: string,
  options: SessionOptions = {},
) {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, createSessionToken(userId, options), {
    httpOnly: true,
    sameSite: "lax",
    secure: resolveSessionCookieSecure(),
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

export async function readSessionUserId(): Promise<string | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    const session = parseSessionToken(token);
    return session?.userId ?? null;
  } catch {
    // Scripts / background jobs have no Next request store.
    return null;
  }
}
