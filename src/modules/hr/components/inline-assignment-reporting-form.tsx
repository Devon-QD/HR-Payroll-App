"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { FieldHint, FieldLabel } from "@/src/components/ui/field";
import {
  updateAssignmentReporting,
  type AssignmentReportingFormState,
} from "@/src/modules/hr/actions/update-assignment-reporting";

const initialState: AssignmentReportingFormState = {
  status: "idle",
  message: "",
};

type ManagerOption = {
  id: string;
  title: string;
  code: string | null;
  departmentName: string;
  holderNames: string[];
};

export function InlineAssignmentReportingForm({
  assignmentId,
  employeeName,
  reportsToPositionId,
  positionDefaultReportsToId,
  positionDefaultReportsToTitle,
  availableManagers,
}: {
  assignmentId: string;
  employeeName: string;
  reportsToPositionId: string | null;
  positionDefaultReportsToId: string | null;
  positionDefaultReportsToTitle: string | null;
  availableManagers: ManagerOption[];
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState(
    updateAssignmentReporting,
    initialState,
  );

  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    }

    if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state, router]);

  return (
    <form
      key={`${assignmentId}-${reportsToPositionId ?? "default"}`}
      action={action}
      className="space-y-3"
    >
      <input type="hidden" name="assignmentId" value={assignmentId} />

      <div>
        <FieldLabel htmlFor={`assignment-reports-to-${assignmentId}`}>
          Reports to for {employeeName}
        </FieldLabel>
        <select
          id={`assignment-reports-to-${assignmentId}`}
          name="reportsToPositionId"
          defaultValue={reportsToPositionId ?? ""}
          className="mt-2 flex h-10 w-full rounded-lg border border-input bg-card px-3 text-sm"
        >
          <option value="">
            Use position default
            {positionDefaultReportsToTitle
              ? ` (${positionDefaultReportsToTitle})`
              : positionDefaultReportsToId
                ? ""
                : " — top level"}
          </option>
          {availableManagers.map((manager) => (
            <option key={manager.id} value={manager.id}>
              {manager.title}
              {manager.code ? ` (${manager.code})` : ""}
              {" · "}
              {manager.departmentName}
              {manager.holderNames.length > 0
                ? ` · ${manager.holderNames.join(", ")}`
                : " · Vacant"}
            </option>
          ))}
        </select>
        <FieldHint>
          Sets this employee’s leave/supervisor routing and places them under
          that manager on the org chart. Other holders of the same shared
          position keep the position default unless they also have an override.
        </FieldHint>
      </div>

      {(state.status === "error") && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2.5 text-sm text-destructive"
        >
          {state.message}
        </div>
      )}

      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Saving…" : "Save employee reporting"}
      </Button>
    </form>
  );
}
