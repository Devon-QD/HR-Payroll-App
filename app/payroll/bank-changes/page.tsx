import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { ChangeRequestQueue } from "@/src/modules/hr/components/change-request-queue";
import { getChangeRequestQueue } from "@/src/modules/hr/data/get-employee-change-requests";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";

export const metadata: Metadata = {
  title: "Payroll · Bank changes",
};

export const dynamic = "force-dynamic";

/** Payroll hub tab: bank changes asked for by employees or entered by payroll. */
export default async function PayrollBankChangesPage() {
  const capabilities = await requirePayrollViewAccess();
  if (!capabilities.canAny("payroll.bank_accounts.update", "payroll.manage")) notFound();
  const organizationId = await getSessionOrganizationId();
  const queue = organizationId ? await getChangeRequestQueue(organizationId, "BANK") : { pending: [], decided: [] };
  return (
    <div className="flex flex-col gap-3.5">
      <ChangeRequestQueue
        kind="BANK"
        pending={queue.pending}
        decided={queue.decided}
        viewerUserId={capabilities.userId}
        viewerEmployeeId={capabilities.employeeId ?? null}
        now={new Date().toISOString()}
      />
    </div>
  );
}
