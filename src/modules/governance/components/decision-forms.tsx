"use client";

import { useEffect, useState } from "react";
import { Check, Undo2, UserCog, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { assignGovernedTask, decideGovernedTask, type DecisionState } from "@/src/modules/governance/actions/decide";
import type { GovernedRequest } from "@/src/modules/governance/data/my-tasks";
import { ACTION_LABEL, type StageAction } from "@/src/modules/governance/lib/model";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

/** How a decision reads after someone's name: "Morgan Chen, approved". */
function decidedWord(decision: FormDataEntryValue | null, action: string): string {
  if (decision === "REJECT") return "rejected";
  if (decision === "RETURN") return "sent back for correction";
  if (decision === "SEND_BACK") return "sent back to an earlier stage";
  return action === "APPROVE" ? "approved" : "signed";
}

const idle: DecisionState = { status: "idle", message: "" };

/** Sign, reject or return the stage waiting on the viewer. */
export function DecisionForm({
  act,
  onDecided,
}: {
  act: NonNullable<GovernedRequest["act"]>;
  /** Called once the decision is saved, with how it went (Home's side panel moves on then). */
  onDecided?: (word: string) => void;
}) {
  const [comment, setComment] = useState("");
  const [state, run, pending] = useKeepValuesFormAction(async (previous: DecisionState, form: FormData) => {
    const result = await decideGovernedTask(previous, form);
    // The form goes away with the refreshed page, so the message is shown here.
    if (result.status === "success") {
      toast.success(result.message);
      onDecided?.(decidedWord(form.get("decision"), act.action));
    }
    return result;
  }, idle, { resetOnSuccess: true });
  const [backTo, setBackTo] = useState(act.sendBackTo[0]?.key ?? "");
  const reason = comment.trim().length >= 3;
  const hints = [
    act.needsNote ? "Needed to finish this stage." : null,
    act.canReturn ? `Needed if you ${new Intl.ListFormat("en-GB", { type: "disjunction" }).format([...(act.canReject ? ["reject"] : []), "return", ...(act.sendBackTo.length ? ["send back"] : [])])} the request.` : null,
    act.privateNotes ? (act.own ? "Only the officers read it." : "Only the officers read it, unless you reject or return the request.") : act.own ? null : "The employee sees it.",
  ].filter(Boolean);
  return (
    <form onSubmit={run} className="space-y-3" data-testid="governed-decision">
      <input type="hidden" name="taskId" value={act.taskId} />
      {act.onBehalfOfName ? (
        <p className="rounded-lg border border-info/40 bg-info-bg p-3 text-sm">
          You are signing for {act.onBehalfOfName}
          {act.authorityReference ? ` under ${act.authorityReference}` : ""}. Your own name and position go on the record.
        </p>
      ) : null}
      <div>
        <label htmlFor="governed-comment" className="text-sm font-medium">{act.own ? "Your answer" : "Comment"}</label>
        <Textarea id="governed-comment" name="comment" rows={3} maxLength={2000} className="mt-1.5" value={comment} onChange={(e) => setComment(e.target.value)} aria-describedby="governed-comment-hint" />
        <p id="governed-comment-hint" className="mt-1 text-xs text-muted-foreground">{hints.join(" ")}</p>
      </div>
      {act.needsDocument ? <p className="text-xs text-muted-foreground">A supporting document has to be on the request before this stage can be finished.</p> : null}
      {act.sendBackTo.length > 1 ? (
        <div>
          <label htmlFor="governed-back" className="text-sm font-medium">Send back to</label>
          <select id="governed-back" className="mt-1.5 w-full" value={backTo} onChange={(e) => setBackTo(e.target.value)}>{act.sendBackTo.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}</select>
        </div>
      ) : null}
      <input type="hidden" name="toStageKey" value={backTo} />
      {state.status === "error" ? <p role="alert" className="text-sm text-destructive">{state.message}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="decision" value="COMPLETE" data-option="1" disabled={pending || (act.needsNote && !reason)}><Check />{ACTION_LABEL[act.action as StageAction] ?? "Complete"}</Button>
        {act.canReject ? <Button type="submit" name="decision" value="REJECT" data-option="2" variant="destructive" disabled={pending || !reason}><X />Reject</Button> : null}
        {act.canReturn ? <Button type="submit" name="decision" value="RETURN" data-option={act.canReject ? "3" : "2"} variant="outline" disabled={pending || !reason}><Undo2 />Return for correction</Button> : null}
        {act.sendBackTo.length ? <Button type="submit" name="decision" value="SEND_BACK" variant="outline" disabled={pending || !reason}><Undo2 />{act.sendBackTo.length === 1 ? `Send back to ${act.sendBackTo[0]!.name}` : "Send back"}</Button> : null}
      </div>
    </form>
  );
}

/** A leave manager names the officer for one waiting or held stage. */
export function AssignByHandForm({ taskId, stageName, people }: { taskId: string; stageName: string; people: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const [state, run, pending] = useKeepValuesFormAction(async (previous: typeof idle, form: FormData) => {
    const result = await assignGovernedTask(previous, form);
    // The row leaves the queue with the refreshed page, so the message is shown here.
    if (result.status === "success") toast.success(result.message);
    return result;
  }, idle, { resetOnSuccess: true });
  const id = `assign-${taskId}`;
  return (
    <Drawer
      open={open && state.status !== "success"}
      onOpenChange={setOpen}
      trigger={<Button type="button" size="sm" variant="outline"><UserCog />Choose officer</Button>}
      title={`Choose who signs "${stageName}"`}
      description="They must be at work, able to sign in and allowed to sign this request. The reason is kept on the record."
      footer={<><Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" form={id} disabled={pending}>{pending ? "Saving…" : "Send to officer"}</Button></>}
    >
      <form id={id} onSubmit={run} className="space-y-4">
        <input type="hidden" name="taskId" value={taskId} />
        {state.status === "error" ? <p role="alert" className="text-sm text-destructive">{state.message}</p> : null}
        <div>
          <label htmlFor={`${id}-user`} className="text-sm font-medium">Officer</label>
          <select id={`${id}-user`} name="toUserId" required defaultValue="" className="mt-1.5 w-full">
            <option value="" disabled>Choose a person</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-reason`} className="text-sm font-medium">Reason</label>
          <Textarea id={`${id}-reason`} name="reason" required minLength={5} rows={3} className="mt-1.5" />
        </div>
      </form>
    </Drawer>
  );
}
