import type { Metadata } from "next";

import { NotFoundState } from "@/src/components/app/states/states";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { appConfig, buildLabel } from "@/src/config/app.config";
import { UpdatePanel } from "@/src/modules/admin/components/update-panel";
import { canServerInstallUpdates, getLatestUpdateRun } from "@/src/modules/admin/data/app-updates";
import { requireRecentMfa } from "@/src/modules/auth/data/require-recent-mfa";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Updates" };
export const dynamic = "force-dynamic";

/** Settings → System → Updates: find a newer released version on GitHub and install it. */
export default async function UpdatesPage() {
  const capabilities = await requireAuthenticatedCapabilities();
  if (!capabilities.can("administration.view")) return <NotFoundState />;
  const [serverReady, run] = await Promise.all([canServerInstallUpdates(), getLatestUpdateRun()]);
  const mfa = capabilities.isSystemAdmin && serverReady ? await requireRecentMfa({ next: "/settings/updates" }) : null;
  return (
    <PageShell size="md">
      <PageHeader title="Updates" description="See whether a newer version of the app has been released, what it brings, and install it." />
      <UpdatePanel
        running={buildLabel()}
        runningVersion={`v${appConfig.version}`}
        install={!serverReady ? "not-set-up" : !capabilities.isSystemAdmin ? "not-allowed" : "ready"}
        verify={mfa && !mfa.ok ? { href: mfa.href, setUp: mfa.reason === "not_enrolled" } : null}
        latestRun={run}
      />
    </PageShell>
  );
}
