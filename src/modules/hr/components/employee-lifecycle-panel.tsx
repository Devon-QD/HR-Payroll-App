"use client";

import { humanizeEnum } from "@/src/lib/format";
import Link from "next/link";
import { useActionState, useEffect } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  cancelEmployeeOffboarding,
  cancelEmployeeOnboarding,
  startEmployeeOffboarding,
  startEmployeeOnboarding,
  type LifecycleActionState,
} from "@/src/modules/hr/actions/manage-employee-lifecycle";
import { LifecycleTaskList } from "@/src/modules/hr/components/lifecycle-task-list";
import type {
  LifecycleCaseView,
  OwnerOptions,
} from "@/src/modules/hr/data/get-lifecycle-case-views";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";

const idle: LifecycleActionState = { status: "idle", message: "" };

const OFFBOARDING_REASONS = [
  { value: "RESIGNATION", label: "Resignation" },
  { value: "RETIREMENT", label: "Retirement" },
  { value: "END_OF_CONTRACT", label: "End of contract" },
  { value: "TERMINATION", label: "Termination" },
  { value: "REDUNDANCY", label: "Redundancy" },
  { value: "TRANSFER", label: "Transfer" },
  { value: "OTHER", label: "Other" },
] as const;

export function EmployeeLifecyclePanel({
  employeeId,
  cases,
  templates,
  owners,
  openCustodyCount = 0,
  defaultStartDate = null,
  startDateFromContract = false,
}: {
  employeeId: string;
  /** Their open onboarding and exit cases. */
  cases: LifecycleCaseView[];
  templates: { id: string; kind: LifecycleCaseView["kind"]; name: string }[];
  owners: OwnerOptions;
  /** Equipment still held. Starting an exit then needs a reason. */
  openCustodyCount?: number;
  /** Prefills onboarding start — contract start SoT, else hire date. */
  defaultStartDate?: string | null;
  startDateFromContract?: boolean;
}) {
  const [startOnState, startOnAction, startOnPending] = useActionState(
    startEmployeeOnboarding,
    idle,
  );
  const [startOffState, startOffAction, startOffPending] = useActionState(
    startEmployeeOffboarding,
    idle,
  );
  const [cancelOnState, cancelOnAction, cancelOnPending] = useActionState(
    cancelEmployeeOnboarding,
    idle,
  );
  const [cancelOffState, cancelOffAction, cancelOffPending] = useActionState(
    cancelEmployeeOffboarding,
    idle,
  );

  useEffect(() => {
    for (const state of [
      startOnState,
      startOffState,
      cancelOnState,
      cancelOffState,
    ]) {
      if (state.status === "success") toast.success(state.message);
      if (state.status === "error" && state.message) toast.error(state.message);
    }
  }, [
    startOnState,
    startOffState,
    cancelOnState,
    cancelOffState,
  ]);

  const openOnboarding = cases.find((row) => row.kind === "onboarding");
  const openOffboarding = cases.find((row) => row.kind === "offboarding");
  const templatePicker = (kind: LifecycleCaseView["kind"]) => (
    <label className="space-y-1 text-xs">
      <span className="block text-muted-foreground">Template</span>
      <select
        name="templateId"
        defaultValue=""
        className="flex h-8 rounded-md border border-input bg-transparent px-2 text-sm"
      >
        <option value="">The one that matches</option>
        {templates
          .filter((row) => row.kind === kind)
          .map((row) => (
            <option key={row.id} value={row.id}>
              {row.name}
            </option>
          ))}
      </select>
    </label>
  );

  return (
    <section
      id="lifecycle"
      className="scroll-mt-24 space-y-4 border-y border-border py-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[0.9375rem] font-semibold text-heading">
          Hire / exit lifecycle
        </h2>
        <Button
          nativeButton={false}
          size="sm"
          variant="ghost"
          render={<Link href="/people/lifecycle" />}
        >
          Org queue
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        {!openOnboarding ? (
          <form action={startOnAction} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="employeeId" value={employeeId} />
            <label className="space-y-1 text-xs">
              <span className="block text-muted-foreground">
                Start date
                {startDateFromContract ? " (from contract)" : ""}
              </span>
              <Input
                type="date"
                name="proposedStartDate"
                defaultValue={defaultStartDate ?? undefined}
                className="h-8 w-40"
              />
            </label>
            {templatePicker("onboarding")}
            <Button type="submit" variant="outline" disabled={startOnPending}>
              {startOnPending ? "Opening…" : "Start onboarding"}
            </Button>
          </form>
        ) : null}
        {!openOffboarding ? (
          <form
            id="offboarding"
            action={startOffAction}
            className="scroll-mt-24 flex flex-wrap items-end gap-2"
          >
            <input type="hidden" name="employeeId" value={employeeId} />
            <label className="space-y-1 text-xs">
              <span className="block text-muted-foreground">Reason</span>
              <select
                name="reasonCode"
                defaultValue="RESIGNATION"
                className="flex h-8 rounded-md border border-input bg-transparent px-2 text-sm"
              >
                {OFFBOARDING_REASONS.map((reason) => (
                  <option key={reason.value} value={reason.value}>
                    {reason.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs">
              <span className="block text-muted-foreground">Last working day</span>
              <Input type="date" name="lastWorkingDate" className="h-8 w-40" />
            </label>
            {templatePicker("offboarding")}
            {openCustodyCount > 0 ? (
              <label className="space-y-1 text-xs">
                <span className="block text-muted-foreground">
                  Why start while they still hold equipment
                </span>
                <Input
                  name="assetExceptionReason"
                  className="h-8 w-64"
                  required
                />
              </label>
            ) : null}
            <Button type="submit" variant="outline" disabled={startOffPending}>
              {startOffPending ? "Opening…" : "Start offboarding"}
            </Button>
          </form>
        ) : null}
      </div>

      {cases.map((row) => {
        const joining = row.kind === "onboarding";
        const word = joining ? "onboarding" : "offboarding";
        const pending = joining ? cancelOnPending : cancelOffPending;
        return (
          <div key={row.id} id={word} className="scroll-mt-24 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium">
                  {[
                    joining ? "Onboarding" : "Offboarding",
                    row.caseNumber,
                    humanizeEnum(row.status),
                    row.type ? humanizeEnum(row.type) : null,
                    `${row.progressPercent}%`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {row.templateLabel ? (
                  <p className="text-xs text-muted-foreground">
                    From {row.templateLabel}
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <form action={joining ? cancelOnAction : cancelOffAction}>
                  <input type="hidden" name="employeeId" value={employeeId} />
                  <input type="hidden" name="caseId" value={row.id} />
                  <Button
                    type="submit"
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                  >
                    {pending ? "Cancelling…" : `Cancel ${word}`}
                  </Button>
                </form>
                <RemoveRecordButton
                  kind={
                    joining ? "employeeOnboardingCase" : "employeeOffboardingCase"
                  }
                  id={row.id}
                  name={`${word} checklist`}
                />
              </div>
            </div>
            {!joining && openCustodyCount > 0 ? (
              <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                {openCustodyCount} open{" "}
                {openCustodyCount === 1 ? "asset" : "assets"} still assigned.
                Return or transfer them before completing Return assets.{" "}
                <Link
                  href={`/people/employees/${employeeId}/assets`}
                  className="font-medium underline underline-offset-2"
                >
                  Open employee assets
                </Link>
              </p>
            ) : null}
            <LifecycleTaskList
              key={row.date ?? "none"}
              view={row}
              employeeId={employeeId}
              owners={owners}
            />
          </div>
        );
      })}
    </section>
  );
}
