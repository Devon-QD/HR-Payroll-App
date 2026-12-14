"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Save, Workflow } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { SectionHeading } from "@/src/components/ui/section-heading";
import {
  saveLeaveForfeitureSettings,
  type LeaveForfeitureFormState,
} from "@/src/modules/hr/actions/save-leave-forfeiture-settings";
import {
  saveLeaveWorkflowSettings,
  type LeaveWorkflowFormState,
} from "@/src/modules/hr/actions/save-leave-workflow-settings";
import type { LeaveWorkflowSettingsPageData } from "@/src/modules/hr/data/get-leave-workflow-settings-page";
import {
  LEAVE_WORKFLOW_MODES,
  leaveWorkflowModeLabel,
  leaveWorkflowRequiresFinalApprover,
  type LeaveWorkflowMode,
} from "@/src/modules/hr/lib/leave-workflow-settings";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

type FormState = LeaveForfeitureFormState | LeaveWorkflowFormState;
const idle: FormState = { status: "idle", message: "" };

function useResult(state: FormState) {
  const router = useRouter();
  useEffect(() => {
    if (state.status === "error") toast.error(state.message);
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    }
  }, [state, router]);
}

/** The route each kind of leave takes. It is changed in Approval routes (or Workflow Studio), never here. */
function LeaveRoutes({ data }: { data: LeaveWorkflowSettingsPageData }) {
  return (
    <section aria-labelledby="leave-routes-heading" className="space-y-3" data-testid="leave-routes">
      <SectionHeading id="leave-routes-heading">Who approves leave</SectionHeading>
      {data.decidedInStudio ? (
        <p className="rounded-xl border border-info/40 bg-info-bg p-3 text-sm">
          New leave follows the published workflows in{" "}
          <Link href="/governance/studio" className="font-medium underline underline-offset-2">
            Workflow Studio
          </Link>
          . The routes below only apply to requests that started on them.
        </p>
      ) : null}
      <ul className="divide-y divide-border rounded-xl border border-border bg-card">
        {data.routes.map((route) => (
          <li key={route.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-heading">{route.name}</p>
              <p className="text-sm text-muted-foreground">{route.steps.join(", then ") || "No steps"}</p>
            </div>
            <Button nativeButton={false} size="sm" variant="outline" render={<Link href={route.href} />}>
              {data.decidedInStudio ? "View" : "Change"}
              <span className="sr-only"> the {route.name.toLowerCase()} route</span>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ForfeitureAlerts({ data }: { data: LeaveWorkflowSettingsPageData }) {
  const [state, action, pending] = useKeepValuesFormAction(saveLeaveForfeitureSettings, idle);
  useResult(state);
  return (
    <form onSubmit={action} className="space-y-6" data-testid="leave-forfeiture-form">
      <section className="space-y-4">
        <SectionHeading>Vacation use-or-lose alerts</SectionHeading>
        <p className="text-sm text-muted-foreground">
          When a contract ends within 30 days and vacation balance remains,
          notify these people. Unused vacation does not roll to a new
          contract.
        </p>

        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            name="notifyEmployee"
            defaultChecked={data.forfeitureSettings.notifyEmployee}
            className="mt-1 size-4"
          />
          <span className="text-sm font-medium">Notify the employee</span>
        </label>

        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            name="notifySupervisor"
            defaultChecked={data.forfeitureSettings.notifySupervisor}
            className="mt-1 size-4"
          />
          <span className="text-sm font-medium">
            Notify the reporting supervisor
          </span>
        </label>

        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            name="notifyLeaveManagers"
            defaultChecked={data.forfeitureSettings.notifyLeaveManagers}
            className="mt-1 size-4"
          />
          <span>
            <span className="block text-sm font-medium">
              Notify leave managers
            </span>
            <span className="mt-1 block text-xs text-muted-foreground">
              Users with the leave.manage permission.
            </span>
          </span>
        </label>

        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            name="sendEmailAlerts"
            defaultChecked={data.forfeitureSettings.sendEmailAlerts}
            className="mt-1 size-4"
          />
          <span>
            <span className="block text-sm font-medium">
              Also send email alerts
            </span>
            <span className="mt-1 block text-xs text-muted-foreground">
              Queues email for recipients who have an address on file.
            </span>
          </span>
        </label>

        <div>
          <label htmlFor="notifyHrRoleCodes" className="text-sm font-medium">
            Also notify these role codes
          </label>
          <input
            id="notifyHrRoleCodes"
            name="notifyHrRoleCodes"
            defaultValue={data.forfeitureSettings.notifyHrRoleCodes.join(
              ", ",
            )}
            className="mt-2 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            placeholder="HR_OFFICER"
          />
          <p className="mt-1 text-xs text-muted-foreground">
            Comma-separated access role codes (defaults to HR_OFFICER).
          </p>
        </div>
      </section>

      <Button type="submit" disabled={pending}>
        <Save />
        {pending ? "Saving…" : "Save alerts"}
      </Button>
    </form>
  );
}

function EarlierMode({ data }: { data: LeaveWorkflowSettingsPageData }) {
  const [mode, setMode] = useState<LeaveWorkflowMode>(data.settings.mode);
  const [state, action, pending] = useKeepValuesFormAction(saveLeaveWorkflowSettings, idle);
  useResult(state);
  const needsFinal = leaveWorkflowRequiresFinalApprover(mode);
  return (
    <form onSubmit={action} className="space-y-8 pt-6">
      <section>
        <div className="mb-4 flex items-center gap-2">
          <Workflow className="size-4 text-muted-foreground" />
          <SectionHeading>Earlier approval mode</SectionHeading>
        </div>
        <p className="mb-3 text-sm text-muted-foreground">
          Kept for requests that started before each kind of leave had its
          own route. New leave does not use it.
        </p>

        <div className="space-y-3">
          {LEAVE_WORKFLOW_MODES.map((item) => (
            <label
              key={item}
              className="flex cursor-pointer items-start gap-3 rounded-lg border border-border/70 px-4 py-3 hover:bg-muted/20"
            >
              <input
                type="radio"
                name="mode"
                value={item}
                checked={mode === item}
                onChange={() => setMode(item)}
                className="mt-1"
              />
              <span>
                <span className="block text-sm font-medium">
                  {leaveWorkflowModeLabel(item)}
                </span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  {modeHelp(item)}
                </span>
              </span>
            </label>
          ))}
        </div>
      </section>

      <section>
        <SectionHeading>Final approver position</SectionHeading>
        <p className="mt-1 text-sm text-muted-foreground">
          Required for acknowledgement-then-final and final-only modes.
          Pick the General Manager (or equivalent) position.
        </p>

        <select
          name="finalApproverPositionId"
          defaultValue={data.settings.finalApproverPositionId ?? ""}
          required={needsFinal}
          className="mt-3 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
        >
          <option value="">
            {needsFinal ? "Select position…" : "None (not required)"}
          </option>
          {data.positions.map((position) => (
            <option key={position.id} value={position.id}>
              {position.title}
              {position.departmentName
                ? ` · ${position.departmentName}`
                : ""}
              {position.holderName
                ? ` · ${position.holderName}`
                : " · Vacant"}
            </option>
          ))}
        </select>
      </section>

      <section className="space-y-4">
        <SectionHeading>Acknowledgement rules</SectionHeading>

        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            name="requireAllAcksBeforeFinal"
            defaultChecked={data.settings.requireAllAcksBeforeFinal}
            className="mt-1 size-4"
          />
          <span>
            <span className="block text-sm font-medium">
              Require all acknowledgements before final approval
            </span>
            <span className="mt-1 block text-xs text-muted-foreground">
              Final approver cannot approve or reject until the reporting
              line has acknowledged.
            </span>
          </span>
        </label>

        <div>
          <label htmlFor="ackOrder" className="text-sm font-medium">
            Acknowledgement order
          </label>
          <select
            id="ackOrder"
            name="ackOrder"
            defaultValue={data.settings.ackOrder}
            className="mt-2 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="ANY">
              Any order (all required before final)
            </option>
            <option value="SEQUENTIAL">
              Sequential up the reporting line
            </option>
          </select>
        </div>
      </section>

      <Button type="submit" disabled={pending} variant="outline">
        <Save />
        {pending ? "Saving…" : "Save earlier mode"}
      </Button>
    </form>
  );
}

export function LeaveWorkflowSettingsForm({ data }: { data: LeaveWorkflowSettingsPageData }) {
  return (
    <SettingsSectionChrome
      title="Leave approval options"
      description="Who approves each kind of leave, and who is told before vacation is lost. Reminders and different approvers for some people are on the other tabs."
    >
      <LeaveRoutes data={data} />
      <ForfeitureAlerts data={data} />
      <details className="border-t border-border/70 pt-6">
        <summary className="cursor-pointer text-sm font-medium text-heading">Settings for older requests</summary>
        <EarlierMode data={data} />
      </details>
    </SettingsSectionChrome>
  );
}

function modeHelp(mode: LeaveWorkflowMode): string {
  switch (mode) {
    case "MANAGER_THEN_HR":
      return "Direct manager approves, then HR confirms.";
    case "DIRECT_MANAGER":
      return "Immediate supervisor decides; no HR confirmation step.";
    case "REPORTING_LINE_ACK_THEN_FINAL":
      return "Acknowledgements up the reporting line, then the final approver.";
    case "FINAL_ONLY":
      return "Only the configured final approver (e.g. GM) approves or rejects.";
    case "MANAGER_THEN_FINAL":
      return "Direct manager approves first, then the final approver decides.";
    default:
      return "";
  }
}
