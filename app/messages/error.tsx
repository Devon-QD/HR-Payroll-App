"use client";

import { useEffect } from "react";

import { ErrorState } from "@/src/components/app/states/states";

/**
 * Renders inside the Messages layout, so the conversation list stays on
 * screen; only the open conversation or request shows this.
 */
export default function MessagesError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <ErrorState
      title="This conversation could not be opened"
      description="Your messages are safe. Press Try again — if it keeps happening, pick another conversation or go back Home."
      digest={error.digest}
      onRetry={() => unstable_retry()}
      homeHref="/"
      homeLabel="Home"
    />
  );
}
