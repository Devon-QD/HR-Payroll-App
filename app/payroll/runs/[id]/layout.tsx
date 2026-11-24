import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { PayRunWorkspaceShell } from "@/src/modules/payroll/components/pay-run-workspace-shell";
import { getPayRunWorkspaceChrome } from "@/src/modules/payroll/data/get-pay-run-workspace-chrome";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";

type LayoutProps = {
  children: ReactNode;
  params: Promise<{ id: string }>;
};

/**
 * Shared pay-run workspace: sticky identity + tabs persist across Overview,
 * Paysheet, Payslips, Payments, and ACH. Print routes skip the shell.
 */
export default async function PayRunWorkspaceLayout({
  children,
  params,
}: LayoutProps) {
  const { id } = await params;
  await requirePayrollViewAccess();
  const chrome = await getPayRunWorkspaceChrome(id);

  if (!chrome) {
    notFound();
  }

  return <PayRunWorkspaceShell chrome={chrome}>{children}</PayRunWorkspaceShell>;
}
