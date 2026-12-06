import { NextResponse } from "next/server";

import { getRegistryViewer, hasWorkspaceAccess } from "@/src/modules/registry/data/registry-access";
import { searchReferencesLive } from "@/src/modules/registry/data/get-registry";

export const dynamic = "force-dynamic";

/** Cmd+K reference search: visible, non-confidential records only. */
export async function GET(request: Request) {
  const viewer = await getRegistryViewer();
  if (!viewer || !viewer.settings.enabled || !hasWorkspaceAccess(viewer)) {
    return NextResponse.json({ error: "not_found", references: [] }, { status: 404 });
  }
  const query = new URL(request.url).searchParams.get("query")?.trim() ?? "";
  if (!query) return NextResponse.json({ references: [] });
  try {
    return NextResponse.json({ references: await searchReferencesLive(viewer, query) });
  } catch (error) {
    console.error("GET /api/registry/search failed:", error instanceof Error ? error.name : "unknown");
    return NextResponse.json({ error: "search_failed", references: [] }, { status: 500 });
  }
}
