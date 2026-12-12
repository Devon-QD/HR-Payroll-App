import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Workflow } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { activeStateBadgeVariant } from "@/src/config/ui-colors";
import { LeaveWorkflowProfileRowActions } from "@/src/modules/hr/components/leave-workflow-profile-row-actions";
import { listLeaveWorkflowProfiles } from "@/src/modules/hr/data/get-leave-workflow-profiles";
import { requireLeaveManageAccess } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = {
  title: "Leave workflow profiles",
};

export const dynamic = "force-dynamic";

export default async function LeaveWorkflowProfilesPage() {
  await requireLeaveManageAccess();
  const profiles = await listLeaveWorkflowProfiles();

  return (
    <SettingsSectionChrome
      title="Alternative approval chains"
      description="Named pipeline sets when someone needs a different path than the organization default (one supervisory action, then HR). Use sparingly — e.g. executives or field staff."
      actions={
        <Button
          nativeButton={false}
          render={<Link href="/people/leave/workflow/profiles/new" />}
        >
          <Plus />
          New profile
        </Button>
      }
    >
      <section>
        <div className="mb-4 flex items-center gap-2">
          <Workflow className="size-4 text-muted-foreground" />
          <h2 className="text-[0.9375rem] font-semibold text-heading">
            Profiles
          </h2>
        </div>

        {profiles.length === 0 ? (
          <HubEmptyState message="No leave workflow profiles yet. Create one from organization category defaults." />
        ) : (
          <div className="divide-y divide-border/70">
            {profiles.map((profile) => (
              <div
                key={profile.id}
                className="grid gap-4 py-5 lg:grid-cols-[1fr_12rem_10rem]"
              >
                <Link
                  href={`/people/leave/workflow/profiles/${profile.id}`}
                  className="min-w-0 hover:bg-muted/20"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{profile.name}</p>
                    <Badge variant={activeStateBadgeVariant(profile.isActive)}>
                      {profile.isActive ? "Active" : "Inactive"}
                    </Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {profile.description ?? "No description."}
                  </p>
                  <p className="mt-3 text-xs text-muted-foreground">
                    Sick: {profile.preview.SICK}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Vacation: {profile.preview.VACATION}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Personal: {profile.preview.PERSONAL}
                  </p>
                </Link>
                <div>
                  <p className="text-xs text-muted-foreground">Assigned</p>
                  <p className="mt-1 text-sm font-medium">
                    {profile.employeeCount} employee
                    {profile.employeeCount === 1 ? "" : "s"}
                  </p>
                  {profile.positionDefaultCount > 0 ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Default for {profile.positionDefaultCount} position
                      {profile.positionDefaultCount === 1 ? "" : "s"}
                    </p>
                  ) : null}
                </div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs text-muted-foreground">Updated</p>
                    <p className="mt-1 text-sm font-medium">
                      {new Date(profile.updatedAt).toLocaleDateString()}
                    </p>
                  </div>
                  <LeaveWorkflowProfileRowActions
                    profileId={profile.id}
                    profileName={profile.name}
                    employeeCount={profile.employeeCount}
                    positionDefaultCount={profile.positionDefaultCount}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </SettingsSectionChrome>
  );
}
