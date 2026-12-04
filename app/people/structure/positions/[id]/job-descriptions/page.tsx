import { redirect } from "next/navigation";

/** Typed job descriptions were retired in v0.47.0: the position page has the uploaded document. */
export default async function RetiredPositionJobDescriptionsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/people/structure/positions/${id}`);
}
