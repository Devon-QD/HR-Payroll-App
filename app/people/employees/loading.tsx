import { PageLoading } from "@/src/components/layout/page-loading";

/**
 * Shown when opening an employee record. It sits above `[id]` on purpose:
 * switching tabs inside the same record keeps the band on screen (the old
 * tab stays until the new one is ready, with a cue on the clicked tab)
 * instead of swapping the whole page for a skeleton.
 */
export default function Loading() {
  return <PageLoading size="md" rows={5} />;
}
