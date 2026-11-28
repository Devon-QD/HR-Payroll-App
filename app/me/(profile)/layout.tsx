import type { ReactNode } from "react";

import { PageShell } from "@/src/components/layout/page-shell";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { MeProfileChrome } from "@/src/modules/hr/components/me-profile-chrome";
import { getMeChrome } from "@/src/modules/hr/data/get-me-chrome";

/**
 * Profile chrome for /me/* — intentionally NOT applied to print routes
 * (e.g. /me/payslip/print), which live outside this route group.
 *
 * Identity row tracks the active Me tab; deep create/detail routes skip
 * chrome so their own headers are the single source.
 */
export default async function MeProfileLayout({
  children,
}: {
  children: ReactNode;
}) {
  const [chrome, assetsEnabled] = await Promise.all([
    getMeChrome(),
    isFeatureEnabled("assets"),
  ]);

  return (
    <PageShell size="lg">
      <MeProfileChrome chrome={chrome} assetsEnabled={assetsEnabled}>
        {children}
      </MeProfileChrome>
    </PageShell>
  );
}
