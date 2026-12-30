import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Paperclip, Receipt } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageSection } from "@/src/components/layout/page-section";
import { PageShell } from "@/src/components/layout/page-shell";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { formatDisplayDate, formatDisplayDateTime, formatMoney } from "@/src/lib/format";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { CancelExpenseButton, DeleteExpenseButton, ExpenseDecisionForm } from "@/src/modules/expenses/components/expense-claim-actions";
import { ExpenseClaimDrawer } from "@/src/modules/expenses/components/expense-claim-form";
import { DecisionForm } from "@/src/modules/governance/components/decision-forms";
import { GovernedRequestSection } from "@/src/modules/governance/components/governed-request-section";
import { getExpenseClaim, getExpensesPage } from "@/src/modules/expenses/data/get-expenses";
import { TONE_BADGE_VARIANT } from "@/src/lib/status-tone";
import { canEmployeeEdit, EXPENSE_STATUS_LABEL, EXPENSE_STATUS_TONE } from "@/src/modules/expenses/lib/expense-claims";

export const metadata: Metadata = { title: "Expense claim" };
export const dynamic = "force-dynamic";

const BADGE = TONE_BADGE_VARIANT;

export default async function ExpenseClaimPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const capabilities = await requireAuthenticatedCapabilities();
  const claim = await getExpenseClaim(id, capabilities);
  if (!claim) notFound();
  const editable = claim.isOwn && canEmployeeEdit(claim.status);
  const page = editable ? await getExpensesPage(capabilities) : null;

  const facts: { label: string; value: React.ReactNode }[] = [
    { label: "Employee", value: claim.employeeName },
    { label: "Category", value: claim.categoryName },
    { label: "Amount", value: <span className="font-semibold tabular-nums">{formatMoney(claim.amount)}</span> },
    { label: "Date spent", value: formatDisplayDate(claim.incurredOn) },
    { label: "Sent", value: `${formatDisplayDateTime(claim.submittedAt)}${claim.sentByName ? ` by ${claim.sentByName}` : ""}` },
    ...(claim.route ? [] : [{ label: "Approver", value: claim.approverName ?? "HR and payroll" }]),
  ];

  return (
    <PageShell size="md">
      <PageHeader
        title={`${claim.claimNumber} · ${claim.categoryName}`}
        description={claim.description}
        icon={Receipt}
        status={<Badge variant={BADGE[EXPENSE_STATUS_TONE[claim.status]]}>{EXPENSE_STATUS_LABEL[claim.status]}</Badge>}
        actions={
          <Button nativeButton={false} variant="outline" size="sm" render={<Link href={claim.isOwn ? "/me/expenses" : "/payroll/expenses"} />}>
            {claim.isOwn ? "My expenses" : "All expenses"}
          </Button>
        }
      />

      <PageSection aria-labelledby="claim-details" className="space-y-3">
        <SectionHeading id="claim-details">Details</SectionHeading>
        <dl className="grid gap-3 sm:grid-cols-3" data-testid="expense-claim-details">
          {facts.map((fact) => (
            <div key={fact.label}>
              <dt className="text-xs text-muted-foreground">{fact.label}</dt>
              <dd className="text-sm text-heading">{fact.value}</dd>
            </div>
          ))}
        </dl>
        {claim.receiptFileName ? (
          <a
            href={`/expenses/${claim.id}/receipt?inline=1`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
          >
            <Paperclip className="size-4" aria-hidden />
            {claim.receiptFileName}
          </a>
        ) : (
          <p className="text-sm text-muted-foreground">No receipt attached.</p>
        )}
        {claim.routeNote ? <p className="text-xs text-muted-foreground">{claim.routeNote}</p> : null}
      </PageSection>

      {claim.decidedAt && claim.status !== "CANCELLED" ? (
        <PageSection aria-labelledby="claim-decision" className="space-y-1">
          <SectionHeading id="claim-decision">Decision</SectionHeading>
          <p className="text-sm">
            {EXPENSE_STATUS_LABEL[claim.status]} by {claim.decidedByName ?? "—"} on {formatDisplayDateTime(claim.decidedAt)}.
          </p>
          {claim.decisionNote ? <p className="text-sm text-muted-foreground">“{claim.decisionNote}”</p> : null}
          {claim.paidAt ? <p className="text-sm font-medium text-success">Paid with the pay run posted {formatDisplayDate(claim.paidAt)}.</p> : null}
        </PageSection>
      ) : null}

      {claim.route?.workflow.act ? <DecisionForm act={claim.route.workflow.act} /> : null}
      {claim.route ? <GovernedRequestSection alsoTold="Payroll" workflow={claim.route.workflow} people={claim.route.people} /> : null}

      {claim.canDecide ? (
        <PageSection aria-labelledby="claim-approve" className="space-y-3">
          <SectionHeading id="claim-approve">Your decision</SectionHeading>
          <ExpenseDecisionForm claimId={claim.id} />
        </PageSection>
      ) : null}

      {editable && page ? (
        <div className="flex flex-wrap items-center gap-2">
          {claim.status === "RETURNED" ? (
            <ExpenseClaimDrawer
              categories={page.categories}
              today={page.today}
              draft={{
                id: claim.id,
                categoryId: claim.categoryId,
                amount: claim.amount,
                incurredOn: claim.incurredOn,
                description: claim.description,
                hasReceipt: Boolean(claim.receiptFileName),
              }}
              trigger={<Button type="button">Change and send again</Button>}
            />
          ) : null}
          <CancelExpenseButton claimId={claim.id} />
        </div>
      ) : null}

      {claim.canDelete ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          <DeleteExpenseButton claimId={claim.id} claimNumber={claim.claimNumber} />
        </div>
      ) : claim.status === "IN_PAY_RUN" ? (
        <p className="text-xs text-muted-foreground">To delete this claim, first remove its line from the draft pay run.</p>
      ) : null}
    </PageShell>
  );
}
