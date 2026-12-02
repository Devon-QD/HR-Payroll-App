import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { JobDescriptionDocumentView } from "@/src/modules/hr/components/job-description-document-view";
import { EmployeeSectionChrome } from "@/src/modules/hr/components/employee-section-chrome";
import { getEmployeeEntityChrome } from "@/src/modules/hr/data/get-employee-entity-chrome";
import { getEmployeeJobDescriptionDocument } from "@/src/modules/hr/data/get-job-descriptions";
import { requirePeopleManageAccess } from "@/src/modules/hr/data/require-people-access";
import { formatDisplayDate } from "@/src/lib/format";
import { redirectBoardMemberRecord } from "@/src/modules/hr/data/redirect-board-member-record";

export const metadata: Metadata = {
  title: "Employee Job Description",
};

export const dynamic = "force-dynamic";

export default async function EmployeeJobDescriptionPage({
  params,
}: {
  params: Promise<{
    id: string;
  }>;
}) {
  await requirePeopleManageAccess();

  const { id } = await params;

  await redirectBoardMemberRecord(id);
  const [pack, chrome] = await Promise.all([
    getEmployeeJobDescriptionDocument(id),
    getEmployeeEntityChrome(id),
  ]);

  if (!pack || !chrome) {
    notFound();
  }

  const { data, document } = pack;
  const printHref = `/people/employees/${id}/job-description/print`;
  const contractHref = data.currentContract
    ? `/people/employees/${id}/contracts/${data.currentContract.id}`
    : `/people/employees/${id}/contracts`;

  return (
    <EmployeeSectionChrome
      chrome={chrome}
      current="job-description"
      actions={
        document ? (
          <Button
            nativeButton={false}
            variant="outline"
            render={<Link href={printHref} target="_blank" />}
          >
            <Printer />
            Print
          </Button>
        ) : null
      }
    >
      <div className="space-y-4">
        {!document || !data.jobDescription ? (
          <HubEmptyState
            message={
              data.currentContract
                ? "No job description is attached to the current contract. Attach one on the contract — this page is a view of that attachment."
                : "Create a contract and attach a job description there. This page only shows the description on the current contract."
            }
            action={
              <Button
                nativeButton={false}
                render={<Link href={contractHref} />}
              >
                {data.currentContract ? "Open contract" : "Contracts"}
              </Button>
            }
          />
        ) : (
          <div className="space-y-4">
            <p className="text-xs text-muted-foreground">
              From the current contract
              {data.currentContract
                ? ` · ${formatDisplayDate(data.currentContract.startDate)}${
                    data.currentContract.endDate
                      ? ` – ${formatDisplayDate(data.currentContract.endDate)}`
                      : ""
                  }`
                : ""}
              {` · Version ${data.jobDescription.versionNumber}`}
              {data.position?.code ? ` · ${data.position.code}` : ""}
              {` · Effective from ${formatDisplayDate(data.jobDescription.effectiveFrom)}`}
              {" · "}
              <Link
                href={contractHref}
                className="font-medium text-foreground underline-offset-4 hover:underline"
              >
                Open contract
              </Link>
            </p>
            <div className="rounded-xl border border-border/70 bg-muted/30">
              <JobDescriptionDocumentView document={document} />
            </div>
          </div>
        )}
      </div>
    </EmployeeSectionChrome>
  );
}
