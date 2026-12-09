"use client";

import Link from "next/link";
import { useState } from "react";
import { CheckCircle2, ListChecks, MailCheck, Pencil, Plus, Search, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import {
  addActionAction,
  cancelActionAction,
  recordResponseAction,
  saveDetailsAction,
  updateActionAction,
  type GovernanceState,
} from "@/src/modules/registry/actions/registry-governance-actions";
import { searchLinkableReferencesAction } from "@/src/modules/registry/actions/registry-link-actions";
import { KindFields, type KindFieldOptions, type KindFieldValues } from "@/src/modules/registry/components/registry-kind-fields";
import { HitList, useSearch } from "@/src/modules/registry/components/registry-links-ui";
import { AREA, CONTROL, ERROR, HINT, LABEL, useToastAction } from "@/src/modules/registry/components/ui";
import { ACTION_STATUSES, ACTION_STATUS_LABELS, type ActionStatus } from "@/src/modules/registry/lib/registry-rules";

const IDLE: GovernanceState = { status: "idle", message: "" };
type Option = { id: string; name: string };

function errorsOf(state: GovernanceState): Record<string, string | undefined> {
  return state.status === "invalid" ? state.fieldErrors ?? {} : {};
}

function FormError({ state }: { state: GovernanceState }) {
  return state.status === "error" || state.status === "invalid" ? (
    <p role="alert" className="text-sm text-destructive">
      {state.message}
    </p>
  ) : null;
}

/** "Edit details" for a correspondence, meeting or decision. */
export function EditDetailsDialog({
  recordId,
  kind,
  title,
  values,
  options,
}: {
  recordId: string;
  kind: string;
  title: string;
  values: KindFieldValues;
  options: KindFieldOptions;
}) {
  const [open, setOpen] = useState(false);
  const [state, run, pending] = useToastAction(saveDetailsAction, IDLE, (result) => {
    if (result.status === "success") setOpen(false);
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Pencil />
        Edit details
      </Button>
      <DialogContent showCloseButton={!pending} className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Changes are recorded in the history.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submitKeepingValues(run)} className="space-y-4">
          <input type="hidden" name="recordId" value={recordId} />
          <input type="hidden" name="recordKind" value={kind} />
          <KindFields kind={kind} values={values} errors={errorsOf(state)} options={options} />
          <FormError state={state} />
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>Cancel</DialogClose>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save details"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Records the reply to correspondence, optionally linking the reply's reference. */
export function RecordReplyDialog({ recordId, today }: { recordId: string; today: string }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState("");
  const { hits, busy } = useSearch(
    async (q) =>
      (await searchLinkableReferencesAction(q))
        .filter((row) => row.id !== recordId)
        .map((row) => ({ id: row.id, label: row.reference, secondary: row.subject })),
    query,
    "reply",
  );
  const [state, run, pending] = useToastAction(recordResponseAction, IDLE, (result) => {
    if (result.status === "success") setOpen(false);
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" size="sm" onClick={() => setOpen(true)}>
        <MailCheck />
        Record reply
      </Button>
      <DialogContent showCloseButton={!pending} className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Record the reply</DialogTitle>
          <DialogDescription>If the reply has its own reference, choose it: it is linked as the answer.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submitKeepingValues(run)} className="space-y-4">
          <input type="hidden" name="recordId" value={recordId} />
          <input type="hidden" name="responseRecordId" value={chosen} />
          <label className={LABEL}>
            Replied on
            <Input name="respondedOn" type="date" defaultValue={today} max={today} className="mt-1.5 max-w-48" />
          </label>
          <label className={LABEL}>
            Reply reference <span className="font-normal text-muted-foreground">(optional)</span>
            <span className="relative mt-1.5 block">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input value={query} onChange={(event) => setQuery(event.target.value)} className="pl-9" placeholder="Number or subject" autoComplete="off" />
            </span>
          </label>
          <HitList hits={hits} chosen={chosen} onChoose={setChosen} busy={busy} empty={query.trim().length < 2 ? "" : "No references found."} />
          <FormError state={state} />
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>Cancel</DialogClose>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Record reply"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export type ActionView = {
  id: string;
  title: string;
  details: string | null;
  status: ActionStatus;
  statusLabel: string;
  progress: number;
  progressNote: string | null;
  evidenceNote: string | null;
  owner: string;
  ownerUserId: string | null;
  due: string | null;
  dueValue: string;
  overdue: boolean;
  closedNote: string | null;
  record: { id: string; reference: string; subject: string } | null;
  canUpdate: boolean;
  canManage: boolean;
};

function UpdateActionDialog({ action, people }: { action: ActionView; people: Option[] }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<ActionStatus>(action.status);
  const [state, run, pending] = useToastAction(updateActionAction, IDLE, (result) => {
    if (result.status === "success") setOpen(false);
  });
  const errors = errorsOf(state);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)} aria-label={`Update ${action.title}`}>
        <CheckCircle2 />
        Update
      </Button>
      <DialogContent showCloseButton={!pending} className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{action.title}</DialogTitle>
          <DialogDescription>Record progress. Marking it done needs a note of how it was done.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submitKeepingValues(run)} className="space-y-4">
          <input type="hidden" name="actionId" value={action.id} />
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={LABEL}>
              Status
              <select name="status" value={status} onChange={(event) => setStatus(event.target.value as ActionStatus)} className={CONTROL}>
                {ACTION_STATUSES.filter((option) => option !== "CANCELLED").map((option) => (
                  <option key={option} value={option}>
                    {ACTION_STATUS_LABELS[option]}
                  </option>
                ))}
              </select>
            </label>
            <label className={LABEL}>
              Progress (%)
              <Input name="progress" type="number" min={0} max={100} step={5} defaultValue={action.progress} className="mt-1.5" disabled={status === "DONE"} />
            </label>
            {action.canManage ? (
              <>
                <label className={LABEL}>
                  Due date
                  <Input name="dueDate" type="date" defaultValue={action.dueValue} className="mt-1.5" />
                  {errors.dueDate ? <span className={ERROR}>{errors.dueDate}</span> : null}
                </label>
                <label className={LABEL}>
                  Owner
                  <select name="ownerUserId" defaultValue={action.ownerUserId ?? ""} className={CONTROL}>
                    <option value="">Keep as it is</option>
                    {people.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.name}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            ) : null}
          </div>
          <label className={LABEL}>
            Progress note <span className="font-normal text-muted-foreground">(optional)</span>
            <Textarea name="progressNote" defaultValue={action.progressNote ?? ""} rows={2} maxLength={2000} className={AREA} />
          </label>
          <label className={LABEL}>
            How it was done {status === "DONE" ? null : <span className="font-normal text-muted-foreground">(needed when done)</span>}
            <Textarea name="evidenceNote" defaultValue={action.evidenceNote ?? ""} rows={2} maxLength={2000} className={AREA} required={status === "DONE"} placeholder="e.g. Letter sent 12 Dec, ref COR/2026/044" />
            <span className={HINT}>Attach any evidence to the reference under Documents.</span>
          </label>
          <FormError state={state} />
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>Cancel</DialogClose>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CancelActionDialog({ action }: { action: ActionView }) {
  const [open, setOpen] = useState(false);
  const [state, run, pending] = useToastAction(cancelActionAction, IDLE, (result) => {
    if (result.status === "success") setOpen(false);
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)} aria-label={`Cancel ${action.title}`}>
        <X />
        Cancel
      </Button>
      <DialogContent showCloseButton={!pending} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cancel “{action.title}”?</DialogTitle>
          <DialogDescription>It stays in the list as cancelled, with your reason.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submitKeepingValues(run)} className="space-y-4">
          <input type="hidden" name="actionId" value={action.id} />
          <label className={LABEL}>
            Reason
            <Textarea name="reason" rows={2} required minLength={5} maxLength={1000} className={AREA} />
          </label>
          <FormError state={state} />
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>Keep it</DialogClose>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? "Cancelling…" : "Cancel action"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const STATUS_TONE: Record<ActionStatus, "default" | "secondary" | "success" | "outline"> = {
  OPEN: "outline",
  IN_PROGRESS: "secondary",
  DONE: "success",
  CANCELLED: "outline",
};

export function ActionList({ actions, people, showRecord, empty }: { actions: ActionView[]; people: Option[]; showRecord: boolean; empty: string }) {
  if (actions.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="divide-y rounded-lg border" data-testid="registry-actions">
      {actions.map((action) => (
        <li key={action.id} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-3 py-3 text-sm">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-medium">
              {action.title}
              {action.overdue ? (
                <Badge variant="destructive" className="ml-2">
                  Overdue
                </Badge>
              ) : null}
            </p>
            {showRecord ? (
              action.record ? (
                <p className="text-xs">
                  <Link href={`/registry/${action.record.id}`} className="font-mono text-primary hover:underline">
                    {action.record.reference}
                  </Link>{" "}
                  <span className="text-muted-foreground">{action.record.subject}</span>
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">On a reference you do not have access to</p>
              )
            ) : null}
            {action.details ? <p className="text-muted-foreground">{action.details}</p> : null}
            <p className="text-xs text-muted-foreground">
              {action.owner} · {action.due ? `due ${action.due}` : "no due date"}
              {action.progressNote ? ` · ${action.progressNote}` : ""}
            </p>
            {action.evidenceNote ? <p className="text-xs">Done: {action.evidenceNote}</p> : null}
            {action.closedNote ? <p className="text-xs text-muted-foreground">{action.closedNote}</p> : null}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Badge variant={STATUS_TONE[action.status]}>
              {action.statusLabel}
              {action.status === "IN_PROGRESS" ? ` · ${action.progress}%` : ""}
            </Badge>
            {action.canUpdate ? <UpdateActionDialog action={action} people={people} /> : null}
            {action.canManage ? <CancelActionDialog action={action} /> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Actions card on a reference page. */
export function RecordActionsPanel({
  recordId,
  actions,
  canAdd,
  people,
  departments,
}: {
  recordId: string;
  actions: ActionView[];
  canAdd: boolean;
  people: Option[];
  departments: Option[];
}) {
  const [adding, setAdding] = useState(false);
  const [round, setRound] = useState(0);
  const [state, run, pending] = useToastAction(addActionAction, IDLE, (result) => {
    if (result.status === "success") {
      setAdding(false);
      setRound((value) => value + 1);
    }
  });
  const errors = errorsOf(state);
  return (
    <div className="space-y-3">
      <ActionList actions={actions} people={people} showRecord={false} empty="No actions yet." />
      {canAdd && !adding ? (
        <Button type="button" variant="secondary" size="sm" onClick={() => setAdding(true)}>
          <Plus />
          Add action
        </Button>
      ) : null}
      {canAdd && adding ? (
        <form key={round} onSubmit={submitKeepingValues(run)} className="space-y-4 rounded-lg border p-4" data-testid="add-action-form">
          <input type="hidden" name="recordId" value={recordId} />
          <label className={LABEL}>
            What needs doing
            <Input name="title" maxLength={200} className="mt-1.5" required autoComplete="off" placeholder="e.g. Write to the Ministry confirming the decision" />
            {errors.title ? <span className={ERROR}>{errors.title}</span> : null}
          </label>
          <div className="grid gap-4 sm:grid-cols-3">
            <label className={LABEL}>
              Owner
              <select name="ownerUserId" defaultValue="" className={CONTROL}>
                <option value="">Choose a person</option>
                {people.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
              {errors.ownerUserId ? <span className={ERROR}>{errors.ownerUserId}</span> : null}
            </label>
            <label className={LABEL}>
              Or department
              <select name="ownerDepartmentId" defaultValue="" className={CONTROL}>
                <option value="">None</option>
                {departments.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={LABEL}>
              Due date
              <Input name="dueDate" type="date" className="mt-1.5" />
              {errors.dueDate ? <span className={ERROR}>{errors.dueDate}</span> : null}
            </label>
          </div>
          <label className={LABEL}>
            Details <span className="font-normal text-muted-foreground">(optional)</span>
            <Textarea name="details" rows={2} maxLength={4000} className={AREA} />
          </label>
          <FormError state={state} />
          <div className="flex gap-2">
            <Button type="submit" disabled={pending}>
              <ListChecks />
              {pending ? "Adding…" : "Add action"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setAdding(false)} disabled={pending}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
