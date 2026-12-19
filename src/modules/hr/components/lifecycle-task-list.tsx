"use client";

import Link from "next/link";
import { useState } from "react";
import { MoreHorizontal } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { WhoDidWhat } from "@/src/components/app/who-did-what";
import { FieldLabel } from "@/src/components/ui/field";
import { useChange } from "@/src/modules/governance/components/use-change";
import {
  assignEmployeeLifecycleTask, blockEmployeeLifecycleTask, markOffboardingTaskComplete, markOnboardingTaskComplete, setEmployeeLifecycleTaskDueDate, type LifecycleActionState,
} from "@/src/modules/hr/actions/manage-employee-lifecycle";
import { useConfirm } from "@/src/components/app/overlays/confirm-dialog";
import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import { addLifecycleTask, changeLifecycleDate, changeLifecycleTask, deleteLifecycleTask, editLifecycleTask } from "@/src/modules/hr/actions/manage-lifecycle-tasks";
import { emptyTask, LifecycleTaskFields } from "@/src/modules/hr/components/lifecycle-task-fields";
import type { LifecycleCaseView, LifecycleTaskView, OwnerOptions } from "@/src/modules/hr/data/get-lifecycle-case-views";
import { formatDisplayDate } from "@/src/lib/format";

type Ask = "due" | "defer" | "block" | "waive" | "reopen" | "return";
const ASK: Record<Ask, { title: string; text: string; date?: string; reason?: string; button: string }> = {
  due: { title: "Change the due date", text: "It then stays on that date, even if the start or last day moves.", date: "Due", button: "Save date" },
  defer: { title: "Put this off", text: "It stays on the list and the case stays open until it is done.", date: "Come back to it on", reason: "Why it has to wait", button: "Put off" },
  block: { title: "Mark as blocked", text: "Use this when something outside HR is stopping it.", reason: "What is stopping it", button: "Mark blocked" },
  waive: { title: "Waive this task", text: "It will count as settled without being done. Your name and reason are kept.", reason: "Why it is not needed", button: "Waive task" },
  reopen: { title: "Reopen this task", text: "The case goes back to waiting for it.", reason: "Why it is needed again", button: "Reopen" },
  return: { title: "Send this back", text: "It goes back on the list to be done again.", reason: "What needs to be put right", button: "Send back" },
};

function badge(t: LifecycleTaskView): { text: string; tone: "default" | "secondary" | "outline" | "destructive" } {
  if (t.status === "COMPLETED") return { text: "Done", tone: "secondary" };
  if (t.waivedReason) return { text: "Waived", tone: "outline" };
  if (t.status === "SKIPPED") return { text: "Skipped", tone: "outline" };
  if (t.awaitingCheck) return { text: "Waiting for a check", tone: "default" };
  if (t.status === "BLOCKED") return { text: "Blocked", tone: "destructive" };
  if (t.overdue) return { text: "Overdue", tone: "destructive" };
  if (t.deferred) return { text: "Put off", tone: "outline" };
  return { text: "To do", tone: "outline" };
}

