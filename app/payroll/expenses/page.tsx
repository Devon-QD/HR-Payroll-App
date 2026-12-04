import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageSection } from "@/src/components/layout/page-section";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { formatMoney } from "@/src/lib/format";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { ExpenseCategories } from "@/src/modules/expenses/components/expense-categories";
import { ExpenseClaimList } from "@/src/modules/expenses/components/expense-claim-list";
import { getExpensesPage } from "@/src/modules/expenses/data/get-expenses";

export const metadata: Metadata = { title: "Expenses" };
export const dynamic = "force-dynamic";

/**
 * Payroll → Expenses (payroll and HR): claims to approve, approved claims
 * waiting to be paid, every recent claim, and the categories people claim in.
 * Staff claim from My Profile → Expenses.
 */
export default async function PayrollExpensesPage() {
  const capabilities = await requireAuthenticatedCapabilities();
  const page = await getExpensesPage(capabilities);
  if (!page || !page.isAdmin) notFound();
  const waitingTotal = page.waitingForPayroll.filter((c) => c.status === "APPROVED").reduce((sum, c) => sum + c.amount, 0);

  return (
    <div className="space-y-6">
      {page.toApprove.length ? (
        <PageSection aria-labelledby="expenses-approve" className="space-y-3">
          <SectionHeading id="expenses-approve">Waiting for approval · {page.toApprove.length}</SectionHeading>
          <ExpenseClaimList claims={page.toApprove} showEmployee empty="" testId="expenses-to-approve" />
        </PageSection>
      ) : null}
      <PageSection aria-labelledby="expenses-payroll" className="space-y-3">
        <SectionHeading id="expenses-payroll">Waiting for payroll · {formatMoney(waitingTotal)}</SectionHeading>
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
    </div>
  );
}
