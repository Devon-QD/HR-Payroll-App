import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { AnnouncementsDashboardPanel } from "@/src/modules/communication/announcements/components/announcements-dashboard-panel";
import { ContactHelpCard } from "@/src/modules/communication/helpdesk/components/contact-help-card";
import { EmployeeProfile } from "@/src/modules/hr/components/employee-profile";
import { MeEmploymentPulse } from "@/src/modules/hr/components/me-employment-pulse";
import { MeOverviewAttention } from "@/src/modules/hr/components/me-overview-attention";
import { MeOverviewTimeline } from "@/src/modules/hr/components/me-overview-timeline";
import { getEmployeeProfile } from "@/src/modules/hr/data/get-employee-form-data";
import { countPendingCorrespondenceAcknowledgements } from "@/src/modules/hr/data/get-employee-correspondence";
import { countExpiringEmployeeFileItems } from "@/src/modules/hr/data/get-employee-file-extras";
import { getSelfServiceProfileExtras } from "@/src/modules/hr/data/get-self-service-profile-extras";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { buildMeOverviewAttentionItems } from "@/src/modules/hr/lib/me-overview-attention-items";
import { requiresEmployeeFile } from "@/src/modules/hr/lib/workforce-category";
import { getMostRecentPostedPayslip } from "@/src/modules/payroll/data/get-pay-runs";
import {
  formatPayslipPeriodLabel,
  resolveDefaultLivePayslipPeriod,
} from "@/src/modules/payroll/lib/payslip-preview";

export const metadata: Metadata = {
  title: "My Profile",
};

export const dynamic = "force-dynamic";

/**
 * My profile Overview — same block order as HR employee Overview:
 * 1. Needs attention (ESS)
 * 2. Current employment pulse
 * 3. Personal information (record)
 * 4. Timeline (span graph + activity)
 */
export default async function MyProfilePage() {
  const capabilities = await requireAuthenticatedCapabilities();

  if (!capabilities.can("people.profile.view_own")) {
    redirect("/");
  }

  if (!capabilities.employeeId) {
    return (
      <HubEmptyState message="No employee record is linked to your account." />
    );
  }

  const employeeId = capabilities.employeeId;

  const [
    employee,
    extras,
    postedPayslip,
    pendingCorrespondenceCount,
    expiringFileCount,
  ] = await Promise.all([
    getEmployeeProfile(employeeId),
    getSelfServiceProfileExtras(employeeId),
    getMostRecentPostedPayslip(employeeId),
    countPendingCorrespondenceAcknowledgements(employeeId),
    countExpiringEmployeeFileItems(employeeId),
  ]);

  if (!employee) {
    notFound();
  }

  const coverageStartCandidates = [
    employee.hireDate,
    employee.currentContract?.startDate,
  ].filter((value): value is string => Boolean(value));
  const coverageStartDate =
    coverageStartCandidates.sort((a, b) => b.localeCompare(a))[0] ?? null;
  const previewPeriod = resolveDefaultLivePayslipPeriod({
    coverageStartDate,
  });
  const mostRecentPayslipHref = postedPayslip
    ? "/me/payslip"
    : `/me/payslip?period=${previewPeriod}&preview=1`;
  const mostRecentPayslipPeriodLabel = postedPayslip
    ? `${postedPayslip.periodName} (posted)`
    : `${formatPayslipPeriodLabel(previewPeriod) ?? "current period"} (preview)`;

  const attentionItems = buildMeOverviewAttentionItems({
    pendingCorrespondenceCount,
    expiringFileCount,
    leaveBalances: extras.leaveBalances,
    vacationForfeitureWarning: extras.vacationForfeitureWarning,
    canRequestLeave:
      capabilities.can("leave.request") &&
      requiresEmployeeFile(employee.workforceCategory),
    mostRecentPayslipHref,
    mostRecentPayslipPeriodLabel,
    mostRecentPayslipIsPosted: Boolean(postedPayslip),
  });

  return (
    <>
      <MeOverviewAttention items={attentionItems} />
      <AnnouncementsDashboardPanel />
      <ContactHelpCard />

      <MeEmploymentPulse
        employee={employee}
        supervisor={extras.supervisor}
        showPayAmounts
      />

      <EmployeeProfile
        employee={employee}
        isOwnProfile
        isSelfService
        embedded
        recordOnly
        supervisor={extras.supervisor}
      />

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
    </>
  );
}
