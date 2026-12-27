import type { Metadata } from "next";
import Link from "next/link";

import { NotFoundState } from "@/src/components/app/states/states";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { todayIsoDate } from "@/src/lib/today";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { ExportSickPolicyButton, NewSickPolicyDraftButton, SickPolicyDetailsForm } from "@/src/modules/hr/components/sick-policy-forms";
import { SickPolicyVersionEditor } from "@/src/modules/hr/components/sick-policy-version-editor";
import {
  getActivatedSickPolicyVersions,
  getSickPolicyDetail,
  getSickPolicyOptions,
  getSickPolicyPeople,
} from "@/src/modules/hr/data/get-sick-policies";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";
import {
  describeSickStage,
  SICK_POLICY_COUNTING_LABELS,
  SICK_POLICY_MODEL_LABELS,
  SICK_POLICY_VERSION_STATE_LABELS,
  sickPolicyVersionState,
} from "@/src/modules/hr/lib/sick-policy";
import { PolicyCheckPanel } from "@/src/modules/hr/components/policy-check-panel";
import { getPolicyCheck } from "@/src/modules/hr/data/get-policy-check";

export const metadata: Metadata = { title: "Sick leave policy" };
export const dynamic = "force-dynamic";

export default async function SickPolicyPage({ params }: { params: Promise<{ policyId: string }> }) {
  await requireLeaveManageAccess();
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return <NotFoundState />;
  const { policyId } = await params;
  const policy = await getSickPolicyDetail(organizationId, policyId);
  if (!policy) return <NotFoundState />;
  const [options, people, activated] = await Promise.all([
    getSickPolicyOptions(organizationId),
    getSickPolicyPeople(organizationId),
    getActivatedSickPolicyVersions(organizationId),
  ]);
  const today = todayIsoDate();
  const draft = policy.versions.find((version) => version.status === "DRAFT");
  const history = policy.versions.filter((version) => version.status !== "DRAFT");
  const payClassName = new Map(options.payClasses.map((row) => [row.id, row.name]));

  const check = draft ? await getPolicyCheck(organizationId, "SICK_POLICY", draft.id) : null;

  return (
    <SettingsSectionChrome
      title={policy.name}
      description={policy.description ?? "A sick leave policy. Each change is a new version from a date."}
    >
      <div className="space-y-6">
        <p className="text-sm">
          <Link href="/people/leave/sick-policies" className="text-primary hover:underline">← All sick leave policies</Link>
        </p>
        <section className="rounded-xl border border-border bg-card p-5">
          <SickPolicyDetailsForm policy={policy} everActivated={policy.versions.some((version) => version.status === "ACTIVATED")} />
        </section>

        {check ? <PolicyCheckPanel check={check} /> : null}
        {draft ? (
          <>
            <h2 className="text-base font-semibold text-heading">Draft: version {draft.version}</h2>
            <SickPolicyVersionEditor
              key={draft.id}
              policyId={policy.id}
              policyName={policy.name}
              versionId={draft.id}
              version={draft.version}
              initial={draft}
              origin={draft.origin}
              options={options}
              people={people}
              activated={activated}
              today={today}
            />
          </>
        ) : policy.isArchived ? null : (
          <NewSickPolicyDraftButton policyId={policy.id} label={history.length > 0 ? "Start a new version" : "Start a draft"} />
        )}

        {history.length > 0 ? (
          <section className="space-y-3 rounded-xl border border-border bg-card p-5" data-testid="sick-policy-history">
            <h2 className="text-[0.9375rem] font-semibold text-heading">Versions</h2>
            <ul className="space-y-4">
              {history.map((version) => {
                const state = sickPolicyVersionState(version, policy.versions, today);
                return (
                  <li key={version.id} className="space-y-1 text-sm">
                    <p className="font-medium">
                      Version {version.version} · {SICK_POLICY_VERSION_STATE_LABELS[state]}
                      {version.effectiveFrom ? ` · from ${version.effectiveFrom}` : ""} · rank {version.rank}
                    </p>
                    {version.status === "ACTIVATED" ? (
                      <>
                        <p className="text-muted-foreground">{SICK_POLICY_MODEL_LABELS[version.model]}. {SICK_POLICY_COUNTING_LABELS[version.counting]}{version.windowMonths ? ` (${version.windowMonths} months)` : ""}.</p>
                        {version.stages.length > 0 ? (
                          <ol className="list-decimal pl-5 text-muted-foreground">
                            {version.stages.map((stage, index) => (
                              <li key={index}>{stage.name ? `${stage.name}: ` : ""}{describeSickStage(stage, payClassName.get(stage.payClassId) ?? "a removed pay class")}</li>
                            ))}
                          </ol>
                        ) : null}
                        {version.changeNote ? <p className="text-muted-foreground">Note: {version.changeNote}</p> : null}
                        <div className="pt-1">
                          <ExportSickPolicyButton versionId={version.id} label={`Download version ${version.version} as a file`} />
                        </div>
                      </>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>
    </SettingsSectionChrome>
  );
}
