"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { LOOK_STEPS, SKIPPED, cleanGettingStarted, isLookStep } from "@/src/modules/hr/lib/getting-started";

/** The signed-in person's own list only. It changes no record. */
async function remember(value: string): Promise<void> {
  const actor = await requireActor();
  if (!actor.ok) redirect("/login");
  const userId = actor.actor.userId;
  await prisma.$transaction(async (tx) => {
    const row = await tx.userHomeLayout.findUnique({ where: { userId }, select: { gettingStarted: true } });
    const next = cleanGettingStarted([...(row?.gettingStarted ?? []), value]);
    await tx.userHomeLayout.upsert({ where: { userId }, update: { gettingStarted: next }, create: { userId, gettingStarted: next } });
  });
  revalidatePath("/me");
}

/** "Show me": ticks the step and opens its page. */
export async function openGettingStartedStep(formData: FormData): Promise<void> {
  const step = formData.get("step");
  if (!isLookStep(step)) redirect("/me");
  await remember(step);
  redirect(LOOK_STEPS[step]);
}

/** "Skip for now". Guides brings it back. */
export async function skipGettingStarted(): Promise<void> {
  await remember(SKIPPED);
  redirect("/me");
}
