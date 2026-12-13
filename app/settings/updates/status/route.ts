import { NextResponse } from "next/server";

import { appConfig } from "@/src/config/app.config";
import { getLatestUpdateRun } from "@/src/modules/admin/data/app-updates";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";

export const dynamic = "force-dynamic";

/** How the update is going, for the open Updates page while the app restarts under it. */
export async function GET() {
  const actor = await requireActor("administration.view");
  if (!actor.ok) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  return NextResponse.json(
    { version: `v${appConfig.version}`, run: await getLatestUpdateRun() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
