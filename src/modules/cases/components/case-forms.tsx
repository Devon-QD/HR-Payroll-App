"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FolderPlus, MessageSquarePlus, Pencil, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { useToastFormAction } from "@/src/lib/use-toast-action";
import { useUnsavedFormWarning } from "@/src/lib/use-unsaved-changes";
import {
  addCaseEntry,
  appealCase,
  assignCaseHandler,
  deleteCase,
  decideCaseAppeal,
  editCaseEntry,
  moveCaseStage,
  notifyCaseEmployee,
  openCase,
  recordCaseOutcome,
  updateCaseDetails,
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
  // Clears after a successful save (the case moves on); keeps what was typed
  // when a field is refused.
  return useToastFormAction(
    action,
    idle,
    (result) => {
      after?.(result);
      router.refresh();
    },
    { resetOnSuccess: true },
  );
}

function PersonSelect({
  name,
  staff,
  label,
  required,
  exclude,
  hint,
  defaultValue = "",
}: {
  name: string;
  staff: StaffOption[];
  label: string;
  required?: boolean;
  exclude?: string | null;
  hint?: string;
  defaultValue?: string;
}) {
  return (
    <label className={LABEL}>
      {label}
      <select name={name} required={required} defaultValue={defaultValue} className={SELECT}>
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
  const [run, pending] = useToastFormAction(openCase, idle, (result) => {
    setOpen(false);
    if (result.id) router.push(`/cases/${result.id}`);
  });
  const [formElement, setFormElement] = useState<HTMLFormElement | null>(null);
  const unsavedDialog = useUnsavedFormWarning(formElement);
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
      {unsavedDialog}
      <form ref={setFormElement} id="new-case-form" onSubmit={run} className="space-y-4">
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
          <Input name="summary" required minLength={3} maxLength={160} className="mt-1.5" placeholder="e.g. Late to site three times in December" />
        </label>
        <label className={LABEL}>
          What happened
          <Textarea name="details" required minLength={10} rows={5} className="mt-1.5" />
        </label>
      </form>
    </Drawer>
  );
}

