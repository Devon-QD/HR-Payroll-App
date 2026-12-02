import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { MeOverviewTimeline } from "@/src/modules/hr/components/me-overview-timeline";
import { getEmployeeProfile } from "@/src/modules/hr/data/get-employee-form-data";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = {
  title: "My history",
};

export const dynamic = "force-dynamic";

/** My Profile → History: employment span and every activity event. */
export default async function MyHistoryPage() {
  const capabilities = await requireAuthenticatedCapabilities();
  if (!capabilities.can("people.profile.view_own") || !capabilities.employeeId) {
    redirect("/me");
  }

  const employee = await getEmployeeProfile(capabilities.employeeId);
  if (!employee) {
    notFound();
  }
  // Board members are payroll-only: no HR history.
  if (employee.workforceCategory === "BOARD") {
    redirect("/me");
  }

  return (
    <MeOverviewTimeline
      employment={{
        hireDate: employee.hireDate,
        terminationDate: employee.terminationDate,
        contractStartDate: employee.currentContract?.startDate ?? null,
        contractEndDate: employee.currentContract?.endDate ?? null,
        probationEndDate: employee.currentContract?.probationEndDate ?? null,
        offboardingHref: null,
      }}
    />
  );
}
