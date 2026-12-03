"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { MessageSquarePlus, UserRound } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { RecordSectionHead } from "@/src/components/record/record-shell";
import { useAuth } from "@/src/modules/auth/context/auth-provider";
import { EmployeeRecordFrame } from "@/src/modules/hr/components/employee-record-frame";
import { MePageHeader } from "@/src/modules/hr/components/me-page-header";
import type { MeChromeData } from "@/src/modules/hr/data/get-me-chrome";
import type { EmployeeRecordSummary } from "@/src/modules/hr/data/get-employee-record-summary";
import {
  filterMeProfileTabs,
  isMeProfileTabActive,
  meProfileTabs,
} from "@/src/modules/hr/lib/me-profile-tabs";

/**
 * Nested Me routes that own their own page header (create / entity detail).
 * Skip identity + tabs so we do not stack Me chrome with a second h1.
 */
export function isMeOwnedHeaderPath(pathname: string): boolean {
  if (pathname === "/me/leave/new" || pathname.startsWith("/me/leave/new/")) {
    return true;
  }
  if (pathname === "/me/payslip" || pathname.startsWith("/me/payslip/")) {
    return true;
  }
  if (/^\/me\/assets\/[^/]+/.test(pathname)) {
    return true;
  }
  if (/^\/me\/documents\/[^/]+/.test(pathname)) {
    return true;
  }
  return false;
}

function resolveMeSectionLabel(pathname: string): string {
  for (const tab of meProfileTabs) {
    if (isMeProfileTabActive(pathname, tab.href)) {
      return tab.label;
    }
  }
  return "Profile";
}

type MeProfileChromeProps = {
  chrome: MeChromeData;
  assetsEnabled: boolean;
  /** Band chips + summary rail data (null without an employee record). */
  summary: EmployeeRecordSummary | null;
  canChangePhoto: boolean;
  children: ReactNode;
};

/** Self-service change requests are not built yet (owner decision). */
function RequestChangeAction() {
  return (
    <Tooltip>
      <TooltipTrigger render={<span tabIndex={0} className="inline-flex rounded-full" />}>
        <Button type="button" variant="outline" disabled aria-describedby="me-request-change-soon">
          <MessageSquarePlus aria-hidden />
          Request a change
        </Button>
      </TooltipTrigger>
      <TooltipContent id="me-request-change-soon">Coming soon</TooltipContent>
    </Tooltip>
  );
}

/**
 * Client chrome for /me/(profile) — record page v2 band, tabs and summary
 * rail, same as the HR employee record. Deep create/detail routes render
 * children only (their own header).
 */
export function MeProfileChrome({
  chrome,
  assetsEnabled,
  summary,
  canChangePhoto,
  children,
}: MeProfileChromeProps) {
  const pathname = usePathname();
  const { canAny, user } = useAuth();
  const skipChrome = isMeOwnedHeaderPath(pathname);
  const section = resolveMeSectionLabel(pathname);

  if (skipChrome) {
    return <>{children}</>;
  }

  if (!chrome.hasEmployeeRecord || !summary || !chrome.employeeId) {
    return (
      <>
        <MePageHeader title={chrome.displayName} icon={null} />
        {children}
      </>
    );
  }

  const { primary, more } = filterMeProfileTabs(meProfileTabs, {
    canAny,
    workforceCategory: user?.employee?.workforceCategory ?? chrome.workforceCategory,
    assetsEnabled,
    hasDirectReports: chrome.hasDirectReports,
    hasAppraisals: chrome.hasAppraisals,
  });
  const toTab = (tab: (typeof meProfileTabs)[number]) => ({
    id: tab.id,
    href: tab.href,
    label: tab.label,
    current: isMeProfileTabActive(pathname, tab.href),
  });
  const activeTab = [...primary, ...more].find((tab) =>
    isMeProfileTabActive(pathname, tab.href),
  );

  return (
    <EmployeeRecordFrame
      identity={{
        id: chrome.employeeId,
        displayName: chrome.displayName,
        firstName: chrome.firstName,
        lastName: chrome.lastName,
        employeeNumber: chrome.employeeNumber,
        workforceCategory: chrome.workforceCategory,
        positionTitle: chrome.positionTitle,
        departmentName: chrome.departmentName,
      }}
      summary={summary}
      tabs={primary.map(toTab)}
      moreTabs={more.map(toTab)}
      tabsLabel="My profile sections"
      canChangePhoto={canChangePhoto}
      canSeeRoutingIssues={canAny("people.manage")}
      actions={<RequestChangeAction />}
    >
      {/* The Overview tab needs no heading: the band's active tab names it. */}
      {pathname === "/me" ? null : (
        <RecordSectionHead icon={activeTab?.icon ?? UserRound} title={section} />
      )}
      {children}
      <p className="text-xs text-muted-foreground">
        <Link href="/privacy" className="underline-offset-4 hover:underline">
          Privacy notice
        </Link>
        {" — how we use personal information in this system."}
      </p>
    </EmployeeRecordFrame>
  );
}
