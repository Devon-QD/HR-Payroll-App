import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { BreadcrumbLabelOverridesProvider } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageShell } from "@/src/components/layout/page-shell";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { EmployeeEntityNav } from "@/src/modules/hr/components/employee-entity-nav";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { personInitials } from "@/src/lib/person-initials";
import type { EmployeeEntityChrome } from "@/src/modules/hr/data/get-employee-entity-chrome";
import type { EmployeeEntityTabId } from "@/src/modules/hr/lib/employee-entity-tabs";
import { employeeHeaderBadgeLabel } from "@/src/modules/hr/lib/employee-leadership-role";

const SECTION_LABEL: Record<EmployeeEntityTabId, string> = {
  profile: "Overview",
  contracts: "Contracts",
  file: "Employee file",
  "job-description": "Job description",
  appraisals: "Appraisals",
  assets: "Assets",
  payroll: "Payroll",
};

type EmployeeSectionChromeProps = {
  chrome: EmployeeEntityChrome;
  current: EmployeeEntityTabId;
  /**
   * Section after the slash. Defaults from `current` tab.
   * @deprecated Prefer relying on `current`; kept for one-off overrides.
   */
  title?: string;
  section?: string;
  description?: string;
  /** Status / meta badges on the right of the identity row. */
  status?: ReactNode;
  actions?: ReactNode;
  /** Override the default leadership badge from chrome. */
  badge?: ReactNode;
  children: ReactNode;
  size?: "md" | "lg" | "xl";
  /** Feature gate — hide Assets tab when false. Resolved from FeatureControl when omitted. */
  assetsEnabled?: boolean;
  /** Feature gate — hide Payroll tab when false. Resolved from FeatureControl when omitted. */
  payrollEnabled?: boolean;
};

/**
 * Shared People identity header + section tabs for employee-linked pages.
 * Matches `/me` density: `[emp#] [Name] / [section]` + tab sub-nav, neutral
 * chrome (no role-tinted bands). AppHeader crumbs own parent navigation.
 */
export async function EmployeeSectionChrome({
  chrome,
  current,
  title,
  section,
  description,
  status,
  actions,
  badge,
  children,
  size = "xl",
  assetsEnabled: assetsEnabledProp,
  payrollEnabled: payrollEnabledProp,
}: EmployeeSectionChromeProps) {
  const [assetsFeature, payrollFeature] = await Promise.all([
    assetsEnabledProp === undefined
      ? isFeatureEnabled("assets")
      : Promise.resolve(assetsEnabledProp),
    payrollEnabledProp === undefined
      ? isFeatureEnabled("payroll")
      : Promise.resolve(payrollEnabledProp),
  ]);

  const sectionLabel = section ?? title ?? SECTION_LABEL[current];
  const metaDescription =
    description ??
    (chrome.workforceCategory === "BOARD"
      ? "Board member"
      : chrome.positionTitle
        ? chrome.positionTitle
        : undefined);

  const facts = [
    chrome.departmentName
      ? { label: "Department", value: chrome.departmentName }
      : null,
    chrome.hireDate
      ? {
          label: chrome.workforceCategory === "BOARD" ? "Appointed" : "Started",
          value: new Intl.DateTimeFormat("en-TT", {
            day: "numeric",
            month: "short",
            year: "numeric",
            timeZone: "UTC",
          }).format(chrome.hireDate),
        }
      : null,
  ].filter((fact) => fact !== null);

  const leadershipBadge = (
    <Badge variant="outline">
      {employeeHeaderBadgeLabel(chrome.leadershipRole, chrome.positionTitle)}
    </Badge>
  );

  return (
    <BreadcrumbLabelOverridesProvider
      labels={{ [`/people/employees/${chrome.id}`]: chrome.displayName }}
    >
    <PageShell size={size}>
      <PeoplePageHeader
        code={chrome.employeeNumber}
        title={chrome.displayName}
        section={sectionLabel}
        description={metaDescription}
        status={status}
        actions={actions}
        badge={badge ?? leadershipBadge}
        avatar={personInitials(chrome.firstName, chrome.lastName)}
        facts={facts}
      />

      <EmployeeEntityNav
        employeeId={chrome.id}
        current={current}
        workforceCategory={chrome.workforceCategory}
        isFullEmployee={chrome.isFullEmployee}
        assetsEnabled={assetsFeature}
        payrollEnabled={payrollFeature}
        sticky
      />

      {children}
    </PageShell>
    </BreadcrumbLabelOverridesProvider>
  );
}
