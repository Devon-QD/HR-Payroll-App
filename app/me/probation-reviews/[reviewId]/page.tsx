import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ClipboardCheck, History } from "lucide-react";

import { PageShell } from "@/src/components/layout/page-shell";
import { CalmCard } from "@/src/components/record/detail";
import { Term } from "@/src/components/ui/term";
import { formatDisplayDate } from "@/src/lib/format";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { ProbationReviewForm } from "@/src/modules/hr/components/probation-review-form";
import { ReviewRecord } from "@/src/modules/hr/components/probation-review-summary";
import { getReviewPage } from "@/src/modules/hr/data/get-probation-plan";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Probation review" };
export const dynamic = "force-dynamic";

/** For the person named to do the review, who may have no access to People. */
export default async function ProbationReviewPage({ params }: { params: Promise<{ reviewId: string }> }) {
  const viewer = await requireAuthenticatedCapabilities();
  const { reviewId } = await params;
  const page = await getReviewPage(await requireSessionOrganizationId(), reviewId, { userId: viewer.userId, employeeId: viewer.employeeId, isHr: viewer.canAny("people.manage", "contracts.manage") });
  if (!page) notFound();
  return (
    <PageShell>
      <PeoplePageHeader title={page.review.label} description={`${page.name} · ${page.jobTitle} · due ${formatDisplayDate(page.review.dueOn)}${page.endsOn ? ` · probation to ${formatDisplayDate(page.endsOn)}` : ""}`} />
      <CalmCard
        icon={ClipboardCheck}
        title="This review"
        meta={
          <Term code="PROBATION" className="text-sm text-muted-foreground">
            What is probation?
          </Term>
        }
      >
        {page.review.done ? <ul><ReviewRecord review={page.review} /></ul>
          : page.live ? <div className="space-y-5">{page.notes ? <p className="whitespace-pre-line text-sm text-muted-foreground">{page.notes}</p> : null}<ProbationReviewForm page={page} /></div>
          : <p className="text-sm text-muted-foreground">This probation has already been decided, so there is nothing to do.</p>}
      </CalmCard>
      {page.earlier.length ? <CalmCard icon={History} title="Other reviews"><ul className="divide-y divide-border">{page.earlier.map((r) => <ReviewRecord key={r.id} review={r} />)}</ul></CalmCard> : null}
    </PageShell>
  );
}
