"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FolderPlus, MessageSquarePlus, Scale } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { useToastAction } from "@/src/lib/use-toast-action";
import {
  addCaseEntry,
  appealCase,
  assignCaseHandler,
  decideCaseAppeal,
  moveCaseStage,
  notifyCaseEmployee,
  openCase,
  raiseGrievance,
  recordCaseOutcome,
  type CaseFormState,
} from "@/src/modules/cases/actions/manage-cases";
import type { StaffOption } from "@/src/modules/cases/data/get-cases";
import {
  APPEAL_RESULT_LABEL,
  CASE_OUTCOME_LABEL,
  CASE_STAGE_LABEL,
  CATEGORIES_BY_TYPE,
  OUTCOMES_BY_TYPE,
  SEVERITY_LABEL,
  warningExpiry,
  type CaseOutcome,
  type CaseStage,
  type CaseType,
} from "@/src/modules/cases/lib/case-rules";

const idle: CaseFormState = { status: "idle", message: "" };
const SELECT = "mt-1.5 h-10 w-full rounded-lg border border-input bg-card px-3 text-sm";
const LABEL = "block text-sm font-medium";
const HINT = "mt-1 block text-xs font-normal text-muted-foreground";

function useCaseAction(action: (p: CaseFormState, f: FormData) => Promise<CaseFormState>, after?: (r: CaseFormState) => void) {
  const router = useRouter();
  return useToastAction(action, idle, (result) => {
    after?.(result);
    router.refresh();
  });
}

function PersonSelect({ name, staff, label, required, exclude, hint }: { name: string; staff: StaffOption[]; label: string; required?: boolean; exclude?: string | null; hint?: string }) {
  return (
    <label className={LABEL}>
      {label}
      <select name={name} required={required} defaultValue="" className={SELECT}>
        <option value="" disabled={required}>
          {required ? "Choose a person" : "Nobody in particular"}
        </option>
        {staff
          .filter((s) => s.id !== exclude)
          .map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
              {s.department ? ` · ${s.department}` : ""}
            </option>
          ))}
      </select>
      {hint ? <span className={HINT}>{hint}</span> : null}
    </label>
  );
}

