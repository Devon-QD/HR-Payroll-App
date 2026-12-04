import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Receipt } from "lucide-react";

import { PageSection } from "@/src/components/layout/page-section";
import { PageShell } from "@/src/components/layout/page-shell";
import { PageHeader } from "@/src/components/layout/page-header";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { formatMoney } from "@/src/lib/format";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { ExpenseCategories } from "@/src/modules/expenses/components/expense-categories";
import { ExpenseClaimDrawer } from "@/src/modules/expenses/components/expense-claim-form";
import { ExpenseClaimList } from "@/src/modules/expenses/components/expense-claim-list";
import { getExpensesPage } from "@/src/modules/expenses/data/get-expenses";

export const metadata: Metadata = { title: "Expenses" };
export const dynamic = "force-dynamic";

/**
 * Expenses, one page for everyone: your own claims, claims waiting for you
 * to approve, and (HR / payroll) claims waiting to be paid and categories.
 */
export default async function ExpensesPage() {
  const capabilities = await requireAuthenticatedCapabilities();
  const page = await getExpensesPage(capabilities);
  if (!page) notFound();

  const waitingTotal = page.waitingForPayroll
    .filter((c) => c.status === "APPROVED")
    .reduce((sum, c) => sum + c.amount, 0);

  return (
    <PageShell size="lg">
      <PageHeader
        title="Expenses"
        description="Claim money you spent for work. Your approver approves it and payroll pays it with your salary, with no tax taken."
        icon={Receipt}
        actions={page.isStaff ? <ExpenseClaimDrawer categories={page.categories} today={page.today} /> : null}
      />

      {page.toApprove.length ? (
        <PageSection aria-labelledby="expenses-approve" className="space-y-3">
          <SectionHeading id="expenses-approve">Waiting for your approval · {page.toApprove.length}</SectionHeading>
          <ExpenseClaimList claims={page.toApprove} showEmployee empty="" testId="expenses-to-approve" />
        </PageSection>
      ) : null}

      {page.isStaff ? (
        <PageSection aria-labelledby="expenses-mine" className="space-y-3">
          <SectionHeading id="expenses-mine">Your claims</SectionHeading>
          <ExpenseClaimList
            claims={page.mine}
            showEmployee={false}
            empty="You haven't claimed any expenses yet. Use New claim to add one."
            testId="expenses-mine"
          />
        </PageSection>
      ) : null}

      {page.isAdmin ? (
        <>
          <PageSection aria-labelledby="expenses-payroll" className="space-y-3">
            <SectionHeading id="expenses-payroll">
              Waiting for payroll · {formatMoney(waitingTotal)}
            </SectionHeading>
            <p className="text-xs text-muted-foreground">
              On a draft pay run, use Add approved expenses to put these on people&apos;s payslips. Posting the run marks them paid.
            </p>
            <ExpenseClaimList claims={page.waitingForPayroll} showEmployee empty="Nothing waiting to be paid." testId="expenses-payroll" />
          </PageSection>
          <PageSection aria-labelledby="expenses-recent" className="space-y-3">
            <SectionHeading id="expenses-recent">All recent claims</SectionHeading>
            <ExpenseClaimList claims={page.recent} showEmployee empty="No claims yet." />
          </PageSection>
          <PageSection aria-labelledby="expenses-categories" className="space-y-3">
            <SectionHeading id="expenses-categories">Categories</SectionHeading>
            <ExpenseCategories categories={page.categories} />
          </PageSection>
        </>
      ) : null}
    </PageShell>
  );
}
