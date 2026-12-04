import { PageLoading } from "@/src/components/layout/page-loading";

export default function Loading() {
  return <PageLoading metrics={4} rows={6} showNav={false} brand />;
}
