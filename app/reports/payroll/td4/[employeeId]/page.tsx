import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { Td4EmployeeDetailView } from "@/src/modules/payroll/components/td4-employee-detail-view";
import { getTd4EmployeeDetail } from "@/src/modules/payroll/data/get-td4-employee-detail";
import { getTd4CertificateVersions } from "@/src/modules/payroll/data/get-td4-certificates";
import { Td4CertificateHistory } from "@/src/modules/payroll/components/td4-certificate-history";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";
import { resolveTd4Year } from "@/src/modules/payroll/lib/td4-download";

export const metadata: Metadata = { title: "Employee TD4" };
export const dynamic = "force-dynamic";

/** Reports → TD4 → one employee: every figure and the payslips behind it. */
export default async function Td4EmployeePage({
  params,
  searchParams,
}: {
  params: Promise<{ employeeId: string }>;
  searchParams: Promise<{ year?: string }>;
}) {
  const capabilities = await requirePayrollViewAccess();
  const [{ employeeId }, { year }] = await Promise.all([params, searchParams]);
  const detail = await getTd4EmployeeDetail(resolveTd4Year(year), employeeId);
  if (!detail) notFound();
  const versions = await getTd4CertificateVersions(detail.year, employeeId);
  const canChange = capabilities.canAny("payroll.setup", "payroll.manage");
  return (
    <PageShell size="lg">
      <PageHeader title={`TD4 ${detail.year}: ${detail.record.employeeName}`} description="Where each figure on this TD4 comes from, month by month." />
      <div className="space-y-6">
        <Td4CertificateHistory year={detail.year} record={detail.record} versions={versions} canChange={canChange} />
        <Td4EmployeeDetailView detail={detail} />
      </div>
    </PageShell>
  );
}
