"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CalmCard } from "@/src/components/record/detail";
import { formatDisplayDate } from "@/src/lib/format";
import { useToastAction } from "@/src/lib/use-toast-action";
import {
  approveDraftBatch,
  approveRecordDraft,
  discardDraftBatch,
  discardRecordDraft,
  type DraftFormState,
  removeDuplicateDraft,
  returnRecordDraft,
} from "@/src/modules/admin/actions/record-drafts";
import type { DraftRow } from "@/src/modules/admin/data/get-record-drafts";
import { submitKeepingValues, useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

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
    <form onSubmit={submitKeepingValues(action)}>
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
    <form onSubmit={submitKeepingValues(remove)}>
      <input type="hidden" name="draftId" value={id} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        Remove repeat entry
      </Button>
    </form>
  );
}

function ReviewActions({ row, canApprove, approvesOwn, viewerUserId }: { row: DraftRow; canApprove: boolean; approvesOwn: boolean; viewerUserId: string }) {
  const [approveState, approve, approving] = useKeepValuesFormAction(approveRecordDraft, idle, { resetOnSuccess: true });
  const [sendBack, returning] = useToastAction(returnRecordDraft, idle);
  const [showReturn, setShowReturn] = useState(false);
  useToast(approveState);
  if (row.onFile) {
    return <OnFileActions id={row.id} canRemove={canApprove} isAuthor={row.createdByUserId === viewerUserId} />;
  }
  if (row.createdByUserId === viewerUserId && approvesOwn && canApprove) {
    return (
      <div className="flex gap-2">
        <DiscardButton id={row.id} />
        <form onSubmit={approve}>
          <input type="hidden" name="draftId" value={row.id} />
          <Button type="submit" size="sm" disabled={approving}>{approving ? "Creating…" : "Approve and create"}</Button>
        </form>
      </div>
    );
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
        <form onSubmit={submitKeepingValues(sendBack)} className="flex flex-col items-end gap-2">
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
          <form onSubmit={approve}>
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

/** Everyone from one file, reviewed together or one at a time. */
function ImportBatch({ rows, canApprove, approvesOwn, viewerUserId }: { rows: DraftRow[]; canApprove: boolean; approvesOwn: boolean; viewerUserId: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [done, setDone] = useState(0);
  const [failed, setFailed] = useState<{ id: string; title: string; message: string }[]>([]);
  const [total] = useState(rows.length);
  const { id, name } = rows[0]!.batch!;
  const people = rows[0]!.kind === "EMPLOYEE";
  const count = (n: number) => `${n} ${people ? (n === 1 ? "person" : "people") : n === 1 ? "asset" : "assets"}`;
  const mayApprove = rows.some((row) => row.canApprove ?? canApprove);
  const mine = rows[0]!.createdByUserId === viewerUserId;
  const approveAll = () =>
    start(async () => {
      let approved = 0;
      let problems: typeof failed = [];
      setDone(0);
      setFailed([]);
      try {
        for (;;) {
          const step = await approveDraftBatch(id, problems.map((p) => p.id));
          if (!step.ok) { toast.error(step.message); break; }
          approved += step.approved;
          problems = [...problems, ...step.failed];
          setDone(approved);
          setFailed(problems);
          if (step.left === 0 || step.approved + step.failed.length === 0) break;
        }
        if (approved) toast.success(`${count(approved)} added.`);
      } catch {
        toast.error("It stopped part way. Those already added stay; press Approve all to go on.");
      }
      router.refresh();
    });
  return (
    <li className="py-3" data-testid="draft-batch">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-medium">{count(rows.length)} from {name}</p>
          <p className="text-xs text-muted-foreground">Sent by {rows[0]!.createdByName} · {formatDisplayDate(rows[0]!.submittedAt)}</p>
        </div>
        {mine ? (
          <div className="flex flex-col items-end gap-1">
            {approvesOwn && mayApprove
              ? <Button size="sm" disabled={busy} onClick={approveAll}>{busy ? `Adding… ${done} of ${total}` : `Approve all ${rows.length}`}</Button>
              : <p className="text-xs text-muted-foreground">Waiting for someone else to approve.</p>}
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => start(async () => { const r = await discardDraftBatch(id); if (r.ok) toast.success(r.message); else toast.error(r.message); router.refresh(); })}>Discard all</Button>
          </div>
        ) : mayApprove ? (
          <Button size="sm" disabled={busy} onClick={approveAll}>{busy ? `Adding… ${done} of ${total}` : `Approve all ${rows.length}`}</Button>
        ) : null}
      </div>
      {failed.length ? (
        <ul role="alert" className="mt-2 text-sm text-destructive">{failed.map((f) => <li key={f.id}>{f.title}: {f.message}</li>)}</ul>
      ) : null}
      <details className="mt-2">
        <summary className="cursor-pointer text-sm font-medium text-primary">{people ? "See everyone" : "See them all"}</summary>
        <ul className="mt-1 flex flex-col divide-y border-l border-border pl-4">
          {rows.map((row) => <WaitingRow key={row.id} row={row} canApprove={canApprove} approvesOwn={approvesOwn} viewerUserId={viewerUserId} />)}
        </ul>
      </details>
    </li>
  );
}

function WaitingRow({ row, canApprove, approvesOwn, viewerUserId }: { row: DraftRow; canApprove: boolean; approvesOwn: boolean; viewerUserId: string }) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-4 py-3" data-testid="draft-row">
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
      <ReviewActions row={row} canApprove={row.canApprove ?? canApprove} approvesOwn={approvesOwn} viewerUserId={viewerUserId} />
    </li>
  );
}

