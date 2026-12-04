import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { MePaySwitch } from "@/src/modules/hr/components/me-pay-switch";
import { PageSection } from "@/src/components/layout/page-section";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { ExpenseClaimDrawer } from "@/src/modules/expenses/components/expense-claim-form";
import { ExpenseClaimList } from "@/src/modules/expenses/components/expense-claim-list";
import { getExpensesPage } from "@/src/modules/expenses/data/get-expenses";

export const metadata: Metadata = { title: "My expenses" };
export const dynamic = "force-dynamic";

/** My Profile → Expenses: claim money you spent for work, and approve your team's claims. */
export default async function MyExpensesPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const [capabilities, query] = await Promise.all([requireAuthenticatedCapabilities(), searchParams]);
  if (!capabilities.can("people.profile.view_own")) redirect("/");
  if (!capabilities.employeeId) redirect("/me");
  const page = await getExpensesPage(capabilities);
  if (!page) redirect("/me");
  const myApprovals = page.toApprove.filter((claim) => !page.isAdmin || claim.approverName !== null);

  return (
    <div className="space-y-6">
      <MePaySwitch current="expenses" />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Claim money you spent for work. Your approver approves it and payroll pays it with your salary, with no tax taken.
        </p>
        {page.isStaff ? <ExpenseClaimDrawer categories={page.categories} today={page.today} defaultOpen={query.new === "claim"} /> : null}
      </div>

      {myApprovals.length ? (
        <PageSection aria-labelledby="my-expenses-approve" className="space-y-3">
          <SectionHeading id="my-expenses-approve">Waiting for your approval · {myApprovals.length}</SectionHeading>
          <ExpenseClaimList claims={myApprovals} showEmployee empty="" testId="expenses-to-approve" />
        </PageSection>
      ) : null}

      <PageSection aria-labelledby="my-expenses" className="space-y-3">
        <SectionHeading id="my-expenses">Your claims</SectionHeading>
        <ExpenseClaimList
          claims={page.mine}
          showEmployee={false}
          empty="You haven't claimed any expenses yet. Use New claim to add one."
          testId="expenses-mine"
        />
      </PageSection>
    </div>
  );
}
