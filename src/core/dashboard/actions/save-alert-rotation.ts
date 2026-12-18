"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { parseAlertRotation, type AlertRotation } from "@/src/core/dashboard/alert-rotation";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";

export type SaveAlertRotationResult = { ok: true } | { ok: false; message: string };

/**
 * Which alerts take turns on the signed-in person's own Home (Customise Home).
 * A personal display choice: it changes no record and grants no access.
 */
export async function saveAlertRotation(choice: AlertRotation): Promise<SaveAlertRotationResult> {
  const actor = await requireActor();
  if (!actor.ok) return { ok: false, message: actor.message };
  // The argument comes from the browser: keep only what is known.
  const alertRotation = parseAlertRotation(choice);
  const userId = actor.actor.userId;
  await prisma.userHomeLayout.upsert({
    where: { userId },
    update: { alertRotation },
    create: { userId, alertRotation },
  });
  revalidatePath("/");
  return { ok: true };
}
