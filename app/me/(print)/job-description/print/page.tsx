import { redirect } from "next/navigation";

/** The job description is an uploaded document now (v0.47.0): open or print it from there. */
export default function RetiredMyJobDescriptionPrintPage() {
  redirect("/me/job-description");
}
