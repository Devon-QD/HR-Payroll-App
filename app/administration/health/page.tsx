import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { CalmCard } from "@/src/components/record/detail";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { prisma } from "@/lib/prisma";
import type { HealthProblem } from "@/src/modules/admin/lib/system-health";
import { getUserCapabilities } from "@/src/modules/auth/data/get-user-capabilities";
import { APP_TIME_ZONE } from "@/src/lib/today";

export const metadata: Metadata = {
  title: "System health",
};

export const dynamic = "force-dynamic";

function when(date: Date): string {
  return date.toLocaleString("en-GB", { timeZone: APP_TIME_ZONE, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

async function loadHealth() {
  const now = Date.now();
  const since = new Date(now - 7 * 86_400_000);
  const [latest, recent, weekTotal, weekOk] = await Promise.all([
    prisma.systemHealthCheck.findFirst({ orderBy: { checkedAt: "desc" } }),
    prisma.systemHealthCheck.findMany({ where: { ok: false }, orderBy: { checkedAt: "desc" }, take: 25 }),
    prisma.systemHealthCheck.count({ where: { checkedAt: { gte: since } } }),
    prisma.systemHealthCheck.count({ where: { checkedAt: { gte: since }, ok: true } }),
  ]);
  const stale = latest ? now - latest.checkedAt.getTime() > 40 * 60_000 : true;
  return { latest, recent, weekTotal, weekOk, stale };
}

/** Settings → System → System health: the last check and recent problems. */
export default async function SystemHealthPage() {
  const capabilities = await getUserCapabilities();
  if (!capabilities) redirect("/login");
  if (!capabilities.can("administration.view")) notFound();

  const { latest, recent, weekTotal, weekOk, stale } = await loadHealth();
  const latestProblems = (latest?.problems ?? []) as unknown as HealthProblem[];

  return (
    <SettingsSectionChrome
      title="System health"
      description="The app checks itself every 15 minutes: the virus scanner, free storage, its background jobs, and gaps that mean it was down. Administrators get a notice when something goes wrong and when it's fixed."
    >
      <div className="flex flex-col gap-4" data-testid="system-health">
        <CalmCard title="Now">
          {latest ? (
            <div className="space-y-2 text-sm">
              <p className="flex flex-wrap items-center gap-2">
                <Badge variant={latestProblems.length || stale ? "destructive" : "success"}>
                  {stale ? "No recent check" : latestProblems.length ? "Problem" : "All good"}
                </Badge>
                <span className="text-muted-foreground">Last checked {when(latest.checkedAt)}</span>
              </p>
              {latestProblems.length ? (
                <ul className="list-disc space-y-1 pl-5">
                  {latestProblems.map((problem) => (
                    <li key={problem.code}>{problem.message}</li>
                  ))}
                </ul>
              ) : null}
              {weekTotal ? (
                <p className="text-muted-foreground">
                  Last 7 days: {weekOk} of {weekTotal} checks passed.
                </p>
              ) : null}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              No checks yet. The first runs within 15 minutes of the app starting.
            </p>
          )}
        </CalmCard>

        <CalmCard title="Recent problems (30 days)">
          {recent.length === 0 ? (
            <p className="text-sm text-muted-foreground">None.</p>
          ) : (
            <ul className="flex flex-col divide-y text-sm">
              {recent.map((check) => (
                <li key={check.id} className="py-2">
                  <span className="text-xs text-muted-foreground">{when(check.checkedAt)}</span>
                  <ul className="mt-0.5 list-disc pl-5">
                    {((check.problems ?? []) as unknown as HealthProblem[]).map((problem) => (
                      <li key={problem.code}>{problem.message}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </CalmCard>
      </div>
    </SettingsSectionChrome>
  );
}
