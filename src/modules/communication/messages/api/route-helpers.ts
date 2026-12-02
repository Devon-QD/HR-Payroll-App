import { NextResponse } from "next/server";

import {
  getMessagingViewer,
  type MessagingViewer,
  MessagesError,
} from "@/src/modules/communication/messages/services/messages-service";

/**
 * Shared wrapper for the /api/messages route handlers.
 *
 *   * 404 whenever the feature is off, the caller may not use messages, or
 *     (inside the handler) the conversation is not theirs — the same answer
 *     in every case, so nobody can probe which conversations exist.
 *   * Writes accept JSON only and refuse cross-site requests (CSRF).
 *   * Errors are never logged with request content.
 *   * Responses are never cached.
 */
const NO_STORE = { "Cache-Control": "no-store, private" } as const;

export function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

export const notFoundResponse = () => json({ error: "not_found" }, 404);

export async function withViewer(
  request: Request,
  handler: (viewer: MessagingViewer, body: Record<string, unknown>) => Promise<Response>,
): Promise<Response> {
  const viewer = await getMessagingViewer().catch(() => null);
  if (!viewer) return notFoundResponse();

  let body: Record<string, unknown> = {};
  if (request.method !== "GET" && request.method !== "HEAD") {
    if (request.headers.get("sec-fetch-site") === "cross-site") return json({ error: "forbidden" }, 403);
  }
  if (request.method === "POST" || request.method === "PUT" || request.method === "PATCH") {
    const type = request.headers.get("content-type") ?? "";
    if (!type.toLowerCase().startsWith("application/json")) return json({ error: "json_required" }, 415);
    try {
      const parsed: unknown = await request.json();
      body = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
    } catch {
      return json({ error: "invalid_json" }, 400);
    }
  }

  try {
    return await handler(viewer, body);
  } catch (error) {
    if (error instanceof MessagesError) {
      return error.status === 404 ? notFoundResponse() : json({ error: error.message }, error.status);
    }
    // Name only: an error object could carry request data.
    console.error("messages API failed:", error instanceof Error ? error.name : "unknown");
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
}
