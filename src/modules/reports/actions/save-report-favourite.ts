"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { REPORT_DEFINITIONS } from "@/src/modules/reports/lib/report-definitions";

export type SaveReportFavouriteResult = { ok: true } | { ok: false; message: string };

/** Keeps or removes a report in the signed-in person's own favourites. It grants no access. */
export async function saveReportFavourite(reportId: string, isFavourite: boolean): Promise<SaveReportFavouriteResult> {
  const actor = await requireActor();
  if (!actor.ok) return { ok: false, message: actor.message };
  // The arguments come from the browser, so their types are only a promise.
  if (!REPORT_DEFINITIONS.some((report) => report.id === reportId) || typeof isFavourite !== "boolean") {
    return { ok: false, message: "That report is not on the list." };
  }
  const userId = actor.actor.userId;
  await prisma.userReportMark.upsert({
    where: { userId_reportId: { userId, reportId } },
    update: { isFavourite },
    create: { userId, reportId, isFavourite },
  });
  revalidatePath("/reports");
  return { ok: true };
}
