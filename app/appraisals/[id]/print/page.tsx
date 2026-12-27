import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DocumentBrandFooter } from "@/src/components/brand/document-brand-footer";
import { formatDisplayDate } from "@/src/lib/format";
import { getApplicationChrome } from "@/src/modules/admin/data/get-application-chrome";
import { AppraisalPrintToolbar } from "@/src/modules/appraisals/components/appraisal-print-toolbar";
import { getAppraisalDetail, type CriterionView } from "@/src/modules/appraisals/data/get-appraisals";
import { STAGE_LABEL } from "@/src/modules/appraisals/lib/appraisal-flow";
import { BAND_LABEL, formatScore } from "@/src/modules/appraisals/lib/appraisal-scoring";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Appraisal (print)" };
export const dynamic = "force-dynamic";

function sections(criteria: CriterionView[]) {
  const out: { title: string; items: CriterionView[] }[] = [];
  for (const c of criteria) {
    const last = out[out.length - 1];
    if (last && last.title === c.section) last.items.push(c);
    else out.push({ title: c.section, items: [c] });
  }
  return out;
}

const n = (v: number | null, places = 0) => (v == null ? "—" : places ? v.toFixed(places) : String(v));

/** Printable copy of an appraisal (the approved, locked one is the file copy). */
export default async function AppraisalPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const capabilities = await requireAuthenticatedCapabilities();
  const { id } = await params;
  const [d, chrome] = await Promise.all([getAppraisalDetail(id, capabilities), getApplicationChrome()]);
  if (!d) notFound();

  const rows: [string, string][] = [
    ["Employee", `${d.employee.name} (${d.employee.number})`],
    ["Position", d.employee.position ?? "—"],
    ["Department", d.employee.department ?? "—"],
    ["Supervisor", d.supervisor?.name ?? "—"],
    ["Period", `${formatDisplayDate(d.periodStart)} – ${formatDisplayDate(d.periodEnd)}`],
    ["Status", d.stage === "APPROVED" && d.lockedAt ? `Approved and locked ${formatDisplayDate(d.lockedAt)}` : STAGE_LABEL[d.stage]],
  ];

  return (
    <div data-print-document className="min-h-screen bg-muted/40 print:bg-card">
      <AppraisalPrintToolbar closeHref={`/appraisals/${d.id}`} />
      <article className="mx-auto max-w-[210mm] space-y-6 bg-card p-10 text-sm text-foreground shadow-sm print:p-0 print:shadow-none" data-testid="appraisal-print-document">
        <header className="border-b border-border pb-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground" data-testid="document-organization">
            {chrome.organizationName ? `${chrome.organizationName} · ` : ""}Performance appraisal · Confidential
          </p>
          <h1 className="mt-1 text-xl font-semibold">{d.title}</h1>
          {d.stage !== "APPROVED" ? <p className="mt-2 font-medium text-destructive">Not yet approved: this is a working copy, not the file copy.</p> : null}
        </header>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="font-medium">{value}</dd>
            </div>
          ))}
        </dl>

        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-border text-left">
              <th className="py-1.5 pr-2">Question</th>
              {d.visibility.employeeRatings ? <th className="w-24 py-1.5 text-center">{d.employee.name} (self)</th> : null}
              {d.visibility.supervisorRatings ? <th className="w-24 py-1.5 text-center">{d.supervisor?.name ?? "Supervisor"} (supervisor)</th> : null}
              {d.visibility.finalRatings ? <th className="w-14 py-1.5 text-center">Final</th> : null}
            </tr>
          </thead>
          {sections(d.criteria).map((s) => (
            <tbody key={s.title} className="break-inside-avoid">
              <tr>
                <td colSpan={4} className="pt-3 pb-1 font-semibold uppercase tracking-wide">
                  {s.title}
                </td>
              </tr>
              {s.items.map((c) => (
                <tr key={c.id} className="border-b border-border/60 align-top">
                  <td className="py-1.5 pr-2">
                    {c.prompt}
                    {c.employeeComment ? <span className="block text-muted-foreground">{d.employee.name}: {c.employeeComment}</span> : null}
                    {c.supervisorComment ? <span className="block text-muted-foreground">{d.supervisor?.name ?? "Supervisor"}: {c.supervisorComment}</span> : null}
                  </td>
                  {d.visibility.employeeRatings ? <td className="py-1.5 text-center">{n(c.employeeRating)}</td> : null}
                  {d.visibility.supervisorRatings ? <td className="py-1.5 text-center">{n(c.supervisorRating)}</td> : null}
                  {d.visibility.finalRatings ? <td className="py-1.5 text-center font-semibold">{n(c.finalRating, 1)}</td> : null}
                </tr>
              ))}
            </tbody>
          ))}
        </table>

        {d.overall ? (
          <p className="text-base">
            Overall score <strong>{formatScore(d.overall.score)}</strong> · {BAND_LABEL[d.overall.band]}
          </p>
        ) : null}

        {[
          ["Supervisor's overall comments", d.supervisorComments],
          ["Development plan", d.developmentPlan],
          ["Goals for the next period", d.nextPeriodGoals],
          [d.governed ? "The employee disagreed" : "Employee's query", d.query ? `${d.query.reason}${d.query.answeredAt ? `\n\nAnswer (${d.query.outcome === "ADJUSTED" ? "ratings adjusted" : "ratings kept"}): ${d.query.response ?? ""}` : ""}` : null],
          ["Employee's comments", d.employeeComments],
        ]
          .filter((e): e is [string, string] => Boolean(e[1]))
          .map(([label, body]) => (
            <section key={label} className="break-inside-avoid">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</h2>
              <p className="mt-1 whitespace-pre-wrap">{body}</p>
            </section>
          ))}

        <section className="grid grid-cols-2 gap-6 border-t border-border pt-4 break-inside-avoid">
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Employee (acknowledged, not necessarily agreed)</h2>
            <p className="mt-1">{d.employeeSigned ? `${d.employeeSigned.name ?? ""} · ${formatDisplayDate(d.employeeSigned.at)}` : "Not signed"}</p>
          </div>
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Supervisor</h2>
            <p className="mt-1">{d.supervisorSigned ? `${d.supervisorSigned.name ?? ""} · ${formatDisplayDate(d.supervisorSigned.at)}` : "Not signed"}</p>
          </div>
          {d.governed ? d.governed.workflow.stages.filter((s) => s.statements.length && !["SELF_ASSESS", "RESPOND", "ACKNOWLEDGE"].includes(s.action)).map((s) => (
            <div key={s.key}>
              <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{s.name}</h2>
              {s.statements.map((x, i) => <p key={i} className="mt-1">{x.text.replace(/\.$/, "")} · {formatDisplayDate(x.at)}</p>)}
            </div>
          )) : <><div>
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">HR review</h2>
            <p className="mt-1">{d.hrReview ? `${d.hrReview.by ?? ""} · ${formatDisplayDate(d.hrReview.at)}` : "—"}</p>
          </div>
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">General Manager approval</h2>
            <p className="mt-1">{d.gmApproval ? `${d.gmApproval.by ?? ""} · ${formatDisplayDate(d.gmApproval.at)}` : "—"}</p>
          </div></>}
        </section>
        <DocumentBrandFooter />
      </article>
    </div>
  );
}
