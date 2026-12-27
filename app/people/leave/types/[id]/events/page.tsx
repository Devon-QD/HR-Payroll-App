import type { Metadata } from "next";
import Link from "next/link";

import { NotFoundState } from "@/src/components/app/states/states";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { formatDisplayDate } from "@/src/lib/format";
import { todayIsoDate } from "@/src/lib/today";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { LeaveEventVersionEditor, NewLeaveEventDraftButton } from "@/src/modules/hr/components/leave-event-version-editor";
import { getLeaveEventRules } from "@/src/modules/hr/data/get-leave-event-rules";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";
import { PROFILE_VERSION_STATE_LABELS, profileVersionState } from "@/src/modules/hr/lib/employment-profile";
import { describeLeaveEvent } from "@/src/modules/hr/lib/leave-event";
import { PolicyCheckPanel } from "@/src/modules/hr/components/policy-check-panel";
import { getPolicyCheck } from "@/src/modules/hr/data/get-policy-check";

export const metadata: Metadata = { title: "Events for this leave" };
export const dynamic = "force-dynamic";

export default async function LeaveTypeEventsPage({ params }: { params: Promise<{ id: string }> }) {
  await requireLeaveManageAccess();
  const organizationId = await getSessionOrganizationId();
  if (!organizationId) return <NotFoundState />;
  const { id } = await params;
  const today = todayIsoDate();
  const rules = await getLeaveEventRules(organizationId, id, today);
  if (!rules) return <NotFoundState />;
  const draft = rules.versions.find((version) => version.status === "DRAFT");
  const history = rules.versions.filter((version) => version.status !== "DRAFT");

  const check = draft ? await getPolicyCheck(organizationId, "LEAVE_EVENTS", draft.id) : null;

  return (
    <SettingsSectionChrome title={`Events for ${rules.name}`} description="For leave given when something happens, such as a death, a birth or a court summons. Each change is a new version from a date.">
      <BreadcrumbRecordName href={`/people/leave/types/${rules.id}`} name={rules.name} />
      <div className="space-y-6">
        <p className="text-sm">
          <Link href={`/people/leave/types/${rules.id}`} className="text-primary hover:underline">← {rules.name}</Link>
        </p>
        {rules.requiresBalance ? (
          <p className="rounded-lg border border-border bg-muted/20 px-3 py-2 text-sm" data-testid="leave-event-balance-note">
            This leave also uses a balance of days, so both limits apply. To give days only for the event, untick &ldquo;Uses a balance of days&rdquo; on the leave type.
          </p>
        ) : null}

        {check ? <PolicyCheckPanel check={check} /> : null}
        {draft ? (
          <LeaveEventVersionEditor key={draft.id} versionId={draft.id} version={draft.version} initial={draft.kinds} approversSee={draft.approversSeeDetails} documentKinds={rules.documentKinds} openRequests={rules.openRequests} today={today} />
        ) : (
          <NewLeaveEventDraftButton leaveTypeId={rules.id} label={history.length > 0 ? "Start a new version" : "Set up events"} />
        )}

        {history.length > 0 ? (
          <section className="space-y-3 rounded-xl border border-border bg-card p-5" data-testid="leave-event-history">
            <h2 className="text-[0.9375rem] font-semibold text-heading">Versions</h2>
            <ul className="space-y-5">
              {history.map((version) => (
                <li key={version.id} className="space-y-1 text-sm">
                  <p className="font-medium">
                    Version {version.version} · {PROFILE_VERSION_STATE_LABELS[profileVersionState(version, rules.versions, today)]}
                    {version.effectiveFrom ? ` · for leave from ${formatDisplayDate(version.effectiveFrom)}` : ""}
                  </p>
                  {version.status === "ACTIVATED" ? (
                    <>
                      {version.kinds.length === 0 ? <p className="text-muted-foreground">No events: the leave doesn&apos;t ask what it is for.</p> : null}
                      <ul className="space-y-1">
                        {version.kinds.map((kind) => (
                          <li key={kind.id}>{kind.name}<span className="text-muted-foreground"> · {describeLeaveEvent(kind).join(" · ")}</span></li>
                        ))}
                      </ul>
                      <p className="text-muted-foreground">{version.approversSeeDetails ? "The people deciding see the event and its documents." : "Only the employee and HR see the event and its documents."}</p>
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
