import Link from "next/link";
import type { Metadata } from "next";
import { BarChart3 } from "lucide-react";

import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { cn } from "@/lib/utils";
import { getAppraisalReport } from "@/src/modules/appraisals/data/get-appraisals";
import { requireAppraisalHr } from "@/src/modules/appraisals/data/require-appraisal-hr";
import { BAND_LABEL, BAND_ORDER, formatScore } from "@/src/modules/appraisals/lib/appraisal-scoring";

export const metadata: Metadata = { title: "Appraisal report" };
export const dynamic = "force-dynamic";

export default async function AppraisalReportPage({ searchParams }: { searchParams: Promise<{ round?: string }> }) {
  const { organizationId } = await requireAppraisalHr();
  const { round } = await searchParams;
  const report = await getAppraisalReport(organizationId, round || null);
  const roundId = report.rounds.some((r) => r.id === round) ? round! : null;
  return (
    <PageShell size="lg">
      <PageHeader
        title="Appraisal scores by department"
        section="Appraisals"
        icon={BarChart3}
        description="Approved appraisals only. Averages are of the overall weighted score (1 to 5)."
        facts={[
          { label: "Approved appraisals", value: String(report.total) },
          { label: "Average", value: formatScore(report.average) },
        ]}
      />
      <nav className="flex flex-wrap gap-2" aria-label="Round">
        {[{ id: "", title: "All rounds" }, ...report.rounds].map((r) => (
          <Link
            key={r.id || "all"}
            href={r.id ? `/appraisals/report?round=${r.id}` : "/appraisals/report"}
            className={cn("rounded-full border px-3 py-1 text-sm", (r.id || null) === roundId ? "border-primary bg-tint text-primary" : "border-border hover:bg-muted")}
          >
            {r.title}
          </Link>
        ))}
      </nav>
      {report.rows.length === 0 ? (
        <HubEmptyState message="No approved appraisals yet." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="phone-cards w-full min-w-[40rem] text-sm" data-testid="appraisal-report">
            <thead>
              <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-2 font-medium">Department</th>
                <th className="px-2 py-2 text-right font-medium">People</th>
                <th className="px-2 py-2 text-right font-medium">Average</th>
                {BAND_ORDER.map((b) => (
                  <th key={b} className="px-2 py-2 text-right font-medium">
                    {BAND_LABEL[b]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.rows.map((row) => (
                <tr key={row.department} className="border-b border-border/60">
                  <td className="px-4 py-2 font-medium">{row.department}</td>
                  <td data-label="People" className="px-2 py-2 text-right tabular-nums">{row.count}</td>
                  <td data-label="Average" className="px-2 py-2 text-right font-semibold tabular-nums">{formatScore(row.average)}</td>
                  {BAND_ORDER.map((b) => (
                    <td key={b} data-label={BAND_LABEL[b]} className="px-2 py-2 text-right tabular-nums text-muted-foreground">
                      {row.bands[b] || ""}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </PageShell>
  );
}
