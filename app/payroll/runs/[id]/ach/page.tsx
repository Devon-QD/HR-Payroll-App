import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Button } from "@/components/ui/button";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { PageHeader } from "@/src/components/layout/page-header";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { AchPreviewView } from "@/src/modules/payroll/components/ach-preview-view";
import { loadAchPreviewPage } from "@/src/modules/payroll/data/get-ach-preview";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { payRunStatusLabel } from "@/src/modules/payroll/lib/pay-run-lifecycle";
import { preparePayrollPaymentsForPayRun } from "@/src/modules/payroll/services/prepare-payroll-payments";

export const metadata: Metadata = {
  title: "ACH export preview",
};

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function AchPreviewPage({ params }: PageProps) {
  const [{ id }, capabilities] = await Promise.all([
    params,
    requirePayrollViewAccess(),
  ]);

  const canView =
    capabilities.can("payroll.ach.view") ||
    capabilities.can("payroll.manage") ||
    capabilities.can("payroll.view");
  if (!canView) {
    notFound();
  }

  // Ensure payment snapshots exist so preview has rows.
  if (
    capabilities.can("payroll.ach.generate") ||
    capabilities.can("payroll.payment_batches.prepare") ||
    capabilities.can("payroll.manage")
  ) {
    const audit = await getAuditRequestMetadata();
    await preparePayrollPaymentsForPayRun({
      payRunId: id,
      actorUserId: capabilities.userId,
      audit,
    });
  }

  const result = await loadAchPreviewPage(id);
  if (result.status === "not_found") {
    notFound();
  }

  if (result.status === "not_posted") {
    return (
      <>
        <PageHeader
          title={`ACH export · ${result.runNumber}`}
          description={`${result.periodName} · ${payRunStatusLabel(result.runStatus)}`}
          actions={
            <PageActionsEnd>
              <Button
                nativeButton={false}
                variant="outline"
                render={<Link href={`/payroll/runs/${result.payRunId}`} />}
              >
                Back to pay run
              </Button>
            </PageActionsEnd>
          }
        />
        <div
          role="status"
          className="rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm"
        >
          <p className="font-medium">Post this pay run first</p>
          <p className="mt-1 text-muted-foreground">
            ACH preview and file generation are available after the paysheet is
            posted. This run is still{" "}
            {payRunStatusLabel(result.runStatus).toLowerCase()}.
          </p>
          <p className="mt-3">
            <Link
              href={`/payroll/runs/${result.payRunId}`}
              className="underline underline-offset-2"
            >
              Open pay run to post
            </Link>
          </p>
        </div>
      </>
    );
  }

  return (
    <AchPreviewView
      data={result.data}
      canGenerate={
        capabilities.can("payroll.ach.generate") ||
        capabilities.can("payroll.payment_batches.export") ||
        capabilities.can("payroll.manage")
      }
      canDownload={
        capabilities.can("payroll.ach.download") ||
        capabilities.can("payroll.bank_accounts.view_sensitive") ||
        capabilities.can("payroll.manage")
      }
      canConfigure={
        capabilities.can("payroll.ach.configure") ||
        capabilities.can("payroll.manage")
      }
    />
  );
}
