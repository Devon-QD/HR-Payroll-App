import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { EmploymentHistoryView } from "@/src/modules/hr/components/employment-history-view";
import { getEmployeeProfile } from "@/src/modules/hr/data/get-employee-form-data";
import { getMeEmployeeTimeline } from "@/src/modules/hr/data/get-employee-timeline";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = {
  title: "My history",
};

export const dynamic = "force-dynamic";

/** My Profile → History: employment bar, what's coming up, and activity. */
export default async function MyHistoryPage() {
  const capabilities = await requireAuthenticatedCapabilities();
  if (!capabilities.can("people.profile.view_own") || !capabilities.employeeId) {
    redirect("/me");
  }

  const [employee, timeline] = await Promise.all([
    getEmployeeProfile(capabilities.employeeId),
    getMeEmployeeTimeline(),
  ]);
  if (!employee) {
    notFound();
  }
  // Board members are payroll-only: no HR history.
  if (employee.workforceCategory === "BOARD") {
    redirect("/me");
  }

  return (
    <EmploymentHistoryView
      timeline={timeline}
      viewer={{ isSelf: true, seesLeaveBalance: true, seesRenewalDecision: false }}
    />
  );
}
