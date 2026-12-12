"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import { useToastAction } from "@/src/lib/use-toast-action";
import {
  approveRecordDraft,
  discardRecordDraft,
  type DraftFormState,
  removeDuplicateDraft,
  returnRecordDraft,
} from "@/src/modules/admin/actions/record-drafts";
import type { DraftRow } from "@/src/modules/admin/data/get-record-drafts";

const idle: DraftFormState = { status: "idle", message: "" };

function useToast(state: DraftFormState) {
  useEffect(() => {
    if (state.status === "success") toast.success(state.message);
    else if (state.status === "error") toast.error(state.message);
  }, [state]);
}

function Details({ row }: { row: DraftRow }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
      {row.details.map((detail) => (
        <div key={detail.label} className="contents">
          <dt className="text-muted-foreground">{detail.label}</dt>
          <dd>{detail.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function DiscardButton({ id }: { id: string }) {
  const [action, pending] = useToastAction(discardRecordDraft, idle);
  return (
    <form action={action}>
      <input type="hidden" name="draftId" value={id} />
      <Button type="submit" variant="ghost" size="sm" disabled={pending}>
        Discard
      </Button>
    </form>
  );
}

/** Entered twice: the person has a record, so the only step left is to remove this. */
function OnFileActions({ id, canRemove, isAuthor }: { id: string; canRemove: boolean; isAuthor: boolean }) {
  const [remove, pending] = useToastAction(removeDuplicateDraft, idle);
  if (!canRemove) return isAuthor ? <DiscardButton id={id} /> : null;
  return (
    <form action={remove}>
      <input type="hidden" name="draftId" value={id} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        Remove repeat entry
      </Button>
    </form>
  );
}

function ReviewActions({ row, canApprove, viewerUserId }: { row: DraftRow; canApprove: boolean; viewerUserId: string }) {
  const [approveState, approve, approving] = useActionState(approveRecordDraft, idle);
  const [sendBack, returning] = useToastAction(returnRecordDraft, idle);
  const [showReturn, setShowReturn] = useState(false);
  useToast(approveState);
  if (row.onFile) {
    return <OnFileActions id={row.id} canRemove={canApprove} isAuthor={row.createdByUserId === viewerUserId} />;
  }
  if (row.createdByUserId === viewerUserId) {
    return (
      <div className="flex flex-col items-end gap-1">
        <p className="text-xs text-muted-foreground">Waiting for someone else to approve.</p>
        <DiscardButton id={row.id} />
      </div>
    );
  }
  if (!canApprove) return <p className="text-xs text-muted-foreground">Waiting for approval.</p>;
  return (
    <div className="flex flex-col items-end gap-2">
      {showReturn ? (
        <form action={sendBack} className="flex flex-col items-end gap-2">
          <input type="hidden" name="draftId" value={row.id} />
          <Textarea name="returnNote" rows={2} className="min-w-64" aria-label="What needs fixing" placeholder="What needs fixing" required />
          <div className="flex gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setShowReturn(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="outline" size="sm" disabled={returning}>
              Return
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setShowReturn(true)}>
            Return…
          </Button>
          <form action={approve}>
            <input type="hidden" name="draftId" value={row.id} />
            <Button type="submit" size="sm" disabled={approving}>
              {approving ? "Creating…" : "Approve and create"}
            </Button>
          </form>
        </div>
      )}
    </div>
  );
}

export function RecordDraftQueue({
  kind,
  waiting,
  returned,
  decided,
  canApprove,
  viewerUserId,
  justSubmitted,
}: {
  kind: "EMPLOYEE" | "ASSET";
  waiting: DraftRow[];
  returned: DraftRow[];
  decided: DraftRow[];
  canApprove: boolean;
  viewerUserId: string;
  justSubmitted: boolean;
}) {
  const noun = kind === "EMPLOYEE" ? "person" : "asset";
  return (
    <div className="flex flex-col gap-3.5" data-testid={`draft-queue-${kind.toLowerCase()}`}>
      {justSubmitted ? (
        <p className="rounded-lg border bg-muted/40 p-3 text-sm" data-testid="draft-submitted">
          Sent for review. Someone else on the team approves it, and you&apos;ll get a notice when they do.
        </p>
      ) : null}
      {returned.length > 0 ? (
        <CalmCard title="Returned to you">
          <ul className="flex flex-col divide-y">
            {returned.map((row) => (
              <li key={row.id} className="flex flex-wrap items-start justify-between gap-3 py-3" data-testid="draft-row">
                <div className="min-w-0 space-y-1">
                  <p className="font-medium">{row.title}</p>
                  <p className="text-sm text-muted-foreground">
                    {row.reviewedByName ?? "The reviewer"}: &ldquo;{row.returnNote}&rdquo;
                  </p>
                </div>
                <div className="flex gap-2">
                  <DiscardButton id={row.id} />
                  <Button variant="outline" size="sm" nativeButton={false} render={<Link href={row.editHref} />}>
                    Fix and resubmit
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </CalmCard>
      ) : null}
      <CalmCard title={`Waiting for review (${waiting.length})`}>
        {waiting.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing waiting.</p>
        ) : (
          <ul className="flex flex-col divide-y">
            {waiting.map((row) => (
              <li key={row.id} className="flex flex-wrap items-start justify-between gap-4 py-3" data-testid="draft-row">
                <div className="min-w-0 space-y-1.5">
                  <p className="font-medium">{row.title}</p>
                  <p className="text-xs text-muted-foreground">
                    Entered by {row.createdByName} · {formatDisplayDate(row.submittedAt)}
                  </p>
                  {row.onFile ? (
                    <p className="text-sm" data-testid="draft-on-file">
                      Already on file as{" "}
                      <Link href={row.onFile.href} className="font-medium underline">
                        {row.onFile.employeeNumber}
                      </Link>
                      . Nothing to approve.
                    </p>
                  ) : null}
                  <Details row={row} />
                </div>
                <ReviewActions row={row} canApprove={canApprove} viewerUserId={viewerUserId} />
              </li>
            ))}
          </ul>
        )}
      </CalmCard>
      {decided.length > 0 ? (
        <CalmCard title="Recently decided">
          <ul className="flex flex-col divide-y">
            {decided.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                {row.resultHref ? (
                  <Link href={row.resultHref} className="font-medium hover:underline">
                    {row.title}
                  </Link>
                ) : (
                  <span className="font-medium">{row.title}</span>
                )}
                <Badge variant={row.status === "APPROVED" ? "default" : "outline"}>
                  {row.status === "APPROVED" ? "Approved" : "Discarded"}
                </Badge>
                <span className="text-xs text-muted-foreground">
                  Entered by {row.createdByName} · {formatDisplayDate(row.submittedAt)}
                  {row.decidedAt
                    ? ` · ${row.status === "APPROVED" ? "Approved" : "Discarded"} ${row.reviewedByName ? `by ${row.reviewedByName} · ` : ""}${formatDisplayDate(row.decidedAt)}`
                    : ""}
                </span>
              </li>
            ))}
          </ul>
        </CalmCard>
      ) : (
        <p className="text-xs text-muted-foreground">New {noun}s you approve show here.</p>
      )}
    </div>
  );
}
