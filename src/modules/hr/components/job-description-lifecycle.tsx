import Link from "next/link";
import { CheckCircle2, Copy, FileText, Plus, RotateCcw } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { jobDescriptionStatusBadgeVariant } from "@/src/config/ui-colors";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  HubEmptyState,
  HubMetricGrid,
  HubMetricTile,
} from "@/src/components/layout/hub-ui";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { SectionHeading } from "@/src/components/ui/section-heading";
import {
  activateJobDescription,
  cloneJobDescription,
  retireJobDescription,
} from "@/src/modules/hr/actions/save-job-description";
import { DeleteJobDescriptionButton } from "@/src/modules/hr/components/delete-job-descriptions-button";
import type { JobDescriptionLifecycleData } from "@/src/modules/hr/data/get-job-descriptions";

type JobDescriptionLifecycleProps = {
  data: JobDescriptionLifecycleData;
};

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

export function JobDescriptionLifecycle({
  data,
}: JobDescriptionLifecycleProps) {
  const currentVersion = data.versions.find((version) => version.isCurrent);

  return (
    <PageShell size="lg">
      <PeoplePageHeader
        title="Job Description Versions"
        description={`${data.position.title} · ${data.position.department.name}`}
        backHref={`/people/structure/positions/${data.position.id}`}
        backLabel="Position"
        actions={
          <Button
            nativeButton={false}
            render={
              <Link
                href={`/people/structure/positions/${data.position.id}/job-descriptions/new`}
              />
            }
          >
            <Plus />
            New version
          </Button>
        }
      />

      <HubMetricGrid columns={4}>
        <HubMetricTile
          label="Versions"
          value={data.versions.length}
          icon={FileText}
        />
        <HubMetricTile
          label="Current version"
          value={currentVersion ? `v${currentVersion.versionNumber}` : "—"}
          icon={CheckCircle2}
        />
        <HubMetricTile
          label="Draft versions"
          value={
            data.versions.filter((version) => version.status === "DRAFT")
              .length
          }
          icon={FileText}
        />
        <HubMetricTile
          label="Position code"
          value={data.position.code ?? "—"}
          icon={FileText}
        />
      </HubMetricGrid>

      {data.versions.length === 0 ? (
        <HubEmptyState message="No job descriptions created. Create the first version for this position." />
      ) : (
        <section>
          <div className="mb-3 flex items-center gap-2">
            <FileText className="size-4 text-muted-foreground" />
            <SectionHeading>Version history</SectionHeading>
          </div>

          <div className="divide-y divide-border/70">
            {data.versions.map((version) => {
              const editable = version.status !== "RETIRED";
              const weightComplete = version.totalAppraisalWeight === 100;

              return (
                <article key={version.id} className="py-6">
                  <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-medium">
                          Version {version.versionNumber}
                        </h3>

                        <Badge
                          variant={jobDescriptionStatusBadgeVariant(
                            version.status,
                          )}
                        >
                          {label(version.status)}
                        </Badge>

                        {version.isCurrent && (
                          <Badge variant="default">
                            <CheckCircle2 />
                            Current
                          </Badge>
                        )}

                        {version.totalAppraisalWeight > 0 ? (
                          <Badge
                            variant={weightComplete ? "outline" : "secondary"}
                          >
                            Appraisal weight{" "}
                            {version.totalAppraisalWeight}%
                          </Badge>
                        ) : null}
                      </div>

                      <p className="mt-3 text-sm font-medium">
                        {version.title}
                      </p>

                      <p className="mt-1 text-xs text-muted-foreground">
                        Effective {version.effectiveFrom}
                        {version.effectiveUntil
                          ? ` to ${version.effectiveUntil}`
                          : " onward"}
                      </p>

                      <p className="mt-1 text-xs text-muted-foreground">
                        {version.criterionCount} criterion
                        {version.criterionCount === 1 ? "" : "s"}
                      </p>

                      {!weightComplete && version.totalAppraisalWeight > 0 && (
                        <p className="mt-2 text-xs text-muted-foreground">
                          Appraisal criteria should normally total 100% before
                          activation.
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Button
                        nativeButton={false}
                        variant="outline"
                        render={
                          <Link
                            href={`/people/structure/positions/${data.position.id}/job-descriptions/${version.id}`}
                          />
                        }
                      >
                        {editable ? "Edit" : "View"}
                      </Button>

                      <form action={cloneJobDescription}>
                        <input type="hidden" name="id" value={version.id} />
                        <input
                          type="hidden"
                          name="positionId"
                          value={data.position.id}
                        />

                        <Button type="submit" variant="outline">
                          <Copy />
                          Copy as new version
                        </Button>
                      </form>

                      {!version.isCurrent && version.status === "DRAFT" && (
                        <form action={activateJobDescription}>
                          <input type="hidden" name="id" value={version.id} />
                          <input
                            type="hidden"
                            name="positionId"
                            value={data.position.id}
                          />

                          <Button
                            type="submit"
                            disabled={version.totalAppraisalWeight > 100}
                          >
                            <CheckCircle2 />
                            Activate
                          </Button>
                        </form>
                      )}

                      {version.isCurrent && (
                        <form action={retireJobDescription}>
                          <input type="hidden" name="id" value={version.id} />
                          <input
                            type="hidden"
                            name="positionId"
                            value={data.position.id}
                          />

                          <Button type="submit" variant="destructive">
                            <RotateCcw />
                            Retire
                          </Button>
                        </form>
                      )}

                      <DeleteJobDescriptionButton
                        jobDescriptionId={version.id}
                        title={version.title}
                      />
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </PageShell>
  );
}
