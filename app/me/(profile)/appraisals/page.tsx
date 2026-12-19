import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ClipboardCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  HubEmptyState,
  HubMetricGrid,
  HubMetricTile,
} from "@/src/components/layout/hub-ui";
import { getEmployeeAppraisalHistory } from "@/src/modules/hr/data/get-performance-appraisals";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { isFullEmployee } from "@/src/modules/hr/lib/workforce-category";
import { getEmployeeById } from "@/src/modules/hr/data/get-employee-form-data";

export const metadata: Metadata = {
  title: "My appraisals",
};

export const dynamic = "force-dynamic";

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

export default async function MyAppraisalsPage() {
  const capabilities = await requireAuthenticatedCapabilities();

  if (!capabilities.can("people.profile.view_own")) {
    redirect("/");
  }

  if (!capabilities.employeeId) {
    redirect("/me");
  }

  const [profile, history] = await Promise.all([
    getEmployeeById(capabilities.employeeId),
    getEmployeeAppraisalHistory(capabilities.employeeId),
  ]);
  if (!profile || !isFullEmployee(profile.workforceCategory)) {
    redirect("/me");
  }

  // Appraisals apply only once HR has started one for this person.
  if (!history || !history.appraisals.some((row) => row.status !== "CANCELLED")) {
    redirect("/me");
  }

  const awaitingAck = history.appraisals.filter(
    (appraisal) => appraisal.status === "SUPERVISOR_REVIEWED",
  ).length;

  return (
    <div className="space-y-8">
      <HubMetricGrid columns={3}>
        <HubMetricTile
          label="Appraisals"
          value={history.appraisals.length}
          icon={ClipboardCheck}
        />
        <HubMetricTile
          label="Awaiting acknowledgement"
          value={awaitingAck}
          icon={ClipboardCheck}
          emphasize={awaitingAck > 0}
        />
        <HubMetricTile
          label="Completed"
          value={
            history.appraisals.filter(
              (appraisal) => appraisal.status === "COMPLETED",
            ).length
          }
          icon={ClipboardCheck}
        />
      </HubMetricGrid>

      <section>
        <div className="mb-4 flex items-center gap-2">
          <ClipboardCheck className="size-4 text-muted-foreground" />
          <h2 className="text-[0.9375rem] font-semibold text-heading">
            Your appraisals
          </h2>
        </div>

        {history.appraisals.length === 0 ? (
          <HubEmptyState message="No performance appraisals have been shared with you yet." />
        ) : (
          <div className="divide-y divide-border/70">
            {history.appraisals.map((appraisal) => (
              <Link
                key={appraisal.id}
                href={appraisal.roundStage ? `/appraisals/${appraisal.id}` : `/me/appraisals/${appraisal.id}`}
                className="grid gap-5 py-5 hover:bg-muted/20 md:grid-cols-[1fr_11rem_10rem]"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{appraisal.title}</p>
                    <Badge
                      variant={
                        appraisal.status === "COMPLETED"
                          ? "success"
                          : appraisal.status === "SUPERVISOR_REVIEWED"
                            ? "warning"
                            : "secondary"
                      }
                    >
                      {label(appraisal.status)}
                    </Badge>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Supervisor: {appraisal.supervisorName ?? "Not assigned"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Period</p>
                  <p className="mt-1 text-sm font-medium">
                    {appraisal.periodStart}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    to {appraisal.periodEnd}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Score</p>
                  <p className="mt-1 text-sm font-medium">
                    {appraisal.overallScore
                      ? `${appraisal.overallScore} / ${appraisal.maximumScore}`
                      : "Not rated"}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
