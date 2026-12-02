import type { ReactNode } from "react";

import { PageShell } from "@/src/components/layout/page-shell";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { MeProfileChrome } from "@/src/modules/hr/components/me-profile-chrome";
import { getEmployeeRecordSummary } from "@/src/modules/hr/data/get-employee-record-summary";
import { getMeChrome } from "@/src/modules/hr/data/get-me-chrome";
import { canChangeProfilePhoto } from "@/src/modules/hr/data/profile-photo";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

/**
 * Profile chrome for /me/* — intentionally NOT applied to print routes
 * (e.g. /me/payslip/print), which live outside this route group.
 *
 * Record page v2: band (photo, chips, tabs) + summary rail, the same frame
 * as the HR employee record. Deep create/detail routes skip chrome so their
 * own headers are the single source.
 */
export default async function MeProfileLayout({
  children,
}: {
  children: ReactNode;
}) {
  const [chrome, assetsEnabled, capabilities] = await Promise.all([
    getMeChrome(),
    isFeatureEnabled("assets"),
    requireAuthenticatedCapabilities(),
  ]);

  const loadedSummary = chrome.employeeId
    ? await getEmployeeRecordSummary(chrome.employeeId, true)
    : null;
  // The leave-routing message is internal: only HR receives it.
  const summary =
    loadedSummary?.supervisor?.issueMessage && !capabilities.can("people.manage")
      ? {
          ...loadedSummary,
          supervisor: { ...loadedSummary.supervisor, issueMessage: null },
        }
      : loadedSummary;
  const canChangePhoto =
    summary && chrome.employeeId
      ? await canChangeProfilePhoto({
          capabilities,
          employeeId: chrome.employeeId,
          organizationId: summary.organizationId,
        })
      : false;

  return (
    <PageShell size="lg">
      <MeProfileChrome
        chrome={chrome}
        assetsEnabled={assetsEnabled}
        summary={summary}
        canChangePhoto={canChangePhoto}
      >
        {children}
      </MeProfileChrome>
    </PageShell>
  );
}
