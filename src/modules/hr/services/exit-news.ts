/** What HR is told about an exit, once each. */
import { createHash } from "node:crypto";

import { NotificationSeverity } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { usersHolding } from "@/src/modules/communication/helpdesk/services/help-desk-directory";
import { staffOnlyEmployeeWhere } from "@/src/modules/hr/lib/staff-only";
import { createSystemNotification } from "@/src/modules/notifications/services/create-system-notification";

type News = { title: string; text: (name: string) => string; severity?: NotificationSeverity; /** The same key is told once. */ onceKey?: string };

/** Whoever runs the case, or everyone in HR when that person has left. Never the leaver. */
export async function tellExitOwner(caseId: string, news: News): Promise<void> {
  try {
    const row = await prisma.employeeOffboardingCase.findUnique({
      where: { id: caseId },
      select: { id: true, organizationId: true, owner: { select: { id: true, isActive: true, employeeId: true } }, employee: { select: { id: true, firstName: true, lastName: true, preferredName: true, user: { select: { id: true } } } } },
    });
    if (!row) return;
    const leaver = row.employee.user?.id;
    const to = row.owner?.isActive && row.owner.id !== leaver ? [row.owner.id] : (await usersHolding(row.organizationId, ["people.manage"])).map((p) => p.id).filter((id) => id !== leaver);
    if (to.length === 0) return;
    await createSystemNotification({
      ...(news.onceKey ? { id: `exit-${createHash("sha256").update(`${row.id}:${news.onceKey}`).digest("hex").slice(0, 24)}` } : {}),
      title: news.title, message: news.text(`${row.employee.preferredName?.trim() || row.employee.firstName} ${row.employee.lastName}`.trim()),
      severity: news.severity ?? NotificationSeverity.INFORMATION, moduleKey: "hr", actionUrl: `/people/employees/${row.employee.id}/lifecycle#offboarding`,
      relatedType: "EmployeeOffboardingCase", relatedId: row.id, recipients: to.map((userId) => ({ userId, sendEmail: false })),
    });
  } catch (error) {
    console.error(`[exit] HR could not be told about case ${caseId}:`, error);
  }
}

const RECENT_DAYS = 2;

/**
 * Equipment given to somebody after their exit began, or needed again, as one
 * message per person; and exits that were cleared or finished. Anything older
 * than two days is marked as told without a message, so an upgrade never
 * sends old news.
 */
export async function tellExitNews(): Promise<{ equipment: number; cases: number }> {
  const since = new Date(Date.now() - RECENT_DAYS * 86_400_000);
  const employee = staffOnlyEmployeeWhere();
  const items = await prisma.exitAssetItem.findMany({
    where: { announcedAt: null, case: { status: { in: ["OPEN", "CLEARED"] }, employee } },
    select: { id: true, caseId: true, assetNumber: true, name: true, state: true, heldSince: true, timesReopened: true },
    orderBy: { assetNumber: "asc" },
  });
  const claimed = new Map<string, typeof items>();
  for (const item of items) {
    const mine = await prisma.exitAssetItem.updateMany({ where: { id: item.id, announcedAt: null }, data: { announcedAt: new Date() } });
    if (mine.count === 1 && item.state === "OPEN" && item.heldSince >= since) claimed.set(item.caseId, [...(claimed.get(item.caseId) ?? []), item]);
  }
  for (const [caseId, list] of claimed) {
    await tellExitOwner(caseId, {
      title: "A leaver has been given equipment", severity: NotificationSeverity.WARNING,
      text: (name) => `${name} now has ${list.map((i) => `${i.assetNumber} (${i.name})`).join(", ")}. It was added to what they have to settle before they leave.`,
    });
  }
  const moved = await prisma.employeeOffboardingCase.findMany({
    where: { employee, OR: [{ status: "CLEARED", clearedAt: { gte: since } }, { status: "COMPLETED", completedAt: { gte: since } }] },
    select: { id: true, status: true, clearedAt: true, completedAt: true },
  });
  for (const row of moved) {
    const done = row.status === "COMPLETED";
    await tellExitOwner(row.id, {
      title: done ? "An exit is finished" : "A leaver is cleared", onceKey: `${row.status}:${(done ? row.completedAt : row.clearedAt)!.toISOString()}`,
      text: (name) => (done ? `Everything is settled for ${name}.` : `${name} is cleared. Other tasks on the exit are still open.`),
    });
  }
  return { equipment: claimed.size, cases: moved.length };
}
