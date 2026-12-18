import type { ReactNode } from "react";
import Link from "next/link";
import {
  BriefcaseBusiness,
  ClipboardCheck,
  FileSignature,
  FileText,
  FolderOpen,
  History,
  Laptop,
  Pencil,
  UserRound,
  Wallet,
  Waypoints,
  type LucideIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { BreadcrumbLabelOverridesProvider } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageShell } from "@/src/components/layout/page-shell";
import { RecordSectionHead } from "@/src/components/record/record-shell";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { EmployeeRecordFrame } from "@/src/modules/hr/components/employee-record-frame";
import type { EmployeeEntityChrome } from "@/src/modules/hr/data/get-employee-entity-chrome";
import { getEmployeeRecordSummary } from "@/src/modules/hr/data/get-employee-record-summary";
import { canChangeProfilePhoto } from "@/src/modules/hr/data/profile-photo";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import {
  employeeEntityTabs,
  type EmployeeEntityTabId,
} from "@/src/modules/hr/lib/employee-entity-tabs";
import { employeeTabAllowed } from "@/src/modules/hr/lib/employee-tab-access";
import { getCachedEmployeeSupervisor } from "@/src/modules/hr/data/resolve-employee-supervisor";

const SECTION_LABEL: Record<EmployeeEntityTabId, string> = {
  profile: "Overview",
  joining: "Joining and leaving",
  contracts: "Contracts",
  file: "Employee file",
  "job-description": "Job description",
  appraisals: "Appraisals",
  assets: "Assets",
  payroll: "Payroll",
  history: "History",
};

const SECTION_ICON: Record<EmployeeEntityTabId, LucideIcon> = {
  profile: UserRound,
  joining: Waypoints,
  contracts: FileSignature,
  file: FolderOpen,
  "job-description": FileText,
  appraisals: ClipboardCheck,
  assets: Laptop,
  payroll: Wallet,
  history: History,
};

type EmployeeSectionChromeProps = {
  chrome: EmployeeEntityChrome;
  current: EmployeeEntityTabId;
  /**
   * Section heading above the body. Defaults from `current` tab.
   * @deprecated Prefer relying on `current`; kept for one-off overrides.
   */
  title?: string;
  section?: string;
  description?: string;
  /** @deprecated Status now shows as chips on the record band. */
  status?: ReactNode;
  /** Page actions: shown as pill buttons on the band. */
  actions?: ReactNode;
  /** @deprecated The position shows in the band subtitle. */
  badge?: ReactNode;
  children?: ReactNode;
  /**
   * Band and tabs only (no rail, no section heading, no body) for tabs that
   * draw their own page below, e.g. the payroll setup form.
   */
  bandOnly?: boolean;
  size?: "md" | "lg" | "xl";
  /** Feature gate — hide Assets tab when false. Resolved from FeatureControl when omitted. */
  assetsEnabled?: boolean;
  /** Feature gate — hide Payroll tab when false. Resolved from FeatureControl when omitted. */
  payrollEnabled?: boolean;
};

/**
 * Record page v2 frame for every HR employee tab: bold band with photo,
 * status chips, pill actions and tabs; summary rail; section heading.
 * AppHeader crumbs own parent navigation.
 */
