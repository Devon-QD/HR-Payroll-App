import { statfs } from "node:fs/promises";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { UPLOADS_ROOT } from "@/src/lib/stored-file";
import { scanBytes, scannerConfig } from "@/src/lib/virus-scan";
import {
  diskProblem,
  downtimeProblem,
  gapMinutes,
  HEALTH_RETENTION_DAYS,
  type HealthProblem,
  healthChanges,
} from "@/src/modules/admin/lib/system-health";
import { notifyWithPreferences } from "@/src/modules/communication/inbox/services/notification-preference-service";
import { findUsersWithPermission } from "@/src/modules/hr/data/find-users-with-permission";

/**
 * Runs at the end of every scheduler pass: checks the virus scanner, free
 * space on the uploads storage and the other jobs in this pass, notices a
 * gap since the last check (the app was down or restarted), records the
 * result, and tells administrators about new and cleared problems.
 */
export async function runSystemHealthCheck(input: { failedJobs: string[] }, now = new Date()) {
  const problems: HealthProblem[] = [];

  const scanner = scannerConfig();
  if (scanner) {
    try {
      const result = await scanBytes(new TextEncoder().encode("health check"), { ...scanner, timeoutMs: 10_000 });
      if (result.status !== "clean") {
        problems.push({ code: "SCANNER_DOWN", message: "The virus scanner gave an unexpected answer; uploads may be refused." });
      }
    } catch {
      problems.push({ code: "SCANNER_DOWN", message: "The virus scanner isn't answering, so uploads are paused." });
    }
  }

  try {
    const fs = await statfs(UPLOADS_ROOT);
    const problem = diskProblem(fs.bavail * fs.bsize, fs.blocks * fs.bsize);
    if (problem) problems.push(problem);
  } catch {
    // No uploads directory yet (fresh install): nothing to measure.
  }

  if (input.failedJobs.length) {
    problems.push({ code: "JOBS_FAILED", message: `Background jobs failed: ${input.failedJobs.join(", ")}.` });
  }

  const previous = await prisma.systemHealthCheck.findFirst({ orderBy: { checkedAt: "desc" } });
  const gap = gapMinutes(previous?.checkedAt ?? null, now);
  const downtime = downtimeProblem(gap, previous?.checkedAt ?? null);
  if (downtime) problems.push(downtime);

  await prisma.systemHealthCheck.create({
    data: { checkedAt: now, ok: problems.length === 0, problems: problems as unknown as Prisma.InputJsonValue, gapMinutes: gap },
  });
  await prisma.systemHealthCheck.deleteMany({
    where: { checkedAt: { lt: new Date(now.getTime() - HEALTH_RETENTION_DAYS * 86_400_000) } },
  });

  const { appeared, cleared } = healthChanges((previous?.problems ?? []) as unknown as HealthProblem[], problems);
  if (appeared.length || cleared.length) {
    const organizations = await prisma.organization.findMany({ select: { id: true } });
    const admins = (
      await Promise.all(organizations.map((org) => findUsersWithPermission(org.id, "administration.manage")))
    ).flat();
    const userIds = [...new Set(admins.map((user) => user.id))];
    for (const problem of appeared) {
      await notifyWithPreferences({
        type: "system",
        userIds,
        title: problem.code === "DOWNTIME" ? "The app was unavailable" : "System problem",
        message: problem.message,
        actionUrl: "/administration/health",
        relatedType: "SystemHealth",
        relatedId: `${problem.code}:${now.toISOString()}`,
        severity: "WARNING",
        email: {
          subject: problem.code === "DOWNTIME" ? "HR app: it was unavailable" : "HR app: system problem",
          textBody: problem.message,
          bodyHtml: `<p>${problem.message}</p>`,
          actionLabel: "Open system health",
        },
      }).catch((error) => console.error("[health] notify failed:", error));
    }
    for (const problem of cleared) {
      await notifyWithPreferences({
        type: "system",
        userIds,
        title: "System problem resolved",
        message: `Resolved: ${problem.message}`,
        actionUrl: "/administration/health",
        relatedType: "SystemHealth",
        relatedId: `${problem.code}:cleared:${now.toISOString()}`,
      }).catch((error) => console.error("[health] notify failed:", error));
    }
  }

  return { ok: problems.length === 0, problems: problems.map((problem) => problem.code), gapMinutes: gap };
}
