"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirmSubmit } from "@/src/components/app/overlays/confirm-dialog";
import {
  revokeApproverOverride,
  saveWorkflowEngineSettings,
  type RoutingFormState,
} from "@/src/modules/workflow/actions/manage-workflow-routing";
import type { WorkflowEngineSettings } from "@/src/modules/workflow/lib/workflow-engine-settings";
import { afterChecks, useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const idle: RoutingFormState = { status: "idle", message: "" };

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
  const [state, action, pending] = useKeepValuesFormAction(saveWorkflowEngineSettings, idle, { resetOnSuccess: true });
  const [mode, setMode] = useState(settings.leaveMode);
  const confirmSubmit = useConfirmSubmit();
  useResult(state);

  return (
    <form
      
      className="space-y-4"
      onSubmit={afterChecks(confirmSubmit.handler(() =>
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
      ), action)}
    >
      {settings.leaveMode === "GOVERNANCE" ? (
        <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
          New leave requests use the workflows in Governance. Change that in Governance, Approval policy. The reminders
          below are for requests that started before the switch.
        </p>
      ) : (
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
      )}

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

/** Ends a person approver override (no longer created; kept so old ones can be cleared). */
export function RevokeButton({ id, label }: { id: string; label: string }) {
  const [state, action, pending] = useKeepValuesFormAction(revokeApproverOverride, idle, { resetOnSuccess: true });
  const confirmSubmit = useConfirmSubmit();
  useResult(state);
  return (
    <form
      
      onSubmit={afterChecks(confirmSubmit.handler({
        title: "End this override?",
        description: label,
        confirmLabel: "End it",
        tone: "destructive",
      }), action)}
    >
      <input type="hidden" name="id" value={id} />
      <Button type="submit" size="sm" variant="ghost" disabled={pending}>
        End
      </Button>
      {confirmSubmit.dialog}
    </form>
  );
}