function TaskItem({ kind, employeeId, task, owners }: { kind: LifecycleCaseView["kind"]; employeeId: string; task: LifecycleTaskView; owners: OwnerOptions }) {
  const change = useChange();
  const [confirm, confirmDialog] = useConfirm();
  const deletionAllowed = useRecordDeletionAllowed();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => task.editFields ?? emptyTask(task.id));
  const canDelete = task.canDelete && deletionAllowed;
  const startEdit = () => { if (!task.editFields) return; change.clear(); setDraft(task.editFields); setEditing(true); };
  const remove = async () => {
    const yes = await confirm({
      title: `Delete "${task.label}"?`,
      description: "It comes off this checklist for good. Use this for a task added by mistake. A copy is kept in the audit log.",
      confirmLabel: "Delete task",
      tone: "destructive",
    });
    if (yes) change.run(() => deleteLifecycleTask(kind, task.id));
  };
  const [ask, setAsk] = useState<Ask | null>(null);
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  const [payNote, setPayNote] = useState("");
  const { text, tone } = badge(task);

  const form = (work: (prev: LifecycleActionState, data: FormData) => Promise<LifecycleActionState>, extra: Record<string, string> = {}) => async () => {
    const data = new FormData();
    for (const [key, value] of Object.entries({ employeeId, taskId: task.id, kind, ...extra })) data.set(key, value);
    const result = await work({ status: "idle", message: "" }, data);
    return { ok: result.status === "success", message: result.message };
  };
  const open = (next: Ask) => { change.clear(); setDate(next === "due" ? (task.dueAt?.slice(0, 10) ?? "") : ""); setReason(""); setAsk(next); };
  const send = () => {
    const work = {
      due: form(setEmployeeLifecycleTaskDueDate, { dueAt: date }),
      defer: () => changeLifecycleTask(kind, { do: "defer", taskId: task.id, until: date, reason }),
      block: form(blockEmployeeLifecycleTask, { reason }),
      waive: () => changeLifecycleTask(kind, { do: "waive", taskId: task.id, reason }),
      reopen: () => changeLifecycleTask(kind, { do: "reopen", taskId: task.id, reason }),
      return: () => changeLifecycleTask(kind, { do: "check", taskId: task.id, accept: false, note: reason }),
    }[ask!];
    change.run(work, () => setAsk(null));
  };
  const done = form(kind === "onboarding" ? markOnboardingTaskComplete : markOffboardingTaskComplete, task.code === "FINAL_PAY_CHECK" ? { notes: payNote } : {});
  // This step does the work itself: it ends their sessions and closes the login.
  const closesLogin = task.code === "REVOKE_ACCESS" && task.live?.state === "UNSETTLED";
  const canFinish = task.open && !task.awaitingCheck && (closesLogin || (task.status !== "BLOCKED" && task.waitsFor.length === 0 && task.live?.state !== "UNSETTLED"));
  const asking = ask ? ASK[ask] : null;
  const error = change.error ? <p role="alert" className="text-sm text-destructive">{change.error}</p> : null;

  return (
    <li className="space-y-2 py-3" data-testid="lifecycle-task">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-64 space-y-1">
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <span className={cn("font-medium", !task.open && "text-muted-foreground")}>{task.label}</span>
            <Badge variant={tone}>{text}</Badge>
            {!task.mandatory ? <span className="text-xs text-muted-foreground">Optional</span> : null}
          </p>
          {task.open && task.instructions ? <p className="text-sm whitespace-pre-line text-muted-foreground">{task.instructions}</p> : null}
          {task.open ? (
            <p className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
              {task.ownerName || task.assigneeName ? <span>{[task.ownerName, task.assigneeName].filter(Boolean).join(" · ")}</span> : <span>Nobody named yet</span>}
              {task.dueAt ? <span className={task.overdue ? "font-medium text-destructive" : undefined}>Due {formatDisplayDate(task.dueAt.slice(0, 10))}</span> : null}
              {task.milestone ? <span>{kind === "onboarding" ? "Needed before they start" : "Needed before they are cleared"}</span> : null}
            </p>
          ) : null}
          {task.waitsFor.length ? <p className="text-xs text-muted-foreground">Waiting for: {task.waitsFor.join(", ")}</p> : null}
          {task.open && task.live?.state === "UNSETTLED" ? <p className="text-xs text-muted-foreground">{task.live.reasons.join(" ")}</p> : null}
          {task.open && task.live?.state === "SETTLED" && !task.awaitingCheck ? <p className="text-xs text-muted-foreground">Already in place. This closes by itself within 15 minutes.</p> : null}
          {!task.open && task.live?.state === "UNSETTLED" && !task.waivedReason ? <p className="text-xs text-warning-ink">Not in place now: {task.live.reasons.join(" ")}</p> : null}
          {task.deferred ? <p className="text-xs text-muted-foreground">Put off until {formatDisplayDate(task.deferred.until)}: {task.deferred.reason}</p> : null}
          {task.waivedReason ? <p className="text-xs text-muted-foreground">Reason: {task.waivedReason}</p> : null}
          {task.notes ? <p className="text-xs text-muted-foreground">{task.notes}</p> : null}
          {task.settledBySystem ? <p className="text-xs text-muted-foreground">Done on its own page.</p> : null}
          <WhoDidWhat steps={task.steps} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {task.open && task.action ? <Button nativeButton={false} size="sm" variant="outline" render={<Link href={task.action.href} />}>{task.action.label}</Button> : null}
          {task.canCheck ? (
            <>
              <Button type="button" size="sm" disabled={change.pending} onClick={() => change.run(() => changeLifecycleTask(kind, { do: "check", taskId: task.id, accept: true, note: "" }))}>Confirm it is done</Button>
              <Button type="button" size="sm" variant="ghost" disabled={change.pending} onClick={() => open("return")}>Send back</Button>
            </>
          ) : null}
          {canFinish && task.code === "FINAL_PAY_CHECK" ? <Input aria-label="Final pay note" placeholder="Final pay confirmation note" className="h-8 w-56" value={payNote} onChange={(e) => setPayNote(e.target.value)} /> : null}
          {canFinish ? <Button type="button" size="sm" variant="ghost" disabled={change.pending} onClick={() => change.run(done)}>{closesLogin ? "Close their login" : "Mark done"}</Button> : null}
          {task.status === "BLOCKED" || task.deferred ? <Button type="button" size="sm" variant="ghost" disabled={change.pending} onClick={() => change.run(() => changeLifecycleTask(kind, { do: "resume", taskId: task.id }))}>{task.status === "BLOCKED" ? "Unblock" : "Needed now"}</Button> : null}
          {task.open || task.canReopen || canDelete ? (
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button type="button" size="icon-sm" variant="ghost" aria-label={`More for ${task.label}`} disabled={change.pending}><MoreHorizontal /></Button>} />
              <DropdownMenuContent align="end" className="w-56">
                {task.editFields ? <DropdownMenuItem onClick={startEdit}>Edit task</DropdownMenuItem> : null}
                {task.open ? (
                  <>
                    <DropdownMenuItem onClick={() => change.run(form(assignEmployeeLifecycleTask, { assigneeUserId: "me" }))}>Assign to me</DropdownMenuItem>
                    {task.ownerName && task.assigneeName ? <DropdownMenuItem onClick={() => change.run(form(assignEmployeeLifecycleTask, { assigneeUserId: "clear" }))}>Give back to {task.ownerName === "The employee" ? "the employee" : task.ownerName}</DropdownMenuItem> : null}
                    <DropdownMenuItem onClick={() => open("due")}>Change due date</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => open("defer")}>Put off</DropdownMenuItem>
                    {task.status !== "BLOCKED" && !task.awaitingCheck ? <DropdownMenuItem onClick={() => open("block")}>Mark blocked</DropdownMenuItem> : null}
                    {task.canWaive ? <DropdownMenuItem onClick={() => open("waive")}>Waive</DropdownMenuItem> : null}
                  </>
                ) : task.canReopen ? <DropdownMenuItem onClick={() => open("reopen")}>Reopen</DropdownMenuItem> : null}
                {canDelete ? <DropdownMenuItem variant="destructive" onClick={() => void remove()}>Delete task</DropdownMenuItem> : null}
                {task.fixedReason && task.open ? <p className="px-2 py-1.5 text-xs text-muted-foreground" data-testid="lifecycle-task-fixed">{task.fixedReason}</p> : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      </div>
      {!ask ? error : null}
      <Dialog open={ask != null} onOpenChange={(next) => { if (!next && !change.pending) setAsk(null); }}>
        {asking ? (
          <DialogContent>
            <DialogHeader><DialogTitle>{asking.title}</DialogTitle><DialogDescription>{task.label}. {asking.text}</DialogDescription></DialogHeader>
            {asking.date ? <div><FieldLabel htmlFor={`${task.id}-date`}>{asking.date}</FieldLabel><Input id={`${task.id}-date`} type="date" className="mt-1.5" value={date} onChange={(e) => setDate(e.target.value)} /></div> : null}
            {asking.reason ? <div><FieldLabel htmlFor={`${task.id}-reason`}>{asking.reason}</FieldLabel><Textarea id={`${task.id}-reason`} className="mt-1.5" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></div> : null}
            {error}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={change.pending} onClick={() => setAsk(null)}>Cancel</Button>
              <Button type="button" disabled={change.pending || (asking.reason != null && reason.trim().length < 5) || (ask === "defer" && !date)} onClick={send}>{change.pending ? "Saving…" : asking.button}</Button>
            </DialogFooter>
          </DialogContent>
        ) : null}
      </Dialog>
      <Dialog open={editing} onOpenChange={(next) => { if (!change.pending) setEditing(next); }}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader><DialogTitle>Edit task</DialogTitle><DialogDescription>Only for this case. The earlier version is kept in the audit log.</DialogDescription></DialogHeader>
          <LifecycleTaskFields kind={kind} task={draft} others={[]} owners={owners} onCase onChange={setDraft} />
          {change.error ? <p role="alert" className="text-sm text-destructive">{change.error}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={change.pending} onClick={() => setEditing(false)}>Cancel</Button>
            <Button type="button" disabled={change.pending || draft.label.trim().length < 3} onClick={() => change.run(() => editLifecycleTask(kind, task.id, draft), () => setEditing(false))}>{change.pending ? "Saving…" : "Save task"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirmDialog}
    </li>
  );
}

export function LifecycleTaskList({ view, employeeId, owners }: { view: LifecycleCaseView; employeeId: string; owners: OwnerOptions }) {
  const change = useChange();
  const dates = useChange();
  const [adding, setAdding] = useState(false);
  const [task, setTask] = useState(() => emptyTask("new"));
  const [date, setDate] = useState(view.date ?? "");
  const dateLabel = view.kind === "onboarding" ? "Start date" : "Last working day";
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <FieldLabel htmlFor={`${view.id}-date`}>{dateLabel}</FieldLabel>
          <div className="mt-1.5 flex items-center gap-2">
            <Input id={`${view.id}-date`} type="date" className="h-8 w-40" value={date} onChange={(e) => setDate(e.target.value)} />
            {date && date !== view.date ? <Button type="button" size="sm" variant="outline" disabled={dates.pending} onClick={() => dates.run(() => changeLifecycleDate(view.kind, view.id, date))}>{dates.pending ? "Saving…" : "Save date"}</Button> : null}
          </div>
          {dates.error ? <p role="alert" className="mt-1 text-sm text-destructive">{dates.error}</p> : null}
        </div>
        <Button type="button" size="sm" variant="outline" onClick={() => { change.clear(); setTask(emptyTask("new")); setAdding(true); }}>Add a task</Button>
      </div>
      <ul className="mt-2 divide-y divide-border">{view.tasks.map((t) => <TaskItem key={t.id} kind={view.kind} employeeId={employeeId} task={t} owners={owners} />)}</ul>
      <Dialog open={adding} onOpenChange={(next) => { if (!change.pending) setAdding(next); }}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader><DialogTitle>Add a task</DialogTitle><DialogDescription>Only for this case. To use it every time, add it to the template.</DialogDescription></DialogHeader>
          <LifecycleTaskFields kind={view.kind} task={task} others={[]} owners={owners} onCase onChange={setTask} />
          {change.error ? <p role="alert" className="text-sm text-destructive">{change.error}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={change.pending} onClick={() => setAdding(false)}>Cancel</Button>
            <Button type="button" disabled={change.pending || task.label.trim().length < 3} onClick={() => change.run(() => addLifecycleTask(view.kind, view.id, task), () => setAdding(false))}>{change.pending ? "Adding…" : "Add task"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
