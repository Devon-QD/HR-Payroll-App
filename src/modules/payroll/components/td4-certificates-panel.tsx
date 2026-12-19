import { AlertTriangle } from "lucide-react";

import { approveTd4Certificates, generateTd4Drafts, issueTd4Certificates } from "@/src/modules/payroll/actions/manage-td4-certificates";
import { Td4ActionButton } from "@/src/modules/payroll/components/td4-action-button";
import { Td4FilingForm } from "@/src/modules/payroll/components/td4-filing-form";
import type { Td4CertificateOverview } from "@/src/modules/payroll/data/get-td4-certificates";
import { TD4_FILING_STATUS_LABEL } from "@/src/modules/payroll/lib/td4-certificates";

/**
 * TD4 certificates for the year: generate drafts from a ready TD4, approve
 * them (Settings → Approval routes → TD4 certificates), issue them to
 * employees, and record the employer's return.
 */
export function Td4CertificatesPanel({
  year,
  overview,
  ready,
  employees,
  canPrepare,
  canApprove,
}: {
  year: number;
  overview: Td4CertificateOverview;
  ready: boolean;
  employees: number;
  canPrepare: boolean;
  canApprove: boolean;
}) {
  const { counts, filing } = overview;
  const tile = (label: string, value: number, testId: string) => (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold tabular-nums" data-testid={testId}>
        {value}
      </p>
    </div>
  );
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5" data-testid="td4-certificates">
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-heading">Certificates</h2>
        <p className="text-xs text-muted-foreground">
          1. Generate drafts once nothing is left to fix. 2. An approver approves them (Settings → Approval routes → TD4 certificates; whoever generated them
          can&apos;t approve). 3. Issue them: each employee sees theirs under My Profile → Pay → TD4. Figures are frozen when approved; a later correction is an
          amendment on the employee&apos;s TD4 page.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-4">
        {tile("Not generated", counts.notGenerated, "td4-count-none")}
        {tile("Draft", counts.draft, "td4-count-draft")}
        {tile("Approved", counts.approved, "td4-count-approved")}
        {tile("Issued", counts.issued, "td4-count-issued")}
      </div>
      {counts.staleDrafts > 0 || counts.changedAfterApproval > 0 ? (
        <p className="flex items-start gap-2 text-sm text-warning-ink">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning-ink" aria-hidden />
          <span>
            {counts.staleDrafts > 0 ? `${counts.staleDrafts} draft(s) no longer match the TD4; generate drafts again. ` : ""}
            {counts.changedAfterApproval > 0 ? `${counts.changedAfterApproval} approved or issued certificate(s) no longer match the TD4; amend them from the employee's TD4 page.` : ""}
          </span>
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {canPrepare ? (
          <Td4ActionButton
            action={generateTd4Drafts}
            fields={{ year }}
            label={counts.draft > 0 ? "Refresh drafts" : "Generate drafts"}
            pendingLabel="Generating…"
            disabled={!ready || employees === 0 || (counts.notGenerated === 0 && counts.staleDrafts === 0 && counts.draft > 0)}
            testId="td4-generate"
          />
        ) : null}
        {canApprove ? (
          <Td4ActionButton action={approveTd4Certificates} fields={{ year }} label={`Approve ${counts.draft} draft(s)`} pendingLabel="Approving…" disabled={counts.draft === 0} variant="outline" testId="td4-approve" />
        ) : null}
        {canPrepare ? (
          <Td4ActionButton action={issueTd4Certificates} fields={{ year }} label={`Issue ${counts.approved} approved`} pendingLabel="Issuing…" disabled={counts.approved === 0} variant="outline" testId="td4-issue" />
        ) : null}
      </div>
      {!ready && employees > 0 ? <p className="text-xs text-muted-foreground">Drafts can be generated once everything under &ldquo;Things to fix&rdquo; is done.</p> : null}

      <div className="space-y-2 border-t border-border/60 pt-4">
        <h3 className="text-sm font-semibold text-heading">The employer&apos;s return</h3>
        <p className="text-xs text-muted-foreground">
          Record when the TD4 Summary and e-Tax file were filed and what the IRD said. EdgeConnect doesn&apos;t file for you. Now: {TD4_FILING_STATUS_LABEL[filing.status]}
          {filing.submittedOn ? ` (${filing.submittedOn})` : ""}.
        </p>
        {filing.amendedReturnNeeded ? (
          <p className="flex items-center gap-2 text-sm font-medium text-warning-ink" data-testid="td4-amended-return">
            <AlertTriangle className="size-4 text-warning-ink" aria-hidden /> An amended certificate was issued after filing: file an amended return with the IRD.
          </p>
        ) : null}
        <Td4FilingForm year={year} filing={filing} canChange={canPrepare} />
      </div>
    </section>
  );
}
