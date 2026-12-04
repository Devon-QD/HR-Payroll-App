import { redirect } from "next/navigation";

/** Typed job descriptions were retired in v0.47.0: each position now has an uploaded document. */
export default function RetiredJobDescriptionsPage() {
  redirect("/people/structure");
}
