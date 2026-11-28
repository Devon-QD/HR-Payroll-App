import { NextResponse } from "next/server";

import { checkAssetsViewAccess } from "@/src/modules/assets/data/require-assets-access";
import { searchAssetsLive } from "@/src/modules/assets/data/search-assets-live";

export const dynamic = "force-dynamic";

/**
 * Live asset register search for Cmd+K (tag / number / serial / model).
 */
export async function GET(request: Request) {
  const access = await checkAssetsViewAccess();

  if (!access.ok) {
    const status = access.status === 404 ? 404 : access.status;
    return NextResponse.json({ error: "forbidden", assets: [] }, { status });
  }

  const { searchParams } = new URL(request.url);
  const query = searchParams.get("query")?.trim() ?? "";

  if (!query) {
    return NextResponse.json({ assets: [] });
  }

  try {
    const assets = await searchAssetsLive(query);
    return NextResponse.json({ assets });
  } catch (error) {
    console.error("GET /api/assets/search failed:", error);
    return NextResponse.json(
      { error: "search_failed", assets: [] },
      { status: 500 },
    );
  }
}
