"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { employmentStatusBadgeVariant } from "@/src/config/ui-colors";
import { personInitials } from "@/src/lib/person-initials";
import { MePageHeader } from "@/src/modules/hr/components/me-page-header";
import { MeProfileTabs } from "@/src/modules/hr/components/me-profile-tabs";
import type { MeChromeData } from "@/src/modules/hr/data/get-me-chrome";
import { employeeHeaderBadgeLabel } from "@/src/modules/hr/lib/employee-leadership-role";
import {
  isMeProfileTabActive,
  meProfileTabs,
} from "@/src/modules/hr/lib/me-profile-tabs";

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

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
  children: ReactNode;
};

/**
 * Client chrome for /me/(profile) — identity section tracks the active tab;
 * deep create/detail routes render children only (their own header).
 */
export function MeProfileChrome({
  chrome,
  assetsEnabled,
  children,
}: MeProfileChromeProps) {
  const pathname = usePathname();
  const skipChrome = isMeOwnedHeaderPath(pathname);
  const section = resolveMeSectionLabel(pathname);
  const leadershipRole = chrome.leadershipRole;
  const description =
    chrome.workforceCategory === "BOARD"
      ? "Board member"
      : chrome.positionTitle
        ? chrome.positionTitle
        : undefined;

  if (skipChrome) {
    return <>{children}</>;
  }

  if (!chrome.hasEmployeeRecord) {
    return (
      <>
        <MePageHeader title={chrome.displayName} icon={null} />
        {children}
      </>
    );
  }

  return (
    <>
      <MePageHeader
        code={chrome.employeeNumber ?? undefined}
        title={chrome.displayName}
        section={section}
        description={description}
        icon={null}
        avatar={personInitials(chrome.firstName, chrome.lastName)}
        badge={
          <Badge variant="outline">
            {employeeHeaderBadgeLabel(leadershipRole, chrome.positionTitle)}
          </Badge>
        }
        status={
          <>
            {chrome.employmentStatus ? (
              <Badge
                variant={employmentStatusBadgeVariant(chrome.employmentStatus)}
              >
                {label(chrome.employmentStatus)}
              </Badge>
            ) : null}
            {chrome.employmentType ? (
              <Badge variant="outline">{label(chrome.employmentType)}</Badge>
            ) : null}
          </>
        }
      />
      <MeProfileTabs
        assetsEnabled={assetsEnabled}
        hasDirectReports={chrome.hasDirectReports}
        sticky
      />
      {children}
      <p className="text-xs text-muted-foreground">
        <Link href="/privacy" className="underline-offset-4 hover:underline">
          Privacy notice
        </Link>
        {" — how we use personal information in this system."}
      </p>
    </>
  );
}
