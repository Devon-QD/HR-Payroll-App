import { NextResponse } from "next/server";

import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { PAYROLL_VIEW_CAPABILITIES } from "@/src/modules/auth/lib/capability-check";
import { searchPayRunsLive } from "@/src/modules/payroll/data/search-pay-runs-live";

export const dynamic = "force-dynamic";

/**
 * Live pay-run search for Cmd+K (run number / period name).
 */
export async function GET(request: Request) {
  if (!(await isFeatureEnabled("payroll"))) {
    return NextResponse.json({ error: "not_found", runs: [] }, { status: 404 });
  }

  const capabilities = await getUserCapabilities();

  if (!capabilities?.canAny(...PAYROLL_VIEW_CAPABILITIES)) {
    return NextResponse.json({ error: "forbidden", runs: [] }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const query = searchParams.get("query")?.trim() ?? "";

  if (!query) {
    return NextResponse.json({ runs: [] });
  }

  try {
    const runs = await searchPayRunsLive(query, {
      actorUserId: capabilities.userId,
    });
    return NextResponse.json({ runs });
  } catch (error) {
    console.error("GET /api/payroll/runs/search failed:", error);
    return NextResponse.json(
      { error: "search_failed", runs: [] },
      { status: 500 },
    );
  }
}
