"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { readThanks, THANKS_PER_DAY } from "@/src/lib/celebrations";
import { celebrationsAllowed, getCelebrations } from "@/src/modules/appearance/data/get-celebrations";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";
import { anniversaryNoteId, currentAnniversary, findPeopleToThank, personToThank, type ThanksPerson } from "@/src/modules/hr/data/get-kind-notes";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

export type KindNoteState = { status: "idle" | "success" | "error"; message: string };

const OFF = "Thanks are turned off in your organisation.";

async function signedIn() {
  const [actor, user] = await Promise.all([requireActor(), getCurrentUser()]);
  if (!actor.ok || !user || user.employee?.workforceCategory === "BOARD") return null;
  return { userId: user.id, organizationId: user.organizationId, employeeId: actor.actor.employeeId ?? null, name: `${user.firstName} ${user.lastName}`.trim() };
}

function refresh() {
  revalidatePath("/me");
  revalidatePath("/me/thanks");
}

export async function searchPeopleToThank(query: string): Promise<ThanksPerson[]> {
  const viewer = await signedIn();
  if (!viewer || typeof query !== "string" || !(await celebrationsAllowed(viewer.organizationId))) return [];
  return findPeopleToThank(viewer, query);
}

/** A short private note. Only the receiver sees it; the notice never repeats what it says. */
export async function sendThanks(_previous: KindNoteState, formData: FormData): Promise<KindNoteState> {
  const viewer = await signedIn();
  if (!viewer) return { status: "error", message: "Sign in again, then try once more." };
  if (!(await celebrationsAllowed(viewer.organizationId))) return { status: "error", message: OFF };
  const to = await personToThank(viewer, String(formData.get("toUserId") ?? ""));
  if (!to) return { status: "error", message: "Choose who to thank." };
  const read = readThanks(String(formData.get("message") ?? ""));
  if (!read.ok) return { status: "error", message: read.message };
  const today = await prisma.kindNote.count({ where: { fromUserId: viewer.userId, createdAt: { gte: new Date(Date.now() - 86_400_000) } } });
  if (today >= THANKS_PER_DAY) return { status: "error", message: `You have sent ${THANKS_PER_DAY} thank-you notes in a day. Send the rest tomorrow.` };
  const note = await prisma.kindNote.create({
    data: { organizationId: viewer.organizationId, kind: "THANKS", toUserId: to.userId, fromUserId: viewer.userId, message: read.message },
    select: { id: true },
  });
  // Someone who turned these off still has the note, but is not told about it.
  if ((await getCelebrations(viewer.organizationId, to.userId)).on) {
    await createSystemNotification({
      title: `${viewer.name} said thanks`,
      message: "They sent you a private note.",
      moduleKey: "hr",
      actionUrl: "/me/thanks",
      relatedType: "KindNote",
      relatedId: note.id,
      recipients: [{ userId: to.userId }],
    });
  }
  refresh();
  return { status: "success", message: `Sent to ${to.name}.` };
}

/** What the receiver does with their own note: show it, stop showing it, put it away, or delete it. */
export async function changeKindNote(_previous: KindNoteState, formData: FormData): Promise<KindNoteState> {
  const viewer = await signedIn();
  if (!viewer) return { status: "error", message: "Sign in again, then try once more." };
  const id = String(formData.get("id") ?? "");
  const change = String(formData.get("change") ?? "");
  if (change === "share" && !(await celebrationsAllowed(viewer.organizationId))) return { status: "error", message: OFF };
  const now = new Date();

  // An anniversary has no row until its owner does something with it.
  if (id.startsWith("anniversary-") && viewer.employeeId && (change === "share" || change === "seen")) {
    const found = await currentAnniversary(viewer.employeeId);
    if (found && anniversaryNoteId(viewer.userId, found.date) === id) {
      await prisma.kindNote.createMany({
        data: [{ id, organizationId: viewer.organizationId, kind: "ANNIVERSARY", toUserId: viewer.userId, years: found.years, seenAt: now }],
        skipDuplicates: true,
      });
    }
  }

  const mine = { id, toUserId: viewer.userId };
  if (change === "remove") {
    const row = await prisma.kindNote.findFirst({ where: mine, select: { kind: true } });
    // An anniversary is only un-shared: without its row it would come back.
    if (row?.kind === "ANNIVERSARY") await prisma.kindNote.updateMany({ where: mine, data: { sharedAt: null } });
    else if (row) {
      await prisma.$transaction([
        prisma.notification.deleteMany({ where: { relatedType: "KindNote", relatedId: id } }),
        prisma.kindNote.deleteMany({ where: mine }),
      ]);
    }
    refresh();
    return { status: "success", message: "Deleted." };
  }
  const data = change === "share" ? { sharedAt: now, seenAt: now } : change === "unshare" ? { sharedAt: null } : change === "seen" ? { seenAt: now } : null;
  if (!data) return { status: "error", message: "Nothing was changed." };
  const { count } = await prisma.kindNote.updateMany({ where: mine, data });
  refresh();
  if (count === 0) return { status: "error", message: "This note is no longer there." };
  return { status: "success", message: change === "share" ? "Your department can see it for 30 days." : change === "unshare" ? "Only you can see it now." : "Put away." };
}

/** "Show small celebrations", for the signed-in person only. */
export async function setMyCelebrations(_previous: KindNoteState, formData: FormData): Promise<KindNoteState> {
  const viewer = await signedIn();
  if (!viewer) return { status: "error", message: "Sign in again, then try once more." };
  const celebrations = formData.get("celebrations") === "on";
  await prisma.userHomeLayout.upsert({ where: { userId: viewer.userId }, update: { celebrations }, create: { userId: viewer.userId, celebrations } });
  refresh();
  return { status: "success", message: celebrations ? "Small celebrations are on for you." : "Small celebrations are off for you." };
}
