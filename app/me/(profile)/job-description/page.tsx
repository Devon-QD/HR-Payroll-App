import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { EmployeeJobDescriptionCard } from "@/src/modules/hr/components/employee-job-description-card";
import { getEmployeeById } from "@/src/modules/hr/data/get-employee-form-data";
import { getEmployeeJobDescription } from "@/src/modules/hr/data/get-position-job-description-files";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { isFullEmployee } from "@/src/modules/hr/lib/workforce-category";

export const metadata: Metadata = {
  title: "My Job Description",
};

export const dynamic = "force-dynamic";

/** The current job description of my position, as uploaded by HR. */
export default async function MyJobDescriptionPage() {
  const capabilities = await requireAuthenticatedCapabilities();
  if (!capabilities.can("people.profile.view_own")) redirect("/");
  if (!capabilities.employeeId) redirect("/me");
  const [profile, { position, file }] = await Promise.all([
    getEmployeeById(capabilities.employeeId),
    getEmployeeJobDescription(capabilities.employeeId),
  ]);
  if (!profile || !isFullEmployee(profile.workforceCategory)) redirect("/me");
  return (
    <EmployeeJobDescriptionCard
      position={position}
      file={file}
      emptyMessage="HR has not uploaded the job description for your position yet."
    />
  );
}
