import { redirect } from "next/navigation";

import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { EXPENSE_ADMIN_PERMISSIONS } from "@/src/modules/expenses/data/expense-access";

/** Expenses moved: payroll and HR work in Payroll → Expenses; staff claim in My Profile → Expenses. */
export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const [capabilities, query] = await Promise.all([requireAuthenticatedCapabilities(), searchParams]);
  if (query.new === "claim" || !EXPENSE_ADMIN_PERMISSIONS.some((code) => capabilities.permissions.includes(code))) {
    redirect(query.new === "claim" ? "/me/expenses?new=claim" : "/me/expenses");
  }
  redirect("/payroll/expenses");
}
