import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { JobDescriptionPrintView } from "@/src/modules/hr/components/job-description-print-view";
import { getEmployeeById } from "@/src/modules/hr/data/get-employee-form-data";
import { getEmployeeJobDescriptionDocument } from "@/src/modules/hr/data/get-job-descriptions";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { isFullEmployee } from "@/src/modules/hr/lib/workforce-category";

export const metadata: Metadata = {
  title: "Print job description",
};

export const dynamic = "force-dynamic";

export default async function MyJobDescriptionPrintPage() {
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

  if (!pack?.document) {
    notFound();
  }

  return (
    <JobDescriptionPrintView
      document={pack.document}
      employeeName={`${pack.data.employee.firstName} ${pack.data.employee.lastName}`}
      closeHref="/me/job-description"
    />
  );
}
