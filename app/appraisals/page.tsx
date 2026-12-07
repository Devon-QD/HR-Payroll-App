import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BarChart3, ClipboardCheck, FileStack, Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { cn } from "@/lib/utils";
import { AppraisalList } from "@/src/modules/appraisals/components/appraisal-list";
import { getMyAppraisals, getRounds, getTemplates } from "@/src/modules/appraisals/data/get-appraisals";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";

export const metadata: Metadata = { title: "Appraisals" };
export const dynamic = "force-dynamic";

type Tab = "todo" | "mine" | "team" | "approvals" | "rounds" | "templates";

export default async function AppraisalsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const data = await getMyAppraisals();
  if (!data) redirect("/login");
  const { isHr } = data;
  const organizationId = await getSessionOrganizationId();
  const [rounds, templates] = isHr && organizationId ? await Promise.all([getRounds(organizationId), getTemplates(organizationId)]) : [[], []];

  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: "todo", label: "To do", count: data.toAct.length + data.mine.filter((m) => m.myActions.length > 0).length },
    ...(data.mine.length ? [{ key: "mine" as const, label: "My appraisals", count: data.mine.length }] : []),
    ...(data.asSupervisor.length ? [{ key: "team" as const, label: "As supervisor", count: data.asSupervisor.length }] : []),
    ...(data.approvals.length ? [{ key: "approvals" as const, label: "Approvals", count: data.approvals.length }] : []),
    ...(isHr ? [{ key: "rounds" as const, label: "Rounds", count: rounds.length }, { key: "templates" as const, label: "Templates", count: templates.length }] : []),
  ];
  const requested = (await searchParams).tab as Tab | undefined;
  const tab: Tab = tabs.some((t) => t.key === requested) ? requested! : "todo";
  const todo = [...data.mine.filter((m) => m.myActions.some((a) => a !== "CHANGE_SUPERVISOR" && a !== "CANCEL")), ...data.toAct];

  return (
    <PageShell size="lg">
      <PageHeader
        title="Appraisals"
        description="Performance appraisals by round: blind self and supervisor ratings, review, sign-off, HR review and General Manager approval. Confidential to the people involved."
        icon={ClipboardCheck}
        actions={
          isHr ? (
            <div className="flex flex-wrap gap-2">
              <Button nativeButton={false} variant="outline" render={<Link href="/appraisals/report" />}>
                <BarChart3 />
                Report
              </Button>
              <Button nativeButton={false} variant="outline" render={<Link href="/appraisals/templates/new" />}>
                <FileStack />
                New template
              </Button>
              <Button nativeButton={false} render={<Link href="/appraisals/rounds/new" />} data-testid="appraisal-new-round">
                <Plus />
                New round
              </Button>
            </div>
          ) : null
        }
      />

      <nav className="flex flex-wrap gap-1 border-b border-border" aria-label="Appraisal lists">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={`/appraisals?tab=${t.key}`}
            className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-medium", t.key === tab ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}
            aria-current={t.key === tab ? "page" : undefined}
          >
            {t.label}
            {t.count ? <span className="ml-1.5 text-xs tabular-nums">{t.count}</span> : null}
          </Link>
        ))}
      </nav>

      {tab === "todo" ? <AppraisalList items={todo} empty="Nothing for you to do on appraisals right now." testId="appraisal-todo" /> : null}
      {tab === "mine" ? <AppraisalList items={data.mine} showEmployee={false} empty="You have no appraisals yet." testId="appraisal-mine" /> : null}
      {tab === "team" ? <AppraisalList items={data.asSupervisor} empty="Nobody has you as their appraisal supervisor." testId="appraisal-team" /> : null}
      {tab === "approvals" ? <AppraisalList items={data.approvals} empty="No appraisals are waiting for your approval." testId="appraisal-approvals" /> : null}

      {tab === "rounds" ? (
        rounds.length === 0 ? (
          <HubEmptyState message="No rounds yet. Create a template, then start a round for all staff, a department or selected people." />
        ) : (
          <ul className="divide-y divide-border/70 rounded-xl border border-border bg-card" data-testid="appraisal-rounds">
            {rounds.map((r) => (
              <li key={r.id}>
                <Link href={`/appraisals/rounds/${r.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-muted/30">
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium">{r.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {r.template} · {formatDisplayDate(r.periodStart)} – {formatDisplayDate(r.periodEnd)} · ratings due {formatDisplayDate(r.supervisorDueDate)}
                    </p>
                    {r.employees.length ? (
                      <p className="text-xs text-foreground/80" data-testid="appraisal-round-employees">
                        {r.employees.length <= 3 ? r.employees.join(", ") : `${r.employees.slice(0, 3).join(", ")} and ${r.employees.length - 3} more`}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="tabular-nums">
                      {r.approved} of {r.total} approved
                    </span>
                    <Badge variant={r.status === "OPEN" ? "info" : "secondary"}>{r.status === "OPEN" ? "Open" : r.status === "CLOSED" ? "Closed" : "Cancelled"}</Badge>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )
      ) : null}

      {tab === "templates" ? (
        templates.length === 0 ? (
          <HubEmptyState message="No templates yet. A template sets the sections, questions, weights and the meaning of each rating." />
        ) : (
          <ul className="divide-y divide-border/70 rounded-xl border border-border bg-card" data-testid="appraisal-templates">
            {templates.map((t) => (
              <li key={t.id}>
                <Link href={`/appraisals/templates/${t.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-muted/30">
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium">{t.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {t.sections} sections · {t.questions} questions · used by {t.rounds} round{t.rounds === 1 ? "" : "s"}
                    </p>
                  </div>
                  <Badge variant={t.status === "ACTIVE" ? "success" : "secondary"}>{t.status === "ACTIVE" ? "Active" : t.status === "DRAFT" ? "Draft" : "Archived"}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </PageShell>
  );
}
