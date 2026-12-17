import type { Metadata } from "next";
import { Settings2 } from "lucide-react";

import { NotFoundState } from "@/src/components/app/states/states";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { ConfigWorkspaceEditor } from "@/src/modules/employment-config/components/workspace/config-workspace";
import { getConfigWorkspace } from "@/src/modules/employment-config/data/get-config-workspace";
import { ProbationWarningForm } from "@/src/modules/hr/components/probation-warning-form";
import { getProbationWarningDays } from "@/src/modules/hr/data/probation-warning";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Employment setup" };
export const dynamic = "force-dynamic";

/**
 * Settings → People & HR → Employment configuration: operating model,
 * employment models, fields, display configuration, overview layouts,
 * register views, identification and history. Everything is edited as a
 * draft and takes effect only when published. The probation warning window
 * is a plain setting saved straight away, edited only here.
 */
export default async function EmploymentConfigurationPage() {
  const capabilities = await requireAuthenticatedCapabilities();
  if (!capabilities.canAny("employment_config.view", "employment_config.manage", "employment_config.publish")) {
    return <NotFoundState description="Employment configuration needs the view employment configuration permission." />;
  }
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return <NotFoundState />;
  const [workspace, probationWarningDays] = await Promise.all([
    getConfigWorkspace(organizationId),
    getProbationWarningDays(organizationId),
  ]);
  return (
    <SettingsSectionChrome
      title="Employment setup"
      icon={Settings2}
      description="How employment records are classified, captured and presented. Changes are drafted, previewed and published; existing records are never reclassified."
    >
      <section
        id="probation-warning"
        aria-labelledby="probation-warning-heading"
        className="mb-6 space-y-3 rounded-lg border border-border p-4"
        data-testid="probation-warning"
      >
        <h2 id="probation-warning-heading" className="text-base font-semibold text-heading">
          Probation ending warning
        </h2>
        <ProbationWarningForm
          days={probationWarningDays}
          canChange={capabilities.can("employment_config.manage")}
        />
      </section>
      <ConfigWorkspaceEditor
        key={`${workspace.published.versionNumber ?? "built-in"}:${workspace.draft?.updatedAt ?? "none"}`}
        workspace={workspace}
        canManage={capabilities.can("employment_config.manage")}
        canPublish={capabilities.can("employment_config.publish")}
      />
    </SettingsSectionChrome>
  );
}
