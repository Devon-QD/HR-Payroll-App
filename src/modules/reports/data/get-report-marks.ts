import "server-only";

import { prisma } from "@/lib/prisma";

export type ReportMark = { reportId: string; isFavourite: boolean; openedAt: Date | null };

/** This person's favourite reports and when they last opened each. */
export async function getReportMarks(userId: string): Promise<ReportMark[]> {
  try {
    return await prisma.userReportMark.findMany({
      where: { userId },
      select: { reportId: true, isFavourite: true, openedAt: true },
    });
  } catch (error) {
    // Only decides what is shown first; never take Reports down over it.
    console.error("Unable to load the report favourites:", error);
    return [];
  }
}
