"use client";

import { humanizeEnum } from "@/src/lib/format";
import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  cancelEmployeeOffboarding,
  cancelEmployeeOnboarding,
  startEmployeeOnboarding,
  type LifecycleActionState,
} from "@/src/modules/hr/actions/manage-employee-lifecycle";
import { OffboardingStartDialog } from "@/src/modules/hr/components/offboarding-start-dialog";
import { LifecycleTaskList } from "@/src/modules/hr/components/lifecycle-task-list";
import type {
  LifecycleCaseView,
  OwnerOptions,
} from "@/src/modules/hr/data/get-lifecycle-case-views";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";

const idle: LifecycleActionState = { status: "idle", message: "" };

export function EmployeeLifecyclePanel({
  employeeId,
  cases,
  templates,
  owners,
  defaultStartDate = null,
  startDateFromContract = false,
}: {
  employeeId: string;
  /** Their open onboarding and exit cases. */
  cases: LifecycleCaseView[];
  templates: { id: string; kind: LifecycleCaseView["kind"]; name: string }[];
  owners: OwnerOptions;
  /** Prefills onboarding start — contract start SoT, else hire date. */
  defaultStartDate?: string | null;
  startDateFromContract?: boolean;
}) {
  const [startOnState, startOnAction, startOnPending] = useActionState(
    startEmployeeOnboarding,
    idle,
  );
  const [startingExit, setStartingExit] = useState(false);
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
      cancelOnState,
      cancelOffState,
    ]) {
      if (state.status === "success") toast.success(state.message);
      if (state.status === "error" && state.message) toast.error(state.message);
    }
  }, [
    startOnState,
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
          People lifecycle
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
          <div id="offboarding" className="flex scroll-mt-24 items-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => setStartingExit(true)}
            >
              Start offboarding
            </Button>
            <OffboardingStartDialog
              employeeId={employeeId}
              open={startingExit}
              onOpenChange={setStartingExit}
              navigateOnSuccess={false}
              templates={templates.filter((row) => row.kind === "offboarding")}
            />
          </div>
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
