import type { Metadata } from "next";
import Link from "next/link";

import { NotFoundState } from "@/src/components/app/states/states";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { todayIsoDate } from "@/src/lib/today";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { CreateSickPolicyForm, ImportSickPolicyForms } from "@/src/modules/hr/components/sick-policy-forms";
import { getSickPolicyList } from "@/src/modules/hr/data/get-sick-policies";
import { getSickCaseAlertSettings } from "@/src/modules/hr/data/get-sick-case-alerts";
import { SickCaseAlertForm } from "@/src/modules/hr/components/sick-case-alert-form";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";
import { SICK_POLICY_VERSION_STATE_LABELS, sickPolicyVersionState } from "@/src/modules/hr/lib/sick-policy";

export const metadata: Metadata = { title: "Sick leave policies" };
export const dynamic = "force-dynamic";

/** Settings → Leave → Sick leave policies. */
export default async function SickPoliciesPage() {
  await requireLeaveManageAccess();
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return <NotFoundState />;
  const [policies, alertSettings] = await Promise.all([getSickPolicyList(organizationId), getSickCaseAlertSettings(organizationId)]);
  const today = todayIsoDate();
  return (
    <SettingsSectionChrome
      title="Sick leave policies"
      description="What happens when someone's sick leave runs past the ordinary entitlement: stages, pay and who each policy covers. Each change is a new version from a date; older versions are kept."
    >
      <section className="space-y-4 rounded-xl border border-border bg-card p-5">
        {policies.length === 0 ? (
          <p className="text-sm text-muted-foreground">No sick leave policies yet. Add one to set out the stages.</p>
        ) : (
          <ul className="divide-y divide-border" data-testid="sick-policy-list">
            {policies.map((policy) => {
              const states = policy.versions.map((version) => ({ version, state: sickPolicyVersionState(version, policy.versions, today) }));
              const inForce = states.find((row) => row.state === "IN_FORCE")?.version;
              const scheduled = states.find((row) => row.state === "SCHEDULED")?.version;
              const draft = states.find((row) => row.state === "DRAFT")?.version;
              return (
                <li key={policy.id} className="flex flex-wrap items-center gap-3 py-3" data-testid="sick-policy-row">
                  <Link href={`/people/leave/sick-policies/${policy.id}`} className="font-medium text-primary hover:underline">
                    {policy.name}
                  </Link>
                  {policy.isArchived ? <span className="rounded-full bg-muted px-2 py-0.5 text-xs">Archived</span> : null}
                  <span className="text-sm text-muted-foreground">
                    {[
                      inForce ? `${SICK_POLICY_VERSION_STATE_LABELS.IN_FORCE}: version ${inForce.version}, rank ${inForce.rank}` : "Not in force",
                      scheduled ? `version ${scheduled.version} starts ${scheduled.effectiveFrom}` : null,
                      draft ? `draft version ${draft.version}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <div className="border-t border-border pt-4">
          <CreateSickPolicyForm />
        </div>
        <div className="border-t border-border pt-4">
          <ImportSickPolicyForms />
        </div>
        <p className="text-sm text-muted-foreground">
          Pay for each stage comes from <Link href="/people/leave/sick-pay-classes" className="text-primary hover:underline">Sick pay classes</Link>.
          A sick request past the ordinary balance follows the policy in force on its first day.
        </p>
      </section>
      <section className="space-y-3 rounded-xl border border-border bg-card p-5" id="reminders">
        <h2 className="text-base font-semibold">Case reminders</h2>
        <SickCaseAlertForm settings={alertSettings} />
      </section>
    </SettingsSectionChrome>
  );
}
