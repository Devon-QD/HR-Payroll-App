import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Heart, Inbox, Settings2, Users } from "lucide-react";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard } from "@/src/components/record/detail";
import { getCelebrations } from "@/src/modules/appearance/data/get-celebrations";
import { getCurrentUser } from "@/src/modules/auth/data/get-current-user";
import { KindNoteList, MyCelebrationsSwitch, SayThanksForm } from "@/src/modules/hr/components/kind-notes";
import { getThanksPage, personToThank } from "@/src/modules/hr/data/get-kind-notes";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Thanks" };
export const dynamic = "force-dynamic";

/** Private thank-you notes, and each person's own switch for small celebrations. */
export default async function ThanksPage({ searchParams }: { searchParams: Promise<{ to?: string }> }) {
  const [capabilities, user, { to }] = await Promise.all([requireAuthenticatedCapabilities(), getCurrentUser(), searchParams]);
  if (!user) redirect("/login?next=/me/thanks");
  if (user.employee?.workforceCategory === "BOARD") notFound();
  const viewer = { userId: user.id, organizationId: user.organizationId, employeeId: capabilities.employeeId ?? null };
  const [celebrations, data, person] = await Promise.all([
    getCelebrations(user.organizationId, user.id),
    getThanksPage(viewer),
    typeof to === "string" ? personToThank(viewer, to) : null,
  ]);
  return (
    <PageShell size="md">
      <PageHeader title="Thanks" description="A short private note to someone who helped." icon={Heart} />
      {celebrations.allowed ? (
        <CalmCard icon={Heart} title="Say thanks">
          <SayThanksForm key={person?.userId ?? "anyone"} initial={person} />
        </CalmCard>
      ) : (
        <p className="text-sm text-muted-foreground">Thanks are turned off in your organisation. Notes you already have stay here.</p>
      )}
      <CalmCard icon={Inbox} title="To you" data-testid="thanks-received">
        {data.received.length > 0 ? <KindNoteList notes={data.received} view="mine" canShare={celebrations.allowed && data.hasDepartment} /> : <p className="text-sm text-muted-foreground">No notes yet.</p>}
      </CalmCard>
      {celebrations.allowed && data.team.length > 0 ? (
        <CalmCard icon={Users} title="Shared in your department" data-testid="thanks-team">
          <KindNoteList notes={data.team} view="team" />
        </CalmCard>
      ) : null}
      {data.sent.length > 0 ? (
        <CalmCard icon={Heart} title="From you" data-testid="thanks-sent">
          <KindNoteList notes={data.sent} view="sent" />
        </CalmCard>
      ) : null}
      {celebrations.allowed ? (
        <CalmCard icon={Settings2} title="Your choice">
          <MyCelebrationsSwitch on={celebrations.mine} />
        </CalmCard>
      ) : null}
    </PageShell>
  );
}
