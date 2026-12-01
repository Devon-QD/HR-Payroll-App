"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Save } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FieldHint, FieldLabel } from "@/src/components/ui/field";
import {
  attachJobDescriptionToContract,
  type AttachJobDescriptionFormState,
} from "@/src/modules/hr/actions/attach-job-description-to-contract";
import type { AttachableJobDescriptionOption } from "@/src/modules/hr/data/get-job-descriptions";
import { formatJobDescriptionOptionLabel } from "@/src/modules/hr/lib/attached-job-description";
import {
  defaultJobDescriptionSelection,
  groupAttachableJobDescriptions,
  isManualJobDescriptionSelection,
  MANUAL_JOB_DESCRIPTION_VALUE,
} from "@/src/modules/hr/lib/contract-job-description";

const initialState: AttachJobDescriptionFormState = {
  status: "idle",
  message: "",
};

export function JobDescriptionAttachForm({
  employeeId,
  contractId,
  currentJobDescriptionId,
  positionId,
  currentJobTitle,
  options,
}: {
  employeeId: string;
  contractId: string;
  currentJobDescriptionId: string | null;
  positionId: string | null;
  currentJobTitle?: string | null;
  options: AttachableJobDescriptionOption[];
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState(
    attachJobDescriptionToContract,
    initialState,
  );
  const [jobDescriptionId, setJobDescriptionId] = useState(
    defaultJobDescriptionSelection(
      options,
      positionId ?? "",
      currentJobDescriptionId,
    ),
  );
  const [manualJobTitle, setManualJobTitle] = useState(currentJobTitle ?? "");
  const isManualJobTitle = isManualJobDescriptionSelection(jobDescriptionId);
  const groups = useMemo(
    () => groupAttachableJobDescriptions(options, positionId ?? ""),
    [options, positionId],
  );
  const newJobDescriptionHref = positionId
    ? `/people/structure/positions/${positionId}/job-descriptions/new`
    : "/people/structure/job-descriptions";

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }

    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    }
  }, [router, state]);

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="employeeId" value={employeeId} />
      <input type="hidden" name="contractId" value={contractId} />
      <div>
        <div className="flex items-center justify-between gap-3">
          <FieldLabel htmlFor="jobDescriptionId">
            Job description for this contract
          </FieldLabel>
          <Button
            nativeButton={false}
            variant="ghost"
            size="sm"
            className="h-auto px-2 py-1 text-xs"
            render={<Link href={newJobDescriptionHref} />}
          >
            <Plus />
            Add job description
          </Button>
        </div>
        <FieldHint>
          The same job description can be attached to more than one employee.
          It applies for this contract period and becomes the employee’s
          profile title.
        </FieldHint>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <select
            id="jobDescriptionId"
            name="jobDescriptionId"
            value={jobDescriptionId}
            onChange={(event) => {
              const nextId = event.target.value;
              setJobDescriptionId(nextId);
              if (
                isManualJobDescriptionSelection(nextId) &&
                !manualJobTitle
              ) {
                setManualJobTitle(currentJobTitle ?? "");
              }
            }}
            className="flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
          >
            <option value="">No job description attached</option>
            <option value={MANUAL_JOB_DESCRIPTION_VALUE}>
              Add a job title until a job description is available
            </option>
            {groups.forPosition.length > 0 ? (
              <optgroup label="For this position">
                {groups.forPosition.map((option) => (
                  <option key={option.id} value={option.id}>
                    {formatJobDescriptionOptionLabel(option)}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {groups.other.length > 0 ? (
              <optgroup label="Other job descriptions">
                {groups.other.map((option) => (
                  <option key={option.id} value={option.id}>
                    {formatJobDescriptionOptionLabel(option)}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
          <Button type="submit" disabled={pending}>
            <Save />
            {pending ? "Saving…" : "Attach"}
          </Button>
        </div>
        {isManualJobTitle ? (
          <div className="mt-3">
            <FieldLabel htmlFor="jobTitle">Job title</FieldLabel>
            <Input
              id="jobTitle"
              name="jobTitle"
              value={manualJobTitle}
              onChange={(event) => setManualJobTitle(event.target.value)}
              placeholder="Enter the job title"
              className="mt-2"
            />
          </div>
        ) : null}
      </div>
    </form>
  );
}
