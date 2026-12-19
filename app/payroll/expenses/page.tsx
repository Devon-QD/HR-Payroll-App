import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { PageSection } from "@/src/components/layout/page-section";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { formatMoney } from "@/src/lib/format";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { ExpenseClaimList } from "@/src/modules/expenses/components/expense-claim-list";
import { getExpensesPage } from "@/src/modules/expenses/data/get-expenses";

export const metadata: Metadata = { title: "Expenses" };
export const dynamic = "force-dynamic";

/**
 * Payroll → Expenses (payroll and HR): claims to approve, approved claims
 * waiting to be paid, and every recent claim. Categories are in Settings.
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
        <ExpenseClaimList
          claims={page.recent}
          showEmployee
          empty="No claims yet. Staff make claims from My profile → Expenses, and they show here."
          emptyAction={
            page.isStaff ? (
              <Link
                href="/me/expenses?new=claim"
                className="inline-flex text-sm font-medium text-primary underline-offset-2 hover:underline"
              >
                Make a claim yourself
              </Link>
            ) : undefined
          }
        />
      </PageSection>
      <p className="text-sm text-muted-foreground">
        What people can claim for, and the limits, are in{" "}
        <Link href="/payroll/settings/expense-categories" className="font-medium text-primary underline-offset-2 hover:underline">
          Settings → Expense categories
        </Link>
        .
      </p>
    </div>
  );
}
