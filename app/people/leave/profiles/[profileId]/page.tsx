import type { Metadata } from "next";
import Link from "next/link";

import { NotFoundState } from "@/src/components/app/states/states";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { EmploymentProfileDetailsForm, NewEmploymentProfileDraftButton } from "@/src/modules/hr/components/employment-profile-forms";
import { EmploymentProfilePeople } from "@/src/modules/hr/components/employment-profile-people";
import { EmploymentProfileVersionEditor } from "@/src/modules/hr/components/employment-profile-version-editor";
import { getEmploymentProfile, getProfileLeaveTypes, getProfilePeople } from "@/src/modules/hr/data/get-employment-profiles";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";
import { PROFILE_VERSION_STATE_LABELS, profileVersionState } from "@/src/modules/hr/lib/employment-profile";

export const metadata: Metadata = { title: "Employment profile" };
export const dynamic = "force-dynamic";

export default async function EmploymentProfilePage({ params }: { params: Promise<{ profileId: string }> }) {
  await requireLeaveManageAccess();
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return <NotFoundState />;
  const { profileId } = await params;
  const profile = await getEmploymentProfile(organizationId, profileId);
  if (!profile) return <NotFoundState />;
  const today = todayIsoDate();
  const [leaveTypes, people] = await Promise.all([getProfileLeaveTypes(organizationId), getProfilePeople(organizationId, today)]);
  const typeName = new Map(leaveTypes.map((type) => [type.id, type.name]));
  const draft = profile.versions.find((version) => version.status === "DRAFT");
  const history = profile.versions.filter((version) => version.status !== "DRAFT");
  const activated = history.flatMap((version) => (version.status === "ACTIVATED" && version.effectiveFrom ? [{ id: version.id, version: version.version, effectiveFrom: version.effectiveFrom, leave: version.leave }] : []));
  const under = people.filter((person) => person.assignments.some((row) => row.profileId === profile.id && (row.endsOn == null || row.endsOn >= today)));

  return (
    <SettingsSectionChrome title={profile.name} description={profile.description ?? "A group of staff on the same terms. Each change is a new version from a date."}>
      <BreadcrumbRecordName href={`/people/leave/profiles/${profile.id}`} name={profile.name} />
      <div className="space-y-6">
        <p className="text-sm">
          <Link href="/people/leave/profiles" className="text-primary hover:underline">← All employment profiles</Link>
        </p>
        <section className="rounded-xl border border-border bg-card p-5">
          <EmploymentProfileDetailsForm profile={profile} canDelete={activated.length === 0} />
        </section>

        {draft ? (
          <EmploymentProfileVersionEditor key={draft.id} versionId={draft.id} version={draft.version} initial={draft.leave} leaveTypes={leaveTypes} people={under} today={today} />
        ) : profile.isArchived ? null : (
          <NewEmploymentProfileDraftButton profileId={profile.id} label={history.length > 0 ? "Start a new version" : "Start a draft"} />
        )}

        {activated.length > 0 ? (
          <EmploymentProfilePeople profileId={profile.id} isArchived={profile.isArchived} versions={activated} leaveTypes={leaveTypes} people={people} today={today} />
        ) : null}

        {history.length > 0 ? (
          <section className="space-y-3 rounded-xl border border-border bg-card p-5" data-testid="employment-profile-history">
            <h2 className="text-[0.9375rem] font-semibold text-heading">Versions</h2>
            <ul className="space-y-4">
              {history.map((version) => (
                <li key={version.id} className="space-y-1 text-sm">
                  <p className="font-medium">
                    Version {version.version} · {PROFILE_VERSION_STATE_LABELS[profileVersionState(version, profile.versions, today)]}
                    {version.effectiveFrom ? ` · from ${formatDisplayDate(version.effectiveFrom)}` : ""}
                  </p>
                  {version.status === "ACTIVATED" ? (
                    <>
                      <p className="text-muted-foreground">
                        Offers{" "}
                        {version.leave
                          .filter((row) => row.isOffered)
                          .map((row) => {
                            const name = typeName.get(row.leaveTypeId) ?? "a removed leave type";
                            return row.displayName && row.displayName !== name ? `${row.displayName} (${name})` : name;
                          })
                          .join(", ")}
                        .
                      </p>
                      {version.activatedByName ? <p className="text-muted-foreground">Activated by {version.activatedByName}.</p> : null}
                      {version.changeNote ? <p className="text-muted-foreground">Note: {version.changeNote}</p> : null}
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </SettingsSectionChrome>
  );
}
