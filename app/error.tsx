"use client";

import { RouteErrorState } from "@/src/components/layout/route-states";

export default function AppError(props: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  return <RouteErrorState {...props} />;
}