export async function EmployeeSectionChrome({
  chrome,
  current,
  title,
  section,
  description,
  actions,
  children,
  bandOnly = false,
  size = "xl",
  assetsEnabled: assetsEnabledProp,
  payrollEnabled: payrollEnabledProp,
}: EmployeeSectionChromeProps) {
  const capabilities = await requireAuthenticatedCapabilities();
  const isOwn = capabilities.employeeId === chrome.id;
  const canManage = capabilities.can("people.manage");
  const includeLeave =
    isOwn ||
    canManage ||
    capabilities.can("leave.manage") ||
    capabilities.can("leave.approve");

  // Reporting officers see the employee file: only look up the line when
  // nothing else already decides it.
  const checkSupervisor = Boolean(
    !canManage && !isOwn && capabilities.employeeId && capabilities.can("people.profile.view_own"),
  );
  const [assetsFeature, payrollFeature, summary, line] = await Promise.all([
    assetsEnabledProp === undefined
      ? isFeatureEnabled("assets")
      : Promise.resolve(assetsEnabledProp),
    payrollEnabledProp === undefined
      ? isFeatureEnabled("payroll")
      : Promise.resolve(payrollEnabledProp),
    getEmployeeRecordSummary(chrome.id, includeLeave),
    checkSupervisor ? getCachedEmployeeSupervisor(chrome.id) : Promise.resolve(null),
  ]);
  const isSupervisor = checkSupervisor && line?.supervisorEmployeeId === capabilities.employeeId;

  const isBoard = chrome.workforceCategory === "BOARD";
  const canChangePhoto = summary
    ? await canChangeProfilePhoto({
        capabilities,
        employeeId: chrome.id,
        organizationId: summary.organizationId,
        isBoardMember: isBoard,
      })
    : false;

  const { primary, more } = employeeEntityTabs({
    employeeId: chrome.id,
    current,
    workforceCategory: chrome.workforceCategory,
    isFullEmployee: chrome.isFullEmployee,
    assetsEnabled: assetsFeature,
    payrollEnabled: payrollFeature,
    allowed: (tab) =>
      employeeTabAllowed(tab, {
        can: (code) => capabilities.can(code as Parameters<typeof capabilities.can>[0]),
        canAny: (...codes) =>
          capabilities.canAny(...(codes as Parameters<typeof capabilities.canAny>)),
        isOwn,
        isSupervisor,
      }),
  });

  const sectionLabel = section ?? title ?? SECTION_LABEL[current];
  // Board members are payroll-only: no new HR actions on their band.
  const editAction =
    current === "profile" && canManage && !isBoard ? (
      <Button
        nativeButton={false}
        render={<Link href={`/people/employees/${chrome.id}/edit`} />}
      >
        <Pencil aria-hidden />
        Edit profile
      </Button>
    ) : null;

  // The Overview tab needs no heading: the band's active tab names it.
  const showHeading = current !== "profile" || Boolean(section ?? title);
  const body = bandOnly ? null : (
    <>
      {showHeading ? (
        <div className="space-y-1">
          <RecordSectionHead icon={SECTION_ICON[current] ?? BriefcaseBusiness} title={sectionLabel} />
          {description ? (
            <p className="pl-[1.625rem] text-sm text-muted-foreground">{description}</p>
          ) : null}
        </div>
      ) : null}
      {children}
    </>
  );

  return (
    <BreadcrumbLabelOverridesProvider
      labels={{
        [`/people/employees/${chrome.id}`]: chrome.displayName,
        [`/people/employees/${chrome.id}/lifecycle`]: SECTION_LABEL.joining,
      }}
    >
      <PageShell size={size} className={bandOnly ? "pb-0 sm:pb-0 md:pb-0 lg:pb-0" : undefined}>
        {summary ? (
          <EmployeeRecordFrame
            identity={{
              id: chrome.id,
              displayName: chrome.displayName,
              firstName: chrome.firstName,
              lastName: chrome.lastName,
              employeeNumber: chrome.employeeNumber,
              workforceCategory: chrome.workforceCategory,
              positionTitle: chrome.positionTitle,
              departmentName: chrome.departmentName ?? null,
            }}
            summary={summary}
            tabs={primary}
            moreTabs={more}
            tabsLabel="Employee sections"
            canChangePhoto={canChangePhoto}
            showRail={!bandOnly}
            canSeeRoutingIssues={canManage}
            actions={
              editAction || actions ? (
                <>
                  {editAction}
                  {actions}
                </>
              ) : undefined
            }
          >
            {body}
          </EmployeeRecordFrame>
        ) : (
          body
        )}
      </PageShell>
    </BreadcrumbLabelOverridesProvider>
  );
}
