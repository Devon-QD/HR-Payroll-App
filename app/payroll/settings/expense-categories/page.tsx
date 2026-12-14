import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { ExpenseCategories } from "@/src/modules/expenses/components/expense-categories";
import { EXPENSE_ADMIN_PERMISSIONS } from "@/src/modules/expenses/data/expense-access";
import { getExpenseCategories } from "@/src/modules/expenses/data/get-expenses";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Expense categories" };
export const dynamic = "force-dynamic";

/** Settings → Payroll & Tax → Expense categories. */
export default async function ExpenseCategoriesPage() {
  const capabilities = await requireAuthenticatedCapabilities();
  if (!capabilities.canAny(...EXPENSE_ADMIN_PERMISSIONS)) notFound();
  const categories = await getExpenseCategories(await requireSessionOrganizationId());
  return (
    <SettingsSectionChrome
      title="Expense categories"
      description="What people can claim for, the limit per claim, and when a receipt is needed. Who approves claims is in Approval routes."
    >
      <ExpenseCategories categories={categories} />
    </SettingsSectionChrome>
  );
}
