import Link from "next/link";
import { Megaphone, Pin } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { formatDisplayDate } from "@/src/lib/format";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { AcknowledgeAnnouncementButton } from "@/src/modules/communication/announcements/components/acknowledge-button";
import { getAnnouncementHighlights } from "@/src/modules/communication/announcements/data/get-announcements";

/** Dashboard card: announcements to acknowledge first, then pinned and recent. */
export async function AnnouncementsDashboardPanel() {
  const user = await getCurrentUser();
  if (!user?.isActive) return null;
  let highlights;
  try {
    highlights = await getAnnouncementHighlights(user.id, user.organizationId);
  } catch (error) {
    console.error("[announcements] dashboard panel failed:", error);
    return null;
  }
  if (highlights.panel.length === 0) return null;

  return (
    <section className="rounded-xl border bg-card p-4 shadow-card sm:p-6" aria-labelledby="dashboard-announcements" data-testid="dashboard-announcements">
      <div className="flex items-center justify-between gap-2">
        <h2 id="dashboard-announcements" className="inline-flex items-center gap-2 text-base font-semibold text-heading">
          <Megaphone className="size-4 text-primary" aria-hidden />
          Announcements
        </h2>
        <Link href="/announcements?view=feed" className="text-sm font-medium text-primary underline-offset-4 hover:underline">
          All →
        </Link>
      </div>
      <ul className="mt-3 divide-y divide-border">
        {highlights.panel.map((a) => {
          const needsAck = a.requiresAcknowledgement && !a.acknowledged;
          return (
            <li key={a.id} className="space-y-1.5 py-3 first:pt-0 last:pb-0">
              <div className="flex items-start gap-2">
                <Link href={`/announcements/${a.id}`} className="min-w-0 flex-1 font-semibold text-heading underline-offset-4 hover:underline">
                  {a.title}
                </Link>
                {a.pinned ? <Pin className="mt-1 size-3.5 shrink-0 text-muted-foreground" aria-label="Pinned" /> : null}
              </div>
              <p className="text-[0.8125rem] text-muted-foreground">
                {needsAck
                  ? a.acknowledgeBy
                    ? `Please read and acknowledge by ${formatDisplayDate(a.acknowledgeBy)}.`
                    : "Please read and acknowledge."
                  : a.excerpt}
              </p>
              {needsAck ? (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {a.reacknowledge ? <Badge variant="warning">Changed</Badge> : null}
                  <Link href={`/announcements/${a.id}`} className="text-sm font-medium text-primary underline-offset-4 hover:underline">
                    Read
                  </Link>
                  <AcknowledgeAnnouncementButton announcementId={a.id} acknowledged={false} size="sm" />
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
