import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { PayslipExplained } from "@/src/modules/payroll/components/payslip-explained";
import { PayslipPreviewView } from "@/src/modules/payroll/components/payslip-preview";
import { getApprovedProjectedTaxYearPosition } from "@/src/modules/payroll/data/get-annual-paye-projections";
import { getEmployeePayslipPreview } from "@/src/modules/payroll/data/get-employee-payslip-preview";
import { getPreviousPayslip } from "@/src/modules/payroll/data/get-previous-payslip";
import { isHandSetPayeWarning } from "@/src/modules/payroll/lib/hand-set-paye";
import {
  getStoredPayslip,
} from "@/src/modules/payroll/data/get-stored-payslip";
import {
  getPayslipYtdBreakdown,
  getPreviewPayslipYtd,
  payslipPreviewToYtdContribution,
} from "@/src/modules/payroll/data/get-payslip-ytd";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import {
  getPreviousPayslipPeriod,
  payslipPeriodToAsOfDate,
  resolveDefaultLivePayslipPeriod,
} from "@/src/modules/payroll/lib/payslip-preview";
import { periodKeyFromAsOf } from "@/src/modules/payroll/lib/payslip-ytd";
import {
  taxYearFromAsOfKey,
  toStatutoryAsOfKey,
} from "@/src/modules/payroll/lib/statutory-as-of";
import { prisma } from "@/lib/prisma";

export const metadata: Metadata = {
  title: "My payslip",
};

export const dynamic = "force-dynamic";

type MyPayslipPageProps = {
  searchParams: Promise<{
    period?: string;
    preview?: string;
    payslipId?: string;
  }>;
};

export default async function MyPayslipPage({
  searchParams,
}: MyPayslipPageProps) {
  const capabilities = await requireAuthenticatedCapabilities();

  if (!capabilities.can("people.profile.view_own")) {
    redirect("/");
  }

  if (!capabilities.employeeId) {
    redirect("/me");
  }

  const { period, preview, payslipId } = await searchParams;

  // A specific posted payslip from the employee's own history.
  if (payslipId && preview !== "1") {
    const posted = await getStoredPayslip(payslipId);

    if (
      !posted ||
      !posted.isPosted ||
      !posted.isReleased ||
      posted.payslip.employee.id !== capabilities.employeeId
    ) {
      notFound();
    }
    const previous = await getPreviousPayslip(posted.id, capabilities.employeeId);

    return (
      <PayslipPreviewView
        explained={<PayslipExplained payslip={posted.payslip} previous={previous} />}
        payslip={posted.payslip}
        meta={posted.meta}
        ytd={posted.ytd}
        ytdBreakdown={posted.ytdBreakdown}
        projectedTaxYearPosition={posted.projectedTaxYearPosition}
        printHref={`/me/payslip/print?payslipId=${posted.id}`}
        title="Posted payslip"
        description={`${posted.periodName} · ${posted.runNumber} · posted`}
        isOfficial
        embedded
      />
    );
  }

  const forcePreview = preview === "1" || Boolean(period);

  // List lives on /me/payslips — open a slip only when selected (or preview).
  if (!forcePreview) {
    redirect("/me/payslips");
  }

  const coverage = await prisma.employee.findUnique({
    where: { id: capabilities.employeeId },
    select: {
      hireDate: true,
      contracts: {
        where: { isCurrent: true, status: "ACTIVE" },
        take: 1,
        select: { startDate: true },
      },
    },
  });
  const coverageStartCandidates = [
    coverage?.hireDate?.toISOString().slice(0, 10) ?? null,
    coverage?.contracts[0]?.startDate.toISOString().slice(0, 10) ?? null,
  ].filter((value): value is string => Boolean(value));
  const coverageStartDate =
    coverageStartCandidates.sort((a, b) => b.localeCompare(a))[0] ?? null;

  const periodKey =
    period?.trim() ||
    resolveDefaultLivePayslipPeriod({ coverageStartDate }) ||
    getPreviousPayslipPeriod();
  const asOf = payslipPeriodToAsOfDate(periodKey) ?? undefined;
  const result = await getEmployeePayslipPreview(capabilities.employeeId, {
    asOf,
    hidePlannedLastDay: true,
  });

  if (!result) {
    notFound();
  }

  // Notes for whoever runs payroll stay out of the person's own preview.
  const payslip = { ...result.payslip, warnings: result.payslip.warnings.filter((text) => !isHandSetPayeWarning(text)) };
  const { meta } = result;
  const resolvedPeriodKey =
    periodKeyFromAsOf(payslip.period.asOf) ?? periodKey;
  const ytd = await getPreviewPayslipYtd({
    employeeId: capabilities.employeeId,
    periodKey: resolvedPeriodKey,
    current: payslipPreviewToYtdContribution(payslip),
  });
  // Independent lookups — run together instead of one after another.
  const [ytdBreakdown, projectedTaxYearPosition] = await Promise.all([
    getPayslipYtdBreakdown(capabilities.employeeId, ytd),
    getApprovedProjectedTaxYearPosition(
      capabilities.employeeId,
      taxYearFromAsOfKey(toStatutoryAsOfKey(new Date(payslip.period.asOf))),
    ),
  ]);

  const printParams = new URLSearchParams();
  printParams.set("period", resolvedPeriodKey);
  printParams.set("preview", "1");
  const printHref = `/me/payslip/print?${printParams.toString()}`;

  return (
    <PayslipPreviewView
      explained={<PayslipExplained payslip={payslip} previous={null} />}
      payslip={payslip}
      meta={meta}
      ytd={ytd}
      ytdBreakdown={ytdBreakdown}
      projectedTaxYearPosition={projectedTaxYearPosition}
      printHref={printHref}
      title="Payslip preview"
      isPreviewFallback
      embedded
    />
  );
}
