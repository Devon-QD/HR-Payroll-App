import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ClipboardCheck, Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  HubEmptyState,
  HubMetricGrid,
  HubMetricTile,
} from "@/src/components/layout/hub-ui";
import { EmployeeSectionChrome } from "@/src/modules/hr/components/employee-section-chrome";
import { getEmployeeEntityChrome } from "@/src/modules/hr/data/get-employee-entity-chrome";
import { getEmployeeAppraisalHistory } from "@/src/modules/hr/data/get-performance-appraisals";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";
import { redirectBoardMemberRecord } from "@/src/modules/hr/data/redirect-board-member-record";
import { requireEmployeeInSessionOrganization } from "@/src/modules/payroll/data/require-payroll-access";

export const metadata: Metadata = {
  title: "Performance Appraisals",
};

export const dynamic = "force-dynamic";

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

export default async function EmployeeAppraisalsPage({
  params,
}: {
  params: Promise<{
    id: string;
  }>;
}) {
  await requirePeopleManageAccess();

  const { id } = await params;

  await requireEmployeeInSessionOrganization(id);

  await redirectBoardMemberRecord(id);
  const [history, chrome] = await Promise.all([
    getEmployeeAppraisalHistory(id),
    getEmployeeEntityChrome(id),
  ]);

  if (!history || !chrome) {
    notFound();
  }

  return (
    <EmployeeSectionChrome
      chrome={chrome}
      current="appraisals"
      actions={
        <Button
          nativeButton={false}
          render={
            <Link
              href="/appraisals/rounds/new"
            />
          }
        >
          <Plus />
          New appraisal
        </Button>
      }
    >

      <HubMetricGrid columns={4}>
        <HubMetricTile
          label="Appraisals"
          value={history.appraisals.length}
          icon={ClipboardCheck}
        />
        <HubMetricTile
          label="Draft"
          value={
            history.appraisals.filter(
              (appraisal) => appraisal.status === "DRAFT",
            ).length
          }
          icon={ClipboardCheck}
        />
        <HubMetricTile
          label="In progress"
          value={
            history.appraisals.filter(
              (appraisal) =>
                appraisal.status === "IN_PROGRESS" ||
                appraisal.status === "SUBMITTED" ||
                appraisal.status === "SUPERVISOR_REVIEWED",
            ).length
          }
          icon={ClipboardCheck}
          emphasize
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
            Appraisal history
          </h2>
        </div>

        {history.appraisals.length === 0 ? (
          <HubEmptyState
            message="No performance appraisals have been created."
            action={
              <Button
                nativeButton={false}
                render={
                  <Link
                    href="/appraisals/rounds/new"
                  />
                }
              >
                <Plus />
                New appraisal
              </Button>
            }
          />
        ) : (
          <div className="divide-y divide-border/70">
            {history.appraisals.map((appraisal) => (
              <Link
                key={appraisal.id}
                href={appraisal.roundStage ? `/appraisals/${appraisal.id}` : `/people/employees/${history.employee.id}/appraisals/${appraisal.id}`}
                className="grid gap-5 py-5 hover:bg-muted/20 md:grid-cols-[1fr_11rem_11rem_10rem]"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{appraisal.title}</p>

                    <Badge
                      variant={
                        appraisal.status === "COMPLETED"
                          ? "success"
                          : appraisal.status === "DRAFT"
                            ? "warning"
                            : "secondary"
                      }
                    >
                      {label(appraisal.status)}
                    </Badge>
                  </div>

                  <p className="mt-1 font-mono text-xs text-muted-foreground">
                    {appraisal.appraisalNumber ?? "No reference number"}
                  </p>

                  <p className="mt-2 text-xs text-muted-foreground">
                    Supervisor:{" "}
                    {appraisal.supervisorName ?? "Not assigned"}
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
                  <p className="text-xs text-muted-foreground">Criteria</p>
                  <p className="mt-1 text-sm font-medium">
                    {appraisal.criterionCount}
                  </p>
                </div>

                <div>
                  <p className="text-xs text-muted-foreground">Score</p>
                  <p className="mt-1 text-sm font-medium">
                    {appraisal.overallScore
                      ? `${appraisal.overallScore} / 100`
                      : "Not rated"}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </EmployeeSectionChrome>
  );
}
