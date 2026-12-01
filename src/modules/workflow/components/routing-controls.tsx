"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Drawer } from "@/src/components/app/overlays/drawer";
import { useConfirmSubmit } from "@/src/components/app/overlays/confirm-dialog";
import {
  createApproverOverride,
  createWorkflowDelegation,
  revokeApproverOverride,
  revokeWorkflowDelegation,
  saveWorkflowEngineSettings,
  type RoutingFormState,
} from "@/src/modules/workflow/actions/manage-workflow-routing";
import type { WorkflowEngineSettings } from "@/src/modules/workflow/lib/workflow-engine-settings";

const idle: RoutingFormState = { status: "idle", message: "" };

export type PersonOption = { id: string; label: string };

function useResult(state: RoutingFormState, onSuccess?: () => void) {
  const router = useRouter();
  useEffect(() => {
    if (state.status === "error") toast.error(state.message);
    if (state.status === "success") {
      toast.success(state.message);
      onSuccess?.();
      router.refresh();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
}

const selectClass =
  "mt-1.5 h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm text-foreground";

function Field({ id, label, children, hint }: { id: string; label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function EngineSettingsForm({
  settings,
  canEdit,
}: {
  settings: WorkflowEngineSettings;
  canEdit: boolean;
}) {
  const [state, action, pending] = useActionState(saveWorkflowEngineSettings, idle);
  const [mode, setMode] = useState(settings.leaveMode);
  const confirmSubmit = useConfirmSubmit();
  useResult(state);

  return (
    <form
      action={action}
      className="space-y-4"
      onSubmit={confirmSubmit.handler(() =>
        mode !== settings.leaveMode
          ? {
              title:
                mode === "AUTHORITATIVE"
                  ? "Let the workflow engine route new leave?"
                  : "Return leave routing to the current rules?",
              description:
                mode === "AUTHORITATIVE"
                  ? "New leave requests will follow the engine's route: person overrides, delegations and alternates, then department head and HR when no one on the reporting line can approve. Requests already in progress keep their route."
                  : "New leave requests will follow the current leave routing again. The engine keeps running in shadow.",
              confirmLabel: "Switch",
            }
          : null,
      )}
    >
      <fieldset disabled={!canEdit || pending} className="space-y-3">
        <legend className="text-sm font-medium">Who routes new leave requests</legend>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="radio"
            name="leaveMode"
            value="SHADOW"
            checked={mode === "SHADOW"}
            onChange={() => setMode("SHADOW")}
            className="mt-1"
          />
          <span>
            <span className="font-medium">Current leave routing (engine in shadow)</span>
            <span className="block text-xs text-muted-foreground">
              Default. The engine works out its own route beside each request and records whether it agrees.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="radio"
            name="leaveMode"
            value="AUTHORITATIVE"
            checked={mode === "AUTHORITATIVE"}
            onChange={() => setMode("AUTHORITATIVE")}
            className="mt-1"
          />
          <span>
            <span className="font-medium">Workflow engine</span>
            <span className="block text-xs text-muted-foreground">
              Turn on only after the agreement report shows no unexplained differences.
            </span>
          </span>
        </label>
      </fieldset>

      <fieldset disabled={!canEdit || pending} className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-medium">Reminders, then escalation (engine-routed requests)</legend>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="remindersEnabled" defaultChecked={settings.remindersEnabled} />
          Send reminders
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="escalationEnabled" defaultChecked={settings.escalationEnabled} />
          Escalate when no response
        </label>
        <Field id="reminderAfterHours" label="Remind after (hours)">
          <Input id="reminderAfterHours" name="reminderAfterHours" type="number" min={1} defaultValue={settings.reminderAfterHours} className="mt-1.5" />
        </Field>
        <Field id="escalateAfterHours" label="Escalate after (hours)">
          <Input id="escalateAfterHours" name="escalateAfterHours" type="number" min={1} defaultValue={settings.escalateAfterHours} className="mt-1.5" />
        </Field>
      </fieldset>

      {canEdit ? (
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
          <p className="text-xs text-muted-foreground">Needs a recent two-step verification. Recorded in the audit log.</p>
        </div>
      ) : null}
      {confirmSubmit.dialog}
    </form>
  );
}

export function AddDelegationDrawer({
  people,
  canChooseFrom,
  currentUserId,
}: {
  people: PersonOption[];
  canChooseFrom: boolean;
  currentUserId: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(createWorkflowDelegation, idle);
  const [kind, setKind] = useState("DELEGATION");
  useResult(state, () => setOpen(false));

  return (
    <Drawer
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" size="sm" variant="outline">
          <Plus />
          {canChooseFrom ? "Add delegation" : "Delegate my approvals"}
        </Button>
      }
      title="Delegation or alternate"
      description="A delegation hands approvals to someone else between two dates. An alternate steps in only while the approver is away."
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" form="delegation-form" disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </>
      }
    >
      <form id="delegation-form" action={action} className="space-y-4">
        <Field id="delegationKind" label="Type">
          <select id="delegationKind" name="kind" className={selectClass} value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="DELEGATION">Delegation (dated)</option>
            <option value="ALTERNATE">Alternate (while away)</option>
          </select>
        </Field>
        {canChooseFrom ? (
          <Field id="fromUserId" label="Approver">
            <select id="fromUserId" name="fromUserId" className={selectClass} defaultValue={currentUserId} required>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <Field id="toUserId" label={kind === "ALTERNATE" ? "Alternate" : "Delegate"}>
          <select id="toUserId" name="toUserId" className={selectClass} required defaultValue="">
            <option value="" disabled>
              Choose a person
            </option>
            {people
              .filter((p) => canChooseFrom || p.id !== currentUserId)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
          </select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="startsOn" label="From">
            <Input id="startsOn" name="startsOn" type="date" required className="mt-1.5" />
          </Field>
          <Field id="endsOn" label="To" hint={kind === "ALTERNATE" ? "Optional for alternates." : undefined}>
            <Input id="endsOn" name="endsOn" type="date" required={kind === "DELEGATION"} className="mt-1.5" />
          </Field>
        </div>
        <Field id="delegationReason" label="Reason (optional)">
          <Textarea id="delegationReason" name="reason" rows={2} className="mt-1.5" />
        </Field>
      </form>
    </Drawer>
  );
}

export function AddOverrideDrawer({
  employees,
  people,
}: {
  employees: PersonOption[];
  people: PersonOption[];
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(createApproverOverride, idle);
  useResult(state, () => setOpen(false));

  return (
    <Drawer
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" size="sm" variant="outline">
          <Plus />
          Add override
        </Button>
      }
      title="Person approver override"
      description="This person approves the employee's leave instead of the reporting line, between the dates. Recorded in the audit log."
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" form="override-form" disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </>
      }
    >
      <form id="override-form" action={action} className="space-y-4">
        <Field id="subjectEmployeeId" label="Employee">
          <select id="subjectEmployeeId" name="subjectEmployeeId" className={selectClass} required defaultValue="">
            <option value="" disabled>
              Choose an employee
            </option>
            {employees.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>
        <Field id="approverUserId" label="Approver">
          <select id="approverUserId" name="approverUserId" className={selectClass} required defaultValue="">
            <option value="" disabled>
              Choose a person
            </option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="effectiveFrom" label="From">
            <Input id="effectiveFrom" name="effectiveFrom" type="date" required className="mt-1.5" />
          </Field>
          <Field id="effectiveTo" label="To (optional)">
            <Input id="effectiveTo" name="effectiveTo" type="date" className="mt-1.5" />
          </Field>
        </div>
        <Field id="overrideReason" label="Reason">
          <Textarea id="overrideReason" name="reason" rows={2} required minLength={10} className="mt-1.5" />
        </Field>
      </form>
    </Drawer>
  );
}

export function RevokeButton({ id, kind, label }: { id: string; kind: "delegation" | "override"; label: string }) {
  const [state, action, pending] = useActionState(
    kind === "delegation" ? revokeWorkflowDelegation : revokeApproverOverride,
    idle,
  );
  const confirmSubmit = useConfirmSubmit();
  useResult(state);
  return (
    <form
      action={action}
      onSubmit={confirmSubmit.handler({
        title: `End this ${kind === "delegation" ? "delegation" : "override"}?`,
        description: label,
        confirmLabel: "End it",
        tone: "destructive",
      })}
    >
      <input type="hidden" name="id" value={id} />
      <Button type="submit" size="sm" variant="ghost" disabled={pending}>
        End
      </Button>
      {confirmSubmit.dialog}
    </form>
  );
}
