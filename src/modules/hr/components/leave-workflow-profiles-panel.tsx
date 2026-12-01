import Link from "next/link";
import { Layers, Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SectionHeading } from "@/src/components/ui/section-heading";
import type { LeaveWorkflowProfileListItem } from "@/src/modules/hr/data/get-leave-workflow-profiles";

type LeaveWorkflowProfilesPanelProps = {
  profiles: LeaveWorkflowProfileListItem[];
};

/**
 * Thin named-profile strip on Leave workflow — full CRUD lives under
 * `/people/leave/workflow/profiles`. Assign happens on employee Overview.
 */
export function LeaveWorkflowProfilesPanel({
  profiles,
}: LeaveWorkflowProfilesPanelProps) {
  return (
    <section className="space-y-4 border-t border-border/70 pt-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="mb-1 flex items-center gap-2">
            <Layers className="size-4 text-muted-foreground" />
            <SectionHeading>Named profiles</SectionHeading>
          </div>
          <p className="text-sm text-muted-foreground">
            Optional templates for employees who need a different chain than the
            org category defaults. Assign on the employee Overview (More menu or
            Current employment).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            nativeButton={false}
            size="sm"
            variant="outline"
            render={<Link href="/people/leave/workflow/profiles" />}
          >
            Manage profiles
          </Button>
          <Button
            nativeButton={false}
            size="sm"
            variant="outline"
            render={<Link href="/people/leave/workflow/profiles/new" />}
          >
            <Plus />
            New from org defaults
          </Button>
        </div>
      </div>

      {profiles.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No named profiles yet. Create one from org category defaults, then
          assign it on an employee Overview.
        </p>
      ) : (
        <ul className="divide-y divide-border/60 rounded-xl border border-border/70">
          {profiles.slice(0, 5).map((profile) => (
            <li key={profile.id}>
              <Link
                href={`/people/leave/workflow/profiles/${profile.id}`}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-muted/20"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium">{profile.name}</p>
                  {profile.description ? (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {profile.description}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant={profile.isActive ? "secondary" : "outline"}>
                    {profile.isActive ? "Active" : "Inactive"}
                  </Badge>
                  <span>
                    {profile.employeeCount} employee
                    {profile.employeeCount === 1 ? "" : "s"}
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {profiles.length > 5 ? (
        <p className="text-xs text-muted-foreground">
          Showing 5 of {profiles.length}.{" "}
          <Link
            href="/people/leave/workflow/profiles"
            className="font-medium text-foreground underline-offset-4 hover:underline"
          >
            View all
          </Link>
        </p>
      ) : null}
    </section>
  );
}
