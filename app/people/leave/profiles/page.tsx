import type { Metadata } from "next";
import Link from "next/link";

import { NotFoundState } from "@/src/components/app/states/states";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { CreateEmploymentProfileForm } from "@/src/modules/hr/components/employment-profile-forms";
import { ProfileTemplateForm } from "@/src/modules/hr/components/policy-source-forms";
import { getEmploymentProfileList } from "@/src/modules/hr/data/get-employment-profiles";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";
import { profileVersionState } from "@/src/modules/hr/lib/employment-profile";

export const metadata: Metadata = { title: "Employment profiles" };
export const dynamic = "force-dynamic";

/** Settings → Leave → Employment profiles. */
export default async function EmploymentProfilesPage() {
  await requireLeaveManageAccess();
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return <NotFoundState />;
  const today = todayIsoDate();
  const profiles = await getEmploymentProfileList(organizationId, today);
  return (
    <SettingsSectionChrome
      title="Employment profiles"
      description="A group of staff on the same terms: which leave they are offered and what it is called. Anyone without a profile keeps all leave types under their usual names."
    >
      <section className="space-y-4 rounded-xl border border-border bg-card p-5">
        {profiles.length === 0 ? (
          <p className="text-sm text-muted-foreground">No profiles yet, so everyone is offered the same leave. Add one for a group with different terms.</p>
        ) : (
          <ul className="divide-y divide-border" data-testid="employment-profile-list">
            {profiles.map((profile) => {
              const states = profile.versions.map((version) => ({ version, state: profileVersionState(version, profile.versions, today) }));
              const inForce = states.find((row) => row.state === "IN_FORCE")?.version;
              const scheduled = states.filter((row) => row.state === "SCHEDULED").at(-1)?.version;
              const draft = states.find((row) => row.state === "DRAFT")?.version;
              return (
                <li key={profile.id} className="flex flex-wrap items-center gap-3 py-3">
                  <Link href={`/people/leave/profiles/${profile.id}`} className="font-medium text-primary hover:underline">
                    {profile.name}
                  </Link>
                  {profile.isArchived ? <span className="rounded-full bg-muted px-2 py-0.5 text-xs">Archived</span> : null}
                  <span className="text-sm text-muted-foreground">
                    {[
                      inForce ? `Version ${inForce.version} in force` : "Not in force",
                      scheduled?.effectiveFrom ? `version ${scheduled.version} starts ${formatDisplayDate(scheduled.effectiveFrom)}` : null,
                      draft ? `draft version ${draft.version}` : null,
                      `${profile.peopleNow} ${profile.peopleNow === 1 ? "person" : "people"}`,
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
          <CreateEmploymentProfileForm />
        </div>
        <div className="border-t border-border pt-4">
          <ProfileTemplateForm taken={profiles.map((profile) => profile.name.toLowerCase())} />
        </div>
        <p className="text-sm text-muted-foreground">
          A profile does not change anyone&apos;s employment type, contract, pay or leave balance. How each leave works is set in{" "}
          <Link href="/people/leave/types" className="text-primary hover:underline">Leave types</Link>.
        </p>
      </section>
    </SettingsSectionChrome>
  );
}
