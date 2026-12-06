import type { Metadata } from "next";
import { Settings2 } from "lucide-react";

import { NotFoundState } from "@/src/components/app/states/states";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { ConfigWorkspaceEditor } from "@/src/modules/employment-config/components/workspace/config-workspace";
import { getConfigWorkspace } from "@/src/modules/employment-config/data/get-config-workspace";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Employment Configuration" };
export const dynamic = "force-dynamic";

/**
 * Settings → People & HR → Employment configuration: operating model,
 * employment models, fields, display configuration, overview layouts,
 * register views, identification and history. Everything is edited as a
 * draft and takes effect only when published.
 */
export default async function EmploymentConfigurationPage() {
  const capabilities = await requireAuthenticatedCapabilities();
  if (!capabilities.canAny("employment_config.view", "employment_config.manage", "employment_config.publish")) {
    return <NotFoundState description="Employment configuration needs the view employment configuration permission." />;
  }
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return <NotFoundState />;
  const workspace = await getConfigWorkspace(organizationId);
  return (
    <SettingsSectionChrome
      title="Employment Configuration"
      icon={Settings2}
      description="How employment records are classified, captured and presented. Changes are drafted, previewed and published; existing records are never reclassified."
    >
      <ConfigWorkspaceEditor
        key={`${workspace.published.versionNumber ?? "built-in"}:${workspace.draft?.updatedAt ?? "none"}`}
        workspace={workspace}
        canManage={capabilities.can("employment_config.manage")}
        canPublish={capabilities.can("employment_config.publish")}
      />
    </SettingsSectionChrome>
  );
}
