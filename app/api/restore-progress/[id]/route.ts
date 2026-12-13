import { NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { isRestoreRunId, toRestoreProgress } from "@/src/modules/admin/lib/restore-progress";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

/**
 * How a restore is going, for the open progress window. Public (proxy.ts): the
 * restore signs everyone out part-way, so no session can follow it to the end.
 * The random run id is the key, and only the step, percentage and, when it
 * fails, the reason are given: no records or names.
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const run = isRestoreRunId(id)
    ? await prisma.backupRun.findFirst({
        where: { id, kind: "RESTORE" },
        select: { status: true, stage: true, progress: true, detail: true },
      })
    : null;
  if (!run) return NextResponse.json({ error: "not_found" }, { status: 404, headers: noStore });
  return NextResponse.json(toRestoreProgress(run), { headers: noStore });
}