/** HR: open a disciplinary case, or record a grievance for someone. */
export function NewCaseDrawer({ staff, today, viewerEmployeeId }: { staff: StaffOption[]; today: string; viewerEmployeeId: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<CaseType>("DISCIPLINARY");
  const [run, pending] = useToastAction(openCase, idle, (result) => {
    setOpen(false);
    if (result.id) router.push(`/cases/${result.id}`);
  });
  return (
    <Drawer
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" data-testid="new-case">
          <FolderPlus />
          Open a case
        </Button>
      }
      title="Open a case"
      description="Confidential: only HR officers with case access see it. The employee sees nothing until you tell them."
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" form="new-case-form" disabled={pending} data-testid="save-case">
            {pending ? "Opening…" : "Open case"}
          </Button>
        </>
      }
    >
      <form id="new-case-form" action={run} className="space-y-4">
        <fieldset className="grid grid-cols-2 gap-2" aria-label="Case type">
          {(["DISCIPLINARY", "GRIEVANCE"] as const).map((value) => (
            <label
              key={value}
              className={`flex cursor-pointer items-center justify-center rounded-lg border px-3 py-2 text-sm font-medium ${type === value ? "border-primary bg-primary/10 text-primary" : "border-border"}`}
            >
              <input type="radio" name="type" value={value} checked={type === value} onChange={() => setType(value)} className="sr-only" />
              {value === "DISCIPLINARY" ? "Disciplinary" : "Grievance"}
            </label>
          ))}
        </fieldset>
        <PersonSelect
          name="employeeId"
          staff={staff}
          required
          exclude={viewerEmployeeId}
          label={type === "DISCIPLINARY" ? "Employee" : "Raised by"}
        />
        {type === "GRIEVANCE" ? (
          <PersonSelect name="respondentEmployeeId" staff={staff} exclude={viewerEmployeeId} label="About (optional)" hint="They never see the grievance." />
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={LABEL}>
            Category
            <select key={type} name="category" required defaultValue="" className={SELECT}>
              <option value="" disabled>
                Choose
              </option>
              {CATEGORIES_BY_TYPE[type].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          {type === "DISCIPLINARY" ? (
            <label className={LABEL}>
              How serious
              <select name="severity" required defaultValue="" className={SELECT}>
                <option value="" disabled>
                  Choose
                </option>
                {Object.entries(SEVERITY_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className={LABEL}>
              When it happened
              <Input type="date" name="incidentDate" max={today} className="mt-1.5" />
            </label>
          )}
        </div>
        {type === "DISCIPLINARY" ? (
          <label className={LABEL}>
            When it happened
            <Input type="date" name="incidentDate" max={today} className="mt-1.5" />
          </label>
        ) : null}
        <label className={LABEL}>
          Summary
          <Input name="summary" required minLength={3} maxLength={160} className="mt-1.5" placeholder="Late to site three times in December" />
        </label>
        <label className={LABEL}>
          What happened
          <Textarea name="details" required minLength={10} rows={5} className="mt-1.5" />
        </label>
      </form>
    </Drawer>
  );
}

/** Staff: raise a grievance in confidence. */
export function GrievanceDrawer({ staff, today, viewerEmployeeId, defaultOpen = false }: { staff: StaffOption[]; today: string; viewerEmployeeId: string | null; defaultOpen?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(defaultOpen);
  const [run, pending] = useToastAction(raiseGrievance, idle, (result) => {
    setOpen(false);
    if (result.id) router.push(`/cases/${result.id}`);
  });
  return (
    <Drawer
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" data-testid="raise-grievance">
          <Scale />
          Raise a grievance
        </Button>
      }
      title="Raise a grievance"
      description="Goes to HR in confidence. Your manager and anyone you name never see it. HR will reply here."
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" form="grievance-form" disabled={pending} data-testid="send-grievance">
            {pending ? "Sending…" : "Send to HR"}
          </Button>
        </>
      }
    >
      <form id="grievance-form" action={run} className="space-y-4" encType="multipart/form-data">
        <label className={LABEL}>
          What is it about
          <select name="category" required defaultValue="" className={SELECT}>
            <option value="" disabled>
              Choose
            </option>
            {CATEGORIES_BY_TYPE.GRIEVANCE.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <PersonSelect name="respondentEmployeeId" staff={staff} exclude={viewerEmployeeId} label="Is it about someone? (optional)" hint="They are not told." />
        <label className={LABEL}>
          Summary
          <Input name="summary" required minLength={3} maxLength={160} className="mt-1.5" />
        </label>
        <label className={LABEL}>
          What happened
          <Textarea name="details" required minLength={10} rows={5} className="mt-1.5" placeholder="What happened, when, and who was there." />
        </label>
        <label className={LABEL}>
          When it happened <span className="font-normal text-muted-foreground">(optional)</span>
          <Input type="date" name="incidentDate" max={today} className="mt-1.5" />
        </label>
        <label className={LABEL}>
          Supporting document <span className="font-normal text-muted-foreground">(optional)</span>
          <Input type="file" name="file" accept="application/pdf,image/*,.doc,.docx" className="mt-1.5" />
        </label>
      </form>
    </Drawer>
  );
}

/** Timeline entry: HR (note / meeting / document, optionally shared) or the employee. */
export function AddEntryForm({ caseId, role, today }: { caseId: string; role: "manager" | "employee"; today: string }) {
  const [key, setKey] = useState(0);
  const [run, pending] = useCaseAction(addCaseEntry, () => setKey((k) => k + 1));
  return (
    <form key={key} action={run} className="space-y-3" encType="multipart/form-data" data-testid="case-add-entry">
      <input type="hidden" name="caseId" value={caseId} />
      {role === "manager" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={LABEL}>
            Type
            <select name="kind" defaultValue="NOTE" className={SELECT}>
              <option value="NOTE">Note</option>
              <option value="MEETING">Meeting or interview</option>
              <option value="DOCUMENT">Document or letter</option>
            </select>
          </label>
          <label className={LABEL}>
            Date
            <Input type="date" name="occurredOn" max={today} defaultValue={today} className="mt-1.5" />
          </label>
        </div>
      ) : null}
      <label className={LABEL}>
        {role === "manager" ? "Details" : "Message to HR"}
        <Textarea name="body" rows={3} className="mt-1.5" />
      </label>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className={LABEL}>
          Attach <span className="font-normal text-muted-foreground">(optional)</span>
          <Input type="file" name="file" accept="application/pdf,image/*,.doc,.docx" className="mt-1.5" />
        </label>
        {role === "manager" ? (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="shared" className="size-4" data-testid="case-entry-shared" />
            Share with the employee
          </label>
        ) : null}
        <Button type="submit" variant="outline" disabled={pending}>
          <MessageSquarePlus />
          {pending ? "Adding…" : role === "manager" ? "Add to timeline" : "Send"}
        </Button>
      </div>
    </form>
  );
}

/** HR: move to investigation / hearing / withdrawn / closed. */
export function StageForm({ caseId, stages, notified }: { caseId: string; stages: CaseStage[]; notified: boolean }) {
  const [to, setTo] = useState<CaseStage | "">("");
  const [run, pending] = useCaseAction(moveCaseStage, () => setTo(""));
  if (!stages.length) return null;
  return (
    <form action={run} className="space-y-3" data-testid="case-stage-form">
      <input type="hidden" name="caseId" value={caseId} />
      <label className={LABEL}>
        Move to
        <select name="stage" required value={to} onChange={(e) => setTo(e.target.value as CaseStage)} className={SELECT}>
          <option value="" disabled>
            Choose a stage
          </option>
          {stages.map((s) => (
            <option key={s} value={s}>
              {CASE_STAGE_LABEL[s]}
            </option>
          ))}
        </select>
      </label>
      {to === "HEARING" ? (
        <>
          <label className={LABEL}>
            Hearing date and time
            <Input type="datetime-local" name="hearingAt" required className="mt-1.5" />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="shared" defaultChecked className="size-4" />
            {notified ? "Tell the employee the date" : "Tell the employee (they will then see what you share)"}
          </label>
        </>
      ) : null}
      {to ? (
        <label className={LABEL}>
          Note {to === "WITHDRAWN" ? "" : <span className="font-normal text-muted-foreground">(optional)</span>}
          <Textarea name="note" rows={2} required={to === "WITHDRAWN"} className="mt-1.5" />
        </label>
      ) : null}
      <Button type="submit" variant="outline" disabled={pending || !to}>
        {pending ? "Saving…" : "Move"}
      </Button>
    </form>
  );
}

/** HR: tell the employee about a disciplinary case. */
export function NotifyEmployeeForm({ caseId }: { caseId: string }) {
  const [run, pending] = useCaseAction(notifyCaseEmployee);
  return (
    <form action={run} className="space-y-3" data-testid="case-notify-form">
      <input type="hidden" name="caseId" value={caseId} />
      <label className={LABEL}>
        Message to the employee
        <Textarea
          name="message"
          required
          minLength={10}
          rows={3}
          className="mt-1.5"
          placeholder="We have received a concern about … and will be looking into it. You can bring a colleague to any meeting."
        />
        <span className={HINT}>They will see this message and anything you share from now on, not your private notes.</span>
      </label>
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? "Sending…" : "Tell the employee"}
      </Button>
    </form>
  );
}

/** HR: record the outcome. */
export function OutcomeForm({ caseId, type, today }: { caseId: string; type: CaseType; today: string }) {
  const [outcome, setOutcome] = useState<CaseOutcome | "">("");
  const [run, pending] = useCaseAction(recordCaseOutcome);
  const expiry = outcome ? warningExpiry(outcome, today) : null;
  return (
    <form action={run} className="space-y-3" data-testid="case-outcome-form">
      <input type="hidden" name="caseId" value={caseId} />
      <label className={LABEL}>
        Outcome
        <select name="outcome" required value={outcome} onChange={(e) => setOutcome(e.target.value as CaseOutcome)} className={SELECT}>
          <option value="" disabled>
            Choose the outcome
          </option>
          {OUTCOMES_BY_TYPE[type].map((o) => (
            <option key={o} value={o}>
              {CASE_OUTCOME_LABEL[o]}
            </option>
          ))}
        </select>
      </label>
      {expiry ? (
        <label className={LABEL}>
          Warning live until
          <Input key={outcome} type="date" name="warningExpiresOn" required min={today} defaultValue={expiry} className="mt-1.5" />
        </label>
      ) : null}
      <label className={LABEL}>
        Decision and reasons
        <Textarea name="note" required minLength={10} rows={4} className="mt-1.5" />
        <span className={HINT}>The employee reads this. They can appeal within 14 days.</span>
      </label>
      <Button type="submit" disabled={pending || !outcome}>
        {pending ? "Saving…" : "Record outcome"}
      </Button>
    </form>
  );
}

/** Employee (within 14 days) or HR on their behalf: appeal the outcome. */
export function AppealForm({ caseId, role }: { caseId: string; role: "manager" | "employee" }) {
  const [run, pending] = useCaseAction(appealCase);
  return (
    <form action={run} className="space-y-3" data-testid="case-appeal-form">
      <input type="hidden" name="caseId" value={caseId} />
      <label className={LABEL}>
        {role === "employee" ? "Why are you appealing?" : "Appeal reason (recorded for the employee)"}
        <Textarea name="reason" required minLength={10} rows={3} className="mt-1.5" />
      </label>
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? "Sending…" : role === "employee" ? "Appeal the decision" : "Record appeal"}
      </Button>
    </form>
  );
}

/** HR: decide the appeal (closes the case). */
export function AppealDecisionForm({ caseId, type }: { caseId: string; type: CaseType }) {
  const [result, setResult] = useState("");
  const [run, pending] = useCaseAction(decideCaseAppeal);
  return (
    <form action={run} className="space-y-3" data-testid="case-appeal-decision">
      <input type="hidden" name="caseId" value={caseId} />
      <label className={LABEL}>
        Appeal result
        <select name="result" required value={result} onChange={(e) => setResult(e.target.value)} className={SELECT}>
          <option value="" disabled>
            Choose
          </option>
          {Object.entries(APPEAL_RESULT_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {result === "VARIED" ? (
        <label className={LABEL}>
          Changed outcome
          <select name="newOutcome" required defaultValue="" className={SELECT}>
            <option value="" disabled>
              Choose
            </option>
            {OUTCOMES_BY_TYPE[type].map((o) => (
              <option key={o} value={o}>
                {CASE_OUTCOME_LABEL[o]}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className={LABEL}>
        Reasons
        <Textarea name="note" required minLength={10} rows={3} className="mt-1.5" />
      </label>
      <Button type="submit" disabled={pending || !result}>
        {pending ? "Saving…" : "Decide appeal and close"}
      </Button>
    </form>
  );
}

/** HR: change the handler. */
export function HandlerForm({ caseId, handlers, current }: { caseId: string; handlers: { id: string; name: string }[]; current: string | null }) {
  const [run, pending] = useCaseAction(assignCaseHandler);
  return (
    <form action={run} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="caseId" value={caseId} />
      <label className={`${LABEL} min-w-48 flex-1`}>
        Handled by
        <select name="handlerUserId" defaultValue={current ?? ""} className={SELECT}>
          <option value="" disabled>
            Nobody yet
          </option>
          {handlers.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name}
            </option>
          ))}
        </select>
      </label>
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        Assign
      </Button>
    </form>
  );
}
