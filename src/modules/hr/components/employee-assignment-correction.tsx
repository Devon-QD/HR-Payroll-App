"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PencilLine, Undo2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Modal } from "@/src/components/app/overlays/modal";
import { RemoveInErrorDialog } from "@/src/components/app/overlays/remove-in-error-dialog";
import { FieldHint, FieldLabel } from "@/src/components/ui/field";
import { useRecordDeletionAllowed } from "@/src/core/providers/application-chrome-provider";
import {
  correctEmployeeAssignment,
  removeEmployeeAssignmentInError,
} from "@/src/modules/hr/actions/correct-employee-assignment";
import type { AssignmentCorrection } from "@/src/modules/hr/data/get-assignment-correction";
import { formatDisplayDate } from "@/src/lib/format";

const selectClass = "mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm";

/**
 * Employment card: fix a mistake in the person's position record, or remove
 * a position added in error. Planned moves still go through Change position.
 */
export function EmployeeAssignmentCorrection({
  employeeId,
  correction,
}: {
  employeeId: string;
  correction: AssignmentCorrection;
}) {
  const router = useRouter();
  const deletionAllowed = useRecordDeletionAllowed();
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const { assignment, previous, removal } = correction;
  const label = assignment.positionTitle
    ? `${assignment.positionTitle} · ${assignment.departmentName}`
    : assignment.departmentName;

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(true)}>
        <PencilLine />
        Correct {assignment.isCurrent ? "this position" : "last position"}
      </Button>
      {deletionAllowed && assignment.isCurrent ? (
        <Button type="button" size="sm" variant="ghost" onClick={() => setRemoving(true)}>
          <Undo2 />
          Remove — added in error
        </Button>
      ) : null}

      {editing ? (
        <CorrectAssignmentDialog
          employeeId={employeeId}
          correction={correction}
          onClose={() => setEditing(false)}
          onSaved={(message) => {
            toast.success(message);
            setEditing(false);
            router.refresh();
          }}
        />
      ) : null}

      <RemoveInErrorDialog
        open={removing}
        onOpenChange={setRemoving}
        title="Remove this position?"
        description={
          removal.allowed
            ? previous?.reopens
              ? `${label} is removed as if it was never added. ${previous.label} becomes their current position again.`
              : `${label} is removed as if it was never added. They will have no position until one is assigned.`
            : `${label}, since ${formatDisplayDate(assignment.startDate)}.`
        }
        blockedReasons={removal.allowed ? undefined : removal.reasons}
        blockedHint="Use Correct this position to fix the details, or Change position to move them on."
        onRemove={async (reason) => {
          const result = await removeEmployeeAssignmentInError({
            employeeId,
            assignmentId: assignment.id,
            updatedAt: assignment.updatedAt,
            reason,
          });
          if (result.ok) {
            toast.success(result.message);
            router.refresh();
          }
          return result;
        }}
      />
    </div>
  );
}

function CorrectAssignmentDialog({
  employeeId,
  correction,
  onClose,
  onSaved,
}: {
  employeeId: string;
  correction: AssignmentCorrection;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const id = useId();
  const { assignment } = correction;
  const [positionId, setPositionId] = useState(assignment.positionId ?? "");
  const [departmentId, setDepartmentId] = useState(assignment.departmentId);
  const [startDate, setStartDate] = useState(assignment.startDate);
  const [reportsTo, setReportsTo] = useState(assignment.reportsToPositionId ?? "");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save() {
    if (reason.trim().length < 3) {
      setError("Say briefly what was wrong.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await correctEmployeeAssignment({
        employeeId,
        assignmentId: assignment.id,
        updatedAt: assignment.updatedAt,
        positionId,
        departmentId,
        startDate,
        reportsToPositionId: reportsTo,
        reason,
      });
      if (result.ok) onSaved(result.message);
      else setError(result.message);
    });
  }

  return (
    <Modal
      open
      onOpenChange={(next) => {
        if (!next && !pending) onClose();
      }}
      title={assignment.isCurrent ? "Correct this position" : "Correct the last position"}
      description="Fix a mistake in how it was recorded. To move them to a new position, use Change position instead."
      footer={
        <>
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={pending} onClick={save}>
            {pending ? "Saving…" : "Save correction"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <FieldLabel htmlFor={`${id}-position`}>Position</FieldLabel>
          <select
            id={`${id}-position`}
            value={positionId}
            onChange={(event) => setPositionId(event.target.value)}
            className={selectClass}
          >
            <option value="">No position — department only</option>
            {correction.positions.map((position) => (
              <option key={position.id} value={position.id}>
                {position.label}
              </option>
            ))}
          </select>
          <FieldHint className="mt-1.5">The department comes from the position.</FieldHint>
        </div>

        {positionId ? null : (
          <div>
            <FieldLabel htmlFor={`${id}-department`}>Department</FieldLabel>
            <select
              id={`${id}-department`}
              value={departmentId}
              onChange={(event) => setDepartmentId(event.target.value)}
              className={selectClass}
            >
              {correction.departments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <FieldLabel htmlFor={`${id}-start`}>Started on</FieldLabel>
          <Input
            id={`${id}-start`}
            type="date"
            value={startDate}
            min={correction.earliestStart}
            max={assignment.endDate ?? undefined}
            onChange={(event) => setStartDate(event.target.value)}
            className="mt-2 w-48"
          />
          {correction.previous?.reopens ? (
            <FieldHint className="mt-1.5">
              Their previous position ({correction.previous.label}) will end the day before.
            </FieldHint>
          ) : null}
        </div>

        <div>
          <FieldLabel htmlFor={`${id}-reports`}>Reports to</FieldLabel>
          <select
            id={`${id}-reports`}
            value={reportsTo}
            onChange={(event) => setReportsTo(event.target.value)}
            className={selectClass}
          >
            <option value="">The position&apos;s own reporting line</option>
            {correction.positions
              .filter((position) => position.id !== positionId)
              .map((position) => (
                <option key={position.id} value={position.id}>
                  {position.label}
                </option>
              ))}
          </select>
        </div>

        <div>
          <FieldLabel htmlFor={`${id}-reason`}>What was wrong?</FieldLabel>
          <Textarea
            id={`${id}-reason`}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={2}
            maxLength={500}
            className="mt-2"
            placeholder="For example: wrong start date entered"
          />
          <FieldHint className="mt-1.5">The old details and your reason are kept in the audit trail.</FieldHint>
        </div>

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
