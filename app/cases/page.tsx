import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MessageSquareLock, Scale } from "lucide-react";

import { Button } from "@/components/ui/button";

import { PageSection } from "@/src/components/layout/page-section";
import { PageShell } from "@/src/components/layout/page-shell";
import { PageHeader } from "@/src/components/layout/page-header";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { cn } from "@/lib/utils";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { NewCaseDrawer } from "@/src/modules/cases/components/case-forms";
import { CaseList } from "@/src/modules/cases/components/case-list";
import { getCasesPage } from "@/src/modules/cases/data/get-cases";
import { isOpen } from "@/src/modules/cases/lib/case-rules";

export const metadata: Metadata = { title: "Cases" };
export const dynamic = "force-dynamic";

/** Grievances start as a confidential HR request; HR can open a formal case from it. */
const GRIEVANCE_REQUEST_HREF = "/messages/r/new?desk=HR&category=CONFIDENTIAL_GRIEVANCE";

const VIEWS = [
  { key: "open", label: "Open" },
  { key: "disciplinary", label: "Disciplinary" },
  { key: "grievance", label: "Grievances" },
  { key: "warnings", label: "Live warnings" },
  { key: "closed", label: "Closed" },
] as const;

/**
 * Disciplinary and grievance cases. HR (cases.manage) sees every case they
 * are not part of; staff see their own cases and raise grievances here.
 */
export default async function CasesPage({ searchParams }: { searchParams: Promise<{ view?: string; new?: string }> }) {
  const [capabilities, query] = await Promise.all([requireAuthenticatedCapabilities(), searchParams]);
  const page = await getCasesPage(capabilities);
  if (!page) notFound();
  if (!page.canManage && !page.isStaff) notFound();

  const view = VIEWS.some((v) => v.key === query.view) ? query.view! : "open";
  const shown = page.cases.filter((c) => {
    if (view === "open") return isOpen(c.stage);
    if (view === "disciplinary") return c.type === "DISCIPLINARY" && isOpen(c.stage);
    if (view === "grievance") return c.type === "GRIEVANCE" && isOpen(c.stage);
    if (view === "warnings") return c.liveWarning;
    return !isOpen(c.stage);
  });
  const stats = {
    disciplinary: page.cases.filter((c) => c.type === "DISCIPLINARY" && isOpen(c.stage)).length,
    grievance: page.cases.filter((c) => c.type === "GRIEVANCE" && isOpen(c.stage)).length,
    hearings: page.cases.filter((c) => c.stage === "HEARING" && c.hearingAt && c.hearingAt.slice(0, 10) >= page.today).length,
    warnings: page.cases.filter((c) => c.liveWarning).length,
  };

  return (
    <PageShell size="lg">
      <PageHeader
        title="Cases"
        description={
          page.canManage
            ? "Confidential disciplinary and grievance cases. Only HR officers with case access see them, and never a case they are part of."
            : "Follow any formal case HR has opened with you. To raise a concern, send HR a confidential request; HR can open a formal grievance from it."
        }
        icon={Scale}
        actions={
          <div className="flex flex-wrap gap-2">
            {page.isStaff ? (
              <Button nativeButton={false} variant={page.canManage ? "outline" : "default"} render={<Link href={GRIEVANCE_REQUEST_HREF} />} data-testid="raise-grievance">
                <MessageSquareLock />
                Raise a grievance
              </Button>
            ) : null}
            {page.canManage ? <NewCaseDrawer staff={page.staff} today={page.today} viewerEmployeeId={page.viewerEmployeeId} /> : null}
          </div>
        }
      />

      {page.canManage ? (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="case-stats">
            {[
              ["Open disciplinary", stats.disciplinary],
              ["Open grievances", stats.grievance],
              ["Hearings coming up", stats.hearings],
              ["Live warnings", stats.warnings],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-border bg-card px-4 py-3">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="mt-1 text-2xl font-semibold tabular-nums text-heading">{value}</dd>
              </div>
            ))}
          </dl>
          <PageSection aria-labelledby="cases-all" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <SectionHeading id="cases-all">Cases</SectionHeading>
              <nav aria-label="Filter cases" className="flex flex-wrap gap-1">
                {VIEWS.map((v) => (
                  <Link
                    key={v.key}
                    href={`/cases?view=${v.key}`}
                    aria-current={v.key === view ? "page" : undefined}
                    className={cn(
                      "rounded-full px-3 py-1 text-xs font-medium",
                      v.key === view ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
                    )}
                  >
                    {v.label}
                  </Link>
                ))}
              </nav>
            </div>
            <CaseList
              cases={shown}
              showEmployee
              empty={
                page.cases.length === 0
                  ? "No cases yet. Use Open a case at the top of the page to start one."
                  : "No cases here. Pick another filter above to see the rest."
              }
              testId="cases-all"
            />
          </PageSection>
        </>
      ) : null}

      {page.isStaff ? (
        <PageSection aria-labelledby="cases-mine" className="space-y-3">
          <SectionHeading id="cases-mine">Your cases</SectionHeading>
          <CaseList
            cases={page.mine}
            showEmployee={false}
            empty="You have no cases. If something at work is wrong, raise it with HR in a confidential request."
            testId="cases-mine"
          />
        </PageSection>
      ) : null}
    </PageShell>
  );
}
