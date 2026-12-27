import type { Metadata } from "next";
import Link from "next/link";

import { prisma } from "@/lib/prisma";
import { NotFoundState } from "@/src/components/app/states/states";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { CopyEmploymentProfileForm, EmploymentProfileDetailsForm, NewEmploymentProfileDraftButton } from "@/src/modules/hr/components/employment-profile-forms";
import { EmploymentProfilePeople } from "@/src/modules/hr/components/employment-profile-people";
import { EmploymentProfileVersionEditor } from "@/src/modules/hr/components/employment-profile-version-editor";
import { ProfileBalanceChanges } from "@/src/modules/hr/components/profile-balance-changes";
import { getEmploymentProfile, getProfileJobClasses, getProfileLeaveTypes, getProfilePeople } from "@/src/modules/hr/data/get-employment-profiles";
import { getCitableSources } from "@/src/modules/hr/data/get-policy-sources";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";
import { describeProfileAmount } from "@/src/modules/hr/lib/profile-amount";
import { planProfileBalances } from "@/src/modules/hr/services/profile-balances";
import { PROFILE_VERSION_STATE_LABELS, profileVersionState } from "@/src/modules/hr/lib/employment-profile";
import { PolicyCheckPanel } from "@/src/modules/hr/components/policy-check-panel";
import { getPolicyCheck } from "@/src/modules/hr/data/get-policy-check";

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
  const [leaveTypes, people, jobClasses, sources] = await Promise.all([getProfileLeaveTypes(organizationId), getProfilePeople(organizationId, today), getProfileJobClasses(organizationId), getCitableSources(organizationId)]);
  const sourceTitle = new Map(sources.map((row) => [row.id, row.title]));
  const jobClassName = new Map(jobClasses.map((row) => [row.id, row.name]));
  const typeName = new Map(leaveTypes.map((type) => [type.id, type.name]));
  const draft = profile.versions.find((version) => version.status === "DRAFT");
  const history = profile.versions.filter((version) => version.status !== "DRAFT");
  const activated = history.flatMap((version) => (version.status === "ACTIVATED" && version.effectiveFrom ? [{ id: version.id, version: version.version, effectiveFrom: version.effectiveFrom, leave: version.leave }] : []));
  const under = people.filter((person) => person.assignments.some((row) => row.profileId === profile.id && (row.endsOn == null || row.endsOn >= today)));

  // One after the other: each reads every person under the profile.
  const ask = { organizationId, profileId: profile.id, today };
  const draftBalances = draft && draft.amounts.length > 0 ? await planProfileBalances(prisma, { ...ask, versionId: draft.id }) : [];
  const currentBalances = activated.length > 0 ? await planProfileBalances(prisma, ask) : [];

  const check = draft ? await getPolicyCheck(organizationId, "EMPLOYMENT_PROFILE", draft.id) : null;

  return (
    <SettingsSectionChrome title={profile.name} description={profile.description ?? "A group of staff on the same terms. Each change is a new version from a date."}>
      <BreadcrumbRecordName href={`/people/leave/profiles/${profile.id}`} name={profile.name} />
      <div className="space-y-6">
        <p className="text-sm">
          <Link href="/people/leave/profiles" className="text-primary hover:underline">← All employment profiles</Link>
        </p>
        <section className="rounded-xl border border-border bg-card p-5">
          <EmploymentProfileDetailsForm profile={profile} canDelete={activated.length === 0} />
          <div className="mt-4 border-t border-border pt-4">
            <CopyEmploymentProfileForm profileId={profile.id} name={profile.name} />
          </div>
        </section>

        {check ? <PolicyCheckPanel check={check} /> : null}
        {draft ? (
          <EmploymentProfileVersionEditor key={draft.id} versionId={draft.id} version={draft.version} initial={draft.leave} initialAmounts={draft.amounts} jobClasses={jobClasses} sources={sources} versionSourceIds={draft.sources.map((row) => row.sourceId)} leaveTypes={leaveTypes} people={under} today={today} />
        ) : profile.isArchived ? null : (
          <NewEmploymentProfileDraftButton profileId={profile.id} label={history.length > 0 ? "Start a new version" : "Start a draft"} />
        )}

        {draftBalances.length > 0 ? (
          <ProfileBalanceChanges
            title={`What draft version ${draft!.version} would mean`}
            intro="For people under this profile today, from the draft as last saved. Activating it changes no balance: you choose that afterwards."
            rows={draftBalances}
          />
        ) : null}

        {currentBalances.length > 0 ? (
          <ProfileBalanceChanges
            profileId={profile.id}
            title="Current balances"
            intro="New contracts and new leave years take this profile's days by themselves. Balances people hold now change only if you tick them here."
            rows={currentBalances}
          />
        ) : null}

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
                      {version.amounts.length > 0 ? (
                        <ul className="list-disc pl-5 text-muted-foreground">
                          {version.amounts.map((row) => (
                            <li key={row.id}>
                              {typeName.get(row.leaveTypeId) ?? "A removed leave type"}: {describeProfileAmount(row, row.jobClassificationId ? jobClassName.get(row.jobClassificationId) : null)}
                              {row.sourceId ? <> · <Link href={`/people/leave/sources/${row.sourceId}`} className="text-primary hover:underline">{sourceTitle.get(row.sourceId)}</Link>{row.sourceClause ? ` (${row.sourceClause})` : ""}</> : null}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {version.sources.length > 0 ? (
                        <p className="text-muted-foreground">
                          Relies on{" "}
                          {version.sources.map((row, index) => (
                            <span key={row.sourceId}>
                              {index > 0 ? ", " : ""}
                              <Link href={`/people/leave/sources/${row.sourceId}`} className="text-primary hover:underline">{sourceTitle.get(row.sourceId)}</Link>
                              {row.clause ? ` (${row.clause})` : ""}
                            </span>
                          ))}
                          .
                        </p>
                      ) : null}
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
