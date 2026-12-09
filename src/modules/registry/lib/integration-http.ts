import { NextResponse } from "next/server";

import { resolveRequestOrigin } from "@/src/modules/assets/lib/asset-qr";
import { authenticateApiKey, type ApiCaller, type ApiScope } from "@/src/modules/registry/services/registry-integration";
import { RegistryError } from "@/src/modules/registry/services/registry-service";

/** Calls per key per minute (per app instance). */
export const API_RATE_LIMIT = 120;
const windows = new Map<string, { start: number; count: number }>();

export function rateLimited(keyId: string, now = Date.now()): boolean {
  const current = windows.get(keyId);
  if (!current || now - current.start >= 60_000) {
    windows.set(keyId, { start: now, count: 1 });
    return false;
  }
  current.count += 1;
  return current.count > API_RATE_LIMIT;
}

const NO_STORE = { "Cache-Control": "no-store" };

export function apiJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

/** Authenticates the key for `scope`, then runs `handle`; errors come back as JSON. */
export async function withApiKey(
  request: Request,
  scope: ApiScope,
  handle: (caller: ApiCaller, origin: string) => Promise<Response>,
): Promise<Response> {
  try {
    const auth = await authenticateApiKey(request.headers.get("authorization"), scope);
    if (!auth.ok) return apiJson({ error: auth.error }, auth.status);
    if (rateLimited(auth.caller.keyId)) {
      return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { ...NO_STORE, "Retry-After": "60" } });
    }
    const origin = (await resolveRequestOrigin(request.headers)) ?? new URL(request.url).origin;
    return await handle(auth.caller, origin);
  } catch (error) {
    if (error instanceof RegistryError) return apiJson({ error: "bad_request", message: error.message }, 400);
    console.error("Registry integration API failed:", error instanceof Error ? error.name : "unknown");
    return apiJson({ error: "server_error" }, 500);
  }
}

export function requestMeta(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
  return { ipAddress: forwarded, userAgent: request.headers.get("user-agent")?.slice(0, 255) ?? null, clientHostName: null };
}
