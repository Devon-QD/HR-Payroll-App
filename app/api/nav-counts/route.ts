import { NextResponse } from "next/server";

import { withRequestMemo } from "@/src/lib/request-memo";
import { getNavCounts } from "@/src/modules/communication/nav-counts/get-nav-counts";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, private" } as const;

/** Sidebar counts for the signed-in person (counts only). */
export async function GET() {
  const counts = await withRequestMemo(() => getNavCounts()).catch(() => null);
  if (!counts) return NextResponse.json({ error: "unauthenticated" }, { status: 401, headers: NO_STORE });
  return NextResponse.json(counts, { headers: NO_STORE });
}
