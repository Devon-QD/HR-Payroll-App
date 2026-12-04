import { redirect } from "next/navigation";

/** The job description is an uploaded document now (v0.47.0): open or print it from there. */
export default async function RetiredEmployeeJobDescriptionPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/people/employees/${id}/job-description`);
}
