"use client";

import { humanizeEnum } from "@/src/lib/format";
import { useActionState, useEffect } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  cancelEmployeeOffboarding,
  cancelEmployeeOnboarding,
  type LifecycleActionState,
} from "@/src/modules/hr/actions/manage-employee-lifecycle";
import { useConfirmSubmit } from "@/src/components/app/overlays/confirm-dialog";
import { LifecycleTaskList } from "@/src/modules/hr/components/lifecycle-task-list";
import type {
  LifecycleCaseView,
  OwnerOptions,
} from "@/src/modules/hr/data/get-lifecycle-case-views";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";

const idle: LifecycleActionState = { status: "idle", message: "" };

/** Their open onboarding and leaving checklists. Starting one is in the Actions menu. */
export function EmployeeLifecyclePanel({
  employeeId,
  cases,
  owners,
}: {
  employeeId: string;
  cases: LifecycleCaseView[];
  owners: OwnerOptions;
}) {
  const [cancelOnState, cancelOnAction, cancelOnPending] = useActionState(
    cancelEmployeeOnboarding,
    idle,
  );
  const [cancelOffState, cancelOffAction, cancelOffPending] = useActionState(
    cancelEmployeeOffboarding,
    idle,
  );

  useEffect(() => {
    for (const state of [cancelOnState, cancelOffState]) {
      if (state.status === "success") toast.success(state.message);
      if (state.status === "error" && state.message) toast.error(state.message);
    }
  }, [cancelOnState, cancelOffState]);

  const confirmCancel = useConfirmSubmit();

  return (
    <>
      {confirmCancel.dialog}
      {cases.map((row) => {
        const joining = row.kind === "onboarding";
        const word = joining ? "onboarding" : "leaving";
        const pending = joining ? cancelOnPending : cancelOffPending;
        return (
          <section key={row.id} id={row.kind} className="scroll-mt-24 space-y-3 border-y border-border py-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[0.9375rem] font-semibold text-heading">
                  {joining ? "Onboarding checklist" : "Leaving checklist"}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {[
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
                <form
                  action={joining ? cancelOnAction : cancelOffAction}
                  onSubmit={confirmCancel.handler({
                    title: joining ? "Cancel this onboarding checklist?" : "Cancel this leaving process?",
                    description: `The checklist closes and its open tasks leave everyone's To do. ${joining ? "The person stays on file." : "Any final pay not yet paid is set aside, and a login already closed stays closed."} You can start a new one later.`,
                    confirmLabel: joining ? "Cancel onboarding" : "Cancel leaving process",
                    cancelLabel: "Keep it",
                    tone: "destructive",
                  })}
                >
                  <input type="hidden" name="employeeId" value={employeeId} />
                  <input type="hidden" name="caseId" value={row.id} />
                  <Button
                    type="submit"
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                  >
                    {pending ? "Cancelling…" : joining ? "Cancel onboarding" : "Cancel leaving process"}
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
          </section>
        );
      })}
    </>
  );
}
