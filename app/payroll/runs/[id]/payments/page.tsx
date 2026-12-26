import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PayRunPaymentsView } from "@/src/modules/payroll/components/pay-run-payments";
import { PayRunProgress } from "@/src/modules/payroll/components/pay-run-overview-visuals";
import { getPayRunWorkspaceChrome } from "@/src/modules/payroll/data/get-pay-run-workspace-chrome";
import { getPayRunPaymentsPage } from "@/src/modules/payroll/data/get-payroll-payments";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";

export const metadata: Metadata = {
  title: "Pay run payments",
};

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ achError?: string | string[] }>;
};

export default async function PayRunPaymentsPage({
  params,
  searchParams,
}: PageProps) {
  const [{ id }, capabilities, query] = await Promise.all([
    params,
    requirePayrollViewAccess(),
    searchParams,
  ]);
  const [data, chrome] = await Promise.all([getPayRunPaymentsPage(id), getPayRunWorkspaceChrome(id)]);

  if (!data || !chrome) {
    notFound();
  }

  const canPrepare =
    capabilities.can("payroll.payment_batches.prepare") ||
    capabilities.can("payroll.manage");
  const canCreateBatch = canPrepare;
  const canExportFiles =
    capabilities.can("payroll.payment_batches.export") ||
    capabilities.can("payroll.bank_accounts.view_sensitive") ||
    capabilities.can("payroll.manage");

  const achErrorRaw = query.achError;
  const achError =
    typeof achErrorRaw === "string" && achErrorRaw.trim()
      ? achErrorRaw.trim()
      : null;

  return (
    <PayRunPaymentsView
      data={data}
      pay={chrome.pay}
      month={chrome.periodName}
      people={chrome.people}
      progress={
        <PayRunProgress
          plain
          status={chrome.status}
          createdAt={chrome.createdAt}
          approvedAt={chrome.approvedAt}
          postedAt={chrome.postedAt}
          people={chrome.people}
          pay={chrome.pay}
        />
      }
      achError={achError}
      capabilities={{
        canPrepare,
        canCreateBatch,
        canExportFiles,
        canMarkSent: capabilities.can("payroll.payment_batches.export") || capabilities.can("payroll.manage"),
        canMatch: capabilities.can("payroll.manage"),
      }}
    />
  );
}
