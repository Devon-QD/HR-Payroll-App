import type { Metadata } from "next";
import { Settings2 } from "lucide-react";

import { NotFoundState } from "@/src/components/app/states/states";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { ConfigWorkspaceEditor } from "@/src/modules/employment-config/components/workspace/config-workspace";
import { getConfigWorkspace } from "@/src/modules/employment-config/data/get-config-workspace";
import { DocumentRemindersForm } from "@/src/modules/hr/components/document-reminders-form";
import { EmployeeFilePackForm } from "@/src/modules/hr/components/employee-file-pack-form";
import { ProbationWarningForm } from "@/src/modules/hr/components/probation-warning-form";
import { CHOOSABLE_CHECKLIST_ITEM_TYPES } from "@/src/modules/hr/lib/employee-file-checklist";
import { packChoiceFor } from "@/src/modules/hr/lib/employee-file-pack-choices";
import { ensureDefaultEmployeeFilePack } from "@/src/modules/hr/services/employee-file-packs";
import { prisma } from "@/lib/prisma";
import { getDocumentReminders } from "@/src/modules/hr/data/document-reminders";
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
  const [workspace, probationWarningDays, documentReminders, packItems] = await Promise.all([
    getConfigWorkspace(organizationId),
    getProbationWarningDays(organizationId),
    getDocumentReminders(organizationId),
    ensureDefaultEmployeeFilePack(organizationId).then(({ id }) =>
      prisma.employeeFilePackItem.findMany({
        where: { packId: id },
        select: { itemType: true, required: true },
      }),
    ),
  ]);
  const packChoices = Object.fromEntries(
    CHOOSABLE_CHECKLIST_ITEM_TYPES.map((itemType) => [itemType, packChoiceFor(itemType, packItems)]),
  );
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
      <section
        id="document-reminders"
        aria-labelledby="document-reminders-heading"
        className="mb-6 space-y-3 rounded-lg border border-border p-4"
        data-testid="document-reminders"
      >
        <div>
          <h2 id="document-reminders-heading" className="text-base font-semibold text-heading">
            Document expiry reminders
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            For licences, permits, certificates and training that have an expiry date.
          </p>
        </div>
        <DocumentRemindersForm
          settings={documentReminders}
          canChange={capabilities.can("employment_config.manage")}
        />
      </section>
      <section
        id="employee-file-documents"
        aria-labelledby="employee-file-documents-heading"
        className="mb-6 space-y-3 rounded-lg border border-border p-4"
        data-testid="employee-file-documents"
      >
        <h2 id="employee-file-documents-heading" className="text-base font-semibold text-heading">
          Employee file documents
        </h2>
        <EmployeeFilePackForm
          choices={packChoices}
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