/** Timeline entry: HR (note / meeting / document, optionally shared) or the employee. */
export function AddEntryForm({ caseId, role, today }: { caseId: string; role: "manager" | "employee"; today: string }) {
  const [key, setKey] = useState(0);
  const [run, pending] = useCaseAction(addCaseEntry, () => setKey((k) => k + 1));
  // A successful add remounts the form (new key), which starts it clean.
  const [formElement, setFormElement] = useState<HTMLFormElement | null>(null);
  const unsavedDialog = useUnsavedFormWarning(formElement);
  return (
    <form key={key} ref={setFormElement} onSubmit={run} className="space-y-3" encType="multipart/form-data" data-testid="case-add-entry">
      {unsavedDialog}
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
    <form onSubmit={run} className="space-y-3" data-testid="case-stage-form">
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
    <form onSubmit={run} className="space-y-3" data-testid="case-notify-form">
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
    <form onSubmit={run} className="space-y-3" data-testid="case-outcome-form">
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
    <form onSubmit={run} className="space-y-3" data-testid="case-appeal-form">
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
    <form onSubmit={run} className="space-y-3" data-testid="case-appeal-decision">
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
    <form onSubmit={run} className="flex flex-wrap items-end gap-2">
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

/** HR: delete a case opened in error or for testing (asks for the reason). */
export function DeleteCaseForm({ caseId, caseNumber }: { caseId: string; caseNumber: string }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [run, pending] = useToastFormAction(deleteCase, idle, () => router.push("/cases"));
  if (!asking) {
    return (
      <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => setAsking(true)} data-testid="delete-case">
        <Trash2 />
        Delete case
      </Button>
    );
  }
  return (
    <form onSubmit={run} className="space-y-2" data-testid="delete-case-form">
      <input type="hidden" name="caseId" value={caseId} />
      <label className={LABEL}>
        Why delete {caseNumber}?
        <Textarea name="reason" required minLength={3} rows={2} className="mt-1.5" placeholder="e.g. Opened for testing" />
        <span className={HINT}>It disappears for everyone, including the employee. The record is kept in the audit trail.</span>
      </label>
      <div className="flex gap-2">
        <Button type="submit" variant="destructive" size="sm" disabled={pending}>
          {pending ? "Deleting…" : "Delete case"}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setAsking(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** HR: correct the details of an open case (the change is noted on the timeline). */
export function EditCaseDrawer({
  caseId,
  type,
  staff,
  today,
  viewerEmployeeId,
  canChangePerson,
  current,
}: {
  caseId: string;
  type: CaseType;
  staff: StaffOption[];
  today: string;
  viewerEmployeeId: string | null;
  canChangePerson: boolean;
  current: {
    employeeId: string;
    employeeName: string;
    respondentEmployeeId: string | null;
    category: string;
    severity: string | null;
    summary: string;
    details: string;
    incidentDate: string | null;
  };
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [run, pending] = useToastFormAction(updateCaseDetails, idle, () => {
    setOpen(false);
    router.refresh();
  });
  const [formElement, setFormElement] = useState<HTMLFormElement | null>(null);
  const unsavedDialog = useUnsavedFormWarning(formElement);
  const categories = CATEGORIES_BY_TYPE[type];
  return (
    <Drawer
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" variant="outline" size="sm" data-testid="edit-case">
          <Pencil />
          Edit case
        </Button>
      }
      title="Edit case"
      description="Fix a mistake in the case details. The earlier details are kept on the timeline (HR only)."
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" form={`edit-case-form-${caseId}`} disabled={pending} data-testid="save-case-edit">
            {pending ? "Saving…" : "Save changes"}
          </Button>
        </>
      }
    >
      {unsavedDialog}
      <form ref={setFormElement} id={`edit-case-form-${caseId}`} onSubmit={run} className="space-y-4">
        <input type="hidden" name="caseId" value={caseId} />
        {canChangePerson ? (
          <PersonSelect
            name="employeeId"
            staff={staff}
            required
            exclude={viewerEmployeeId}
            defaultValue={current.employeeId}
            label={type === "DISCIPLINARY" ? "Employee" : "Raised by"}
          />
        ) : (
          <div className="text-sm">
            <span className="font-medium">{type === "DISCIPLINARY" ? "Employee" : "Raised by"}:</span> {current.employeeName}
            <span className={HINT}>The person can&apos;t be changed once the case has an outcome, they have been told, or it came from their own request.</span>
          </div>
        )}
        {type === "GRIEVANCE" ? (
          <PersonSelect
            name="respondentEmployeeId"
            staff={staff}
            exclude={viewerEmployeeId}
            defaultValue={current.respondentEmployeeId ?? ""}
            label="About (optional)"
            hint="They never see the grievance."
          />
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={LABEL}>
            Category
            <select name="category" required defaultValue={categories.includes(current.category) ? current.category : ""} className={SELECT}>
              <option value="" disabled>
                Choose
              </option>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          {type === "DISCIPLINARY" ? (
            <label className={LABEL}>
              How serious
              <select name="severity" required defaultValue={current.severity ?? ""} className={SELECT}>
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
          ) : null}
          <label className={LABEL}>
            When it happened
            <Input type="date" name="incidentDate" max={today} defaultValue={current.incidentDate ?? ""} className="mt-1.5" />
          </label>
        </div>
        <label className={LABEL}>
          Summary
          <Input name="summary" required minLength={3} maxLength={160} defaultValue={current.summary} className="mt-1.5" />
        </label>
        <label className={LABEL}>
          What happened
          <Textarea name="details" required minLength={10} rows={6} defaultValue={current.details} className="mt-1.5" />
        </label>
      </form>
    </Drawer>
  );
}

/** A timeline entry's text, with "Edit" for whoever may correct it. */
export function CaseEntryBody({
  caseId,
  entryId,
  body,
  canEdit,
  editedLabel,
}: {
  caseId: string;
  entryId: string;
  body: string;
  canEdit: boolean;
  /** e.g. "Edited 19 Dec 2026"; null when never edited. */
  editedLabel: string | null;
}) {
  const [editing, setEditing] = useState(false);
  const [run, pending] = useCaseAction(editCaseEntry, () => setEditing(false));
  if (editing) {
    return (
      <form onSubmit={run} className="mt-1 space-y-2" data-testid="case-entry-edit-form">
        <input type="hidden" name="caseId" value={caseId} />
        <input type="hidden" name="entryId" value={entryId} />
        <Textarea name="body" rows={3} defaultValue={body} aria-label="Entry text" autoFocus />
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </div>
      </form>
    );
  }
  return (
    <div className="mt-1 flex items-start gap-2">
      <p className="min-w-0 flex-1 whitespace-pre-line text-sm">
        {body}
        {editedLabel ? <span className="ml-1.5 text-xs text-muted-foreground">({editedLabel})</span> : null}
      </p>
      {canEdit ? (
        <Button type="button" variant="ghost" size="sm" className="h-7 shrink-0 px-2 text-xs" onClick={() => setEditing(true)} data-testid="case-entry-edit">
          <Pencil className="size-3.5" />
          Edit
        </Button>
      ) : null}
    </div>
  );
}
