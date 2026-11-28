import { EmployeeEmploymentPulse } from "@/src/modules/hr/components/employee-employment-pulse";
import type { EmployeeProfileRecord } from "@/src/modules/hr/data/get-employee-form-data";
import type { SelfServiceSupervisorSummary } from "@/src/modules/hr/data/get-self-service-profile-extras";

type MeEmploymentPulseProps = {
  employee: EmployeeProfileRecord;
  supervisor?: SelfServiceSupervisorSummary | null;
  /**
   * Own compensation — same visibility as `/me/contracts` and `/me/payslips`
   * (`people.profile.view_own`). Defaults true on `/me`.
   */
  showPayAmounts?: boolean;
};

/**
 * ESS Current Employment pulse for `/me` — same chrome as HR Overview,
 * forced self-service (no deep-link CTAs, no people.manage actions).
 */
export function MeEmploymentPulse({
  employee,
  supervisor = null,
  showPayAmounts = true,
}: MeEmploymentPulseProps) {
  return (
    <EmployeeEmploymentPulse
      employee={employee}
      supervisor={supervisor}
      isSelfService
      canManage={false}
      showPayAmounts={showPayAmounts}
    />
  );
}
