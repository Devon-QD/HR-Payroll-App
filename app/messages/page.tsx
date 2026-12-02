import type { Metadata } from "next";
import { Lock } from "lucide-react";

import { EmptyState } from "@/src/components/app/states/states";

export const metadata: Metadata = {
  title: "Messages",
};

export const dynamic = "force-dynamic";

/** Nothing open yet (on phones the list shows instead). */
export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const params = await searchParams;
  const deleted = params.deleted && /^[A-Z]+-\d{4}-\d{4}$/.test(params.deleted) ? params.deleted : null;
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 p-6">
      {deleted ? (
        <p className="rounded-xl border border-success/40 bg-success-bg px-4 py-3 text-sm text-foreground" role="status" data-testid="request-deleted">
          Request {deleted} was deleted, with its messages and notifications.
        </p>
      ) : null}
      <EmptyState
        variant="dashed"
        icon={Lock}
        title="Choose a conversation or request"
        description="Conversations are private to the people in them. A request is read only by you and the desk you asked."
      />
    </div>
  );
}
