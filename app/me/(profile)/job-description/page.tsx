import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { JobDescriptionDocumentView } from "@/src/modules/hr/components/job-description-document-view";
import { getEmployeeById } from "@/src/modules/hr/data/get-employee-form-data";
import { getEmployeeJobDescriptionDocument } from "@/src/modules/hr/data/get-job-descriptions";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { isFullEmployee } from "@/src/modules/hr/lib/workforce-category";
import { formatDisplayDate } from "@/src/lib/format";

export const metadata: Metadata = {
  title: "My Job Description",
};

export const dynamic = "force-dynamic";

export default async function MyJobDescriptionPage() {
  const capabilities = await requireAuthenticatedCapabilities();

  if (!capabilities.can("people.profile.view_own")) {
    redirect("/");
  }

  if (!capabilities.employeeId) {
    redirect("/me");
  }

  const profile = await getEmployeeById(capabilities.employeeId);
  if (!profile || !isFullEmployee(profile.workforceCategory)) {
    redirect("/me");
  }

  const pack = await getEmployeeJobDescriptionDocument(capabilities.employeeId);

  if (!pack) {
    notFound();
  }

  const { data, document } = pack;

  return (
    <div className="space-y-4">
      {document && data.jobDescription ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              Version {data.jobDescription.versionNumber}
              {data.position?.code ? ` · ${data.position.code}` : ""}
              {` · Effective from ${formatDisplayDate(data.jobDescription.effectiveFrom)}`}
            </p>
            <Button
              nativeButton={false}
              variant="outline"
              size="sm"
              render={<Link href="/me/job-description/print" target="_blank" />}
            >
              <Printer />
              Print
            </Button>
          </div>
          <div className="rounded-xl border border-border/70 bg-muted/30">
            <JobDescriptionDocumentView document={document} />
          </div>
        </>
      ) : (
          <HubEmptyState
            message="No job description is attached to your current contract yet."
            action={
              <Button
                nativeButton={false}
                variant="outline"
                render={<Link href="/me/contracts" />}
              >
                View contracts
              </Button>
            }
          />
      )}
    </div>
  );
}