export function RecordDraftQueue({
  kind,
  unsent,
  waiting,
  returned,
  decided,
  canApprove,
  approvesOwn = false,
  viewerUserId,
  justSubmitted,
}: {
  kind: "EMPLOYEE" | "ASSET";
  unsent: DraftRow[];
  waiting: DraftRow[];
  returned: DraftRow[];
  decided: DraftRow[];
  canApprove: boolean;
  /** Nobody else can approve yet, so the viewer approves their own entries. */
  approvesOwn?: boolean;
  viewerUserId: string;
  justSubmitted: boolean;
}) {
  const batches = new Map<string, DraftRow[]>();
  for (const row of waiting) if (row.batch) batches.set(row.batch.id, [...(batches.get(row.batch.id) ?? []), row]);
  const noun = kind === "EMPLOYEE" ? "person" : "asset";
  return (
    <div className="flex flex-col gap-3.5" data-testid={`draft-queue-${kind.toLowerCase()}`}>
      {approvesOwn && canApprove && waiting.some((row) => row.createdByUserId === viewerUserId) ? (
        <p className="rounded-lg border border-info/40 bg-info-bg p-3 text-sm" data-testid="draft-approves-own">
          Nobody else can approve new people yet, so you can approve your own entries. As soon as someone else has HR access, they approve what you enter.
        </p>
      ) : justSubmitted ? (
        <p className="rounded-lg border bg-muted/40 p-3 text-sm" data-testid="draft-submitted">
          Sent for review. Someone else on the team approves it, and you&apos;ll get a notice when they do.
        </p>
      ) : null}
      {unsent.length > 0 ? (
        <CalmCard title="Not sent yet">
          <ul className="flex flex-col divide-y">
            {unsent.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3" data-testid="unsent-row">
                <div className="min-w-0">
                  <p className="font-medium">{row.title}</p>
                  <p className="text-xs text-muted-foreground">Only you can see this.</p>
                </div>
                <div className="flex gap-2">
                  <DiscardButton id={row.id} />
                  <Button variant="outline" size="sm" nativeButton={false} render={<Link href={row.editHref} />}>
                    Continue
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </CalmCard>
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
            {[...batches].map(([id, rows]) => (
              <ImportBatch key={id} rows={rows} canApprove={canApprove} approvesOwn={approvesOwn} viewerUserId={viewerUserId} />
            ))}
            {waiting.filter((row) => !row.batch).map((row) => (
              <WaitingRow key={row.id} row={row} canApprove={canApprove} approvesOwn={approvesOwn} viewerUserId={viewerUserId} />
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
                <Badge variant={row.status === "APPROVED" ? "success" : "outline"}>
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
