import { NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { filterReportsForCapabilities } from "@/src/modules/reports/lib/report-definitions";

export const dynamic = "force-dynamic";

/** Notes that the signed-in person opened a report, for "Opened yesterday" on Reports. */
export async function POST(request: Request) {
  const capabilities = await getUserCapabilities();
  if (!capabilities) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { path?: unknown } | null;
  const report = filterReportsForCapabilities(capabilities).find((one) => one.href === body?.path);
  if (!report) return new NextResponse(null, { status: 204 });
  const key = { userId: capabilities.userId, reportId: report.id };
  const openedAt = new Date();
  await prisma.userReportMark.upsert({
    where: { userId_reportId: key },
    update: { openedAt },
    create: { ...key, openedAt },
  });
  return new NextResponse(null, { status: 204 });
}
