import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Send, UserCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ActionResultForm } from "@/src/components/app/action-result-form";
import {
  acknowledgePerformanceAppraisal,
  submitPerformanceAppraisal,
} from "@/src/modules/hr/actions/manage-performance-appraisal";
import { getPerformanceAppraisalProfile } from "@/src/modules/hr/data/get-performance-appraisals";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import {
  canAcknowledgePerformanceAppraisal,
  canSubmitPerformanceAppraisal,
} from "@/src/modules/hr/lib/appraisal-acl";
import { isFullEmployee } from "@/src/modules/hr/lib/workforce-category";
import { getEmployeeById } from "@/src/modules/hr/data/get-employee-form-data";
import { UI_TYPOGRAPHY } from "@/src/config/ui-typography";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";

export const metadata: Metadata = {
  title: "My appraisal",
};

export const dynamic = "force-dynamic";

function label(value: string): string {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

export default async function MyAppraisalDetailPage({
  params,
}: {
  params: Promise<{
    appraisalId: string;
  }>;
}) {
  const capabilities = await requireAuthenticatedCapabilities();

  if (!capabilities.can("people.profile.view_own") || !capabilities.employeeId) {
    redirect("/");
  }

  const profile = await getEmployeeById(capabilities.employeeId);
  if (!profile || !isFullEmployee(profile.workforceCategory)) {
    redirect("/me");
  }

  const { appraisalId } = await params;
  const appraisal = await getPerformanceAppraisalProfile(
    capabilities.employeeId,
    appraisalId,
  );

  if (!appraisal) {
    notFound();
  }

  // Round appraisals have their own page (confidential, role-aware).
  if (appraisal.roundStage) {
    redirect(`/appraisals/${appraisal.id}`);
  }

  const aclActor = {
    userId: capabilities.userId,
    employeeId: capabilities.employeeId,
    can: (...codes: string[]) => capabilities.canAny(...codes),
  };

  const canSubmit = canSubmitPerformanceAppraisal({
    actor: aclActor,
    appraisalEmployeeId: appraisal.employee.id,
    status: appraisal.status,
  });
  const canAcknowledge = canAcknowledgePerformanceAppraisal({
    actor: aclActor,
    appraisalEmployeeId: appraisal.employee.id,
    status: appraisal.status,
  });

  return (
    <>
      <BreadcrumbRecordName href={`/me/appraisals/${appraisalId}`} name={appraisal.title} />
      <div className="space-y-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              {/* The record band above holds the page's h1 (the person). */}
              <h2 className={UI_TYPOGRAPHY.entityTitle}>{appraisal.title}</h2>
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
            <p className="mt-1 text-sm text-muted-foreground">
              {appraisal.periodStart} to {appraisal.periodEnd}
              {appraisal.supervisor
                ? ` · Supervisor ${appraisal.supervisor.name}`
                : ""}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {canSubmit ? (
              <ActionResultForm
                action={submitPerformanceAppraisal}
                fields={{
                  employeeId: appraisal.employee.id,
                  appraisalId: appraisal.id,
                }}
                successMessage="Appraisal submitted."
              >
                <Button type="submit">
                  <Send />
                  Submit appraisal
                </Button>
              </ActionResultForm>
            ) : null}
            {canAcknowledge ? (
              <ActionResultForm
                action={acknowledgePerformanceAppraisal}
                fields={{
                  employeeId: appraisal.employee.id,
                  appraisalId: appraisal.id,
                }}
                successMessage="Acknowledgement recorded."
              >
                <Button type="submit">
                  <UserCheck />
                  Acknowledge review
                </Button>
              </ActionResultForm>
            ) : null}
          </div>
        </div>

        <section className="grid gap-6 md:grid-cols-3">
          <div>
            <p className="text-xs text-muted-foreground">Overall score</p>
            <p className="mt-1 text-sm font-medium">
              {appraisal.overallScore
                ? `${appraisal.overallScore} / ${appraisal.maximumScore}`
                : "Not rated"}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Assignment</p>
            <p className="mt-1 text-sm font-medium">
              {appraisal.assignment?.positionTitle ??
                appraisal.assignment?.departmentName ??
                "Not linked"}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Job description</p>
            <p className="mt-1 text-sm font-medium">
              {appraisal.jobDescription
                ? `Version ${appraisal.jobDescription.versionNumber}`
                : "Not linked"}
            </p>
          </div>
        </section>

        {(appraisal.supervisorComments || appraisal.developmentPlan) && (
          <section className="grid gap-6 md:grid-cols-2">
            {appraisal.supervisorComments ? (
              <div>
                <p className="text-xs text-muted-foreground">Supervisor comments</p>
                <p className="mt-2 whitespace-pre-wrap text-sm">
                  {appraisal.supervisorComments}
                </p>
              </div>
            ) : null}
            {appraisal.developmentPlan ? (
              <div>
                <p className="text-xs text-muted-foreground">Development plan</p>
                <p className="mt-2 whitespace-pre-wrap text-sm">
                  {appraisal.developmentPlan}
                </p>
              </div>
            ) : null}
          </section>
        )}

        <section>
          <h2 className="mb-4 text-[0.9375rem] font-semibold text-heading">
            Criteria
          </h2>
          <div className="divide-y divide-border/70">
            {appraisal.criteria.map((criterion) => (
              <article key={criterion.id} className="grid gap-4 py-5 md:grid-cols-[1fr_8rem_8rem]">
                <div>
                  <p className="font-medium">{criterion.title}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {criterion.description ?? "No description provided."}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Your rating</p>
                  <p className="mt-1 text-sm font-medium">
                    {criterion.employeeRating ?? "—"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Final rating</p>
                  <p className="mt-1 text-sm font-medium">
                    {criterion.finalRating ?? "—"}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
