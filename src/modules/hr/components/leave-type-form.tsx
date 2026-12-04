"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Save, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormPageActions } from "@/src/components/layout/page-actions";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import {
  createLeaveType,
  updateLeaveType,
  type LeaveTypeFormState,
} from "@/src/modules/hr/actions/manage-leave-type";
import type { LeaveTypeDetailRecord } from "@/src/modules/hr/data/get-leave-types";
import {
  inferLeaveTypeCategory,
  LEAVE_TYPE_CATEGORY_OPTIONS,
  type InferredLeaveTypeCategory,
  isLeaveTypeCategory,
} from "@/src/modules/hr/lib/infer-leave-type-category";
import { leaveTypeUsesPipelineLabel } from "@/src/modules/hr/lib/leave-category-pipeline-api";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: LeaveTypeFormState = {
  status: "idle",
  message: "",
};

function CheckboxField({
  name,
  label,
  defaultChecked,
}: {
  name: string;
  label: string;
  defaultChecked?: boolean;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        className="size-4 rounded border-border"
      />
      {label}
    </label>
  );
}

function initialCategory(
  leaveType?: LeaveTypeDetailRecord | null,
): InferredLeaveTypeCategory {
  if (leaveType?.category && isLeaveTypeCategory(leaveType.category)) {
    return leaveType.category;
  }
  if (leaveType) {
    return inferLeaveTypeCategory(leaveType.code, leaveType.name);
  }
  return "OTHER";
}

export function LeaveTypeForm({
  leaveType,
}: {
  leaveType?: LeaveTypeDetailRecord | null;
}) {
  const action = leaveType ? updateLeaveType : createLeaveType;
  const [state, formAction, pending] = useKeepValuesFormAction(action, initialState);
  const [code, setCode] = useState(leaveType?.code ?? "");
  const [name, setName] = useState(leaveType?.name ?? "");
  const [category, setCategory] = useState<InferredLeaveTypeCategory>(
    initialCategory(leaveType),
  );

  useEffect(() => {
    if (state.status === "error") {
      toast.error(state.message);
    }
  }, [state]);

  return (
    <form onSubmit={formAction}>
      <SettingsSectionChrome
        title={leaveType ? "Edit leave type" : "New leave type"}
        description="Configure leave categories, balance requirements, and document rules."
        actions={
          <FormPageActions
            cancelHref={
              leaveType
                ? `/people/leave/types/${leaveType.id}`
                : "/people/leave/types"
            }
          >
            <Button type="submit" disabled={pending}>
              <Save />
              {pending ? "Saving…" : "Save"}
            </Button>
          </FormPageActions>
        }
      >
        {leaveType && <input type="hidden" name="id" value={leaveType.id} />}

        <div className="grid gap-6 md:grid-cols-2">
          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="code">
              Code
            </label>
            <Input
              id="code"
              name="code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              disabled={leaveType?.isSystem}
              required
            />
            {state.fieldErrors?.code && (
              <p className="text-xs text-destructive">
                {state.fieldErrors.code}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="name">
              Name
            </label>
            <Input
              id="name"
              name="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
            />
            {state.fieldErrors?.name && (
              <p className="text-xs text-destructive">
                {state.fieldErrors.name}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="category">
              Category
            </label>
            <div className="flex gap-2">
              <select
                id="category"
                name="category"
                value={category}
                onChange={(event) => {
                  if (isLeaveTypeCategory(event.target.value)) {
                    setCategory(event.target.value);
                  }
                }}
                className="flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
                required
              >
                {LEAVE_TYPE_CATEGORY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                variant="outline"
                title="Suggest category from code and name"
                onClick={() => {
                  setCategory(inferLeaveTypeCategory(code, name));
                }}
              >
                <Sparkles />
                Suggest
              </Button>
            </div>
            {state.fieldErrors?.category && (
              <p className="text-xs text-destructive">
                {state.fieldErrors.category}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {leaveTypeUsesPipelineLabel(category)}.{" "}
              <Link
                href="/people/leave/workflow"
                className="font-medium underline underline-offset-2 hover:text-foreground"
              >
                Configure pipelines
              </Link>
            </p>
          </div>

          <div className="space-y-2 md:col-span-2">
            <label className="text-sm font-medium" htmlFor="description">
              Description
            </label>
            <Textarea
              id="description"
              name="description"
              defaultValue={leaveType?.description ?? ""}
              rows={3}
            />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="minimumNoticeDays">
              Minimum notice (days)
            </label>
            <Input
              id="minimumNoticeDays"
              name="minimumNoticeDays"
              type="number"
              min={0}
              defaultValue={leaveType?.minimumNoticeDays ?? 0}
            />
          </div>

          <div className="space-y-2">
            <label
              className="text-sm font-medium"
              htmlFor="maximumConsecutiveDays"
            >
              Max consecutive days
            </label>
            <Input
              id="maximumConsecutiveDays"
              name="maximumConsecutiveDays"
              defaultValue={leaveType?.maximumConsecutiveDays ?? ""}
            />
          </div>

          <div className="space-y-2">
            <label
              className="text-sm font-medium"
              htmlFor="documentRequiredAfter"
            >
              Document required after (days)
            </label>
            <Input
              id="documentRequiredAfter"
              name="documentRequiredAfter"
              defaultValue={leaveType?.documentRequiredAfter ?? ""}
            />
            <p className="text-xs text-muted-foreground">
              Required when calculated leave days are greater than this value
              (SICK sandwich weekends count). Example: 2 → docs needed for 3+
              days.
            </p>
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="carryForwardLimit">
              Carry-forward limit
            </label>
            <Input
              id="carryForwardLimit"
              name="carryForwardLimit"
              defaultValue={leaveType?.carryForwardLimit ?? ""}
            />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="sortOrder">
              Sort order
            </label>
            <Input
              id="sortOrder"
              name="sortOrder"
              type="number"
              defaultValue={leaveType?.sortOrder ?? 0}
            />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="colour">
              Colour
            </label>
            <Input
              id="colour"
              name="colour"
              defaultValue={leaveType?.colour ?? ""}
              placeholder="#2563eb"
            />
          </div>
        </div>

        <div className="grid gap-3 border-b border-border py-6 sm:grid-cols-2 lg:grid-cols-3">
          <CheckboxField
            name="isPaid"
            label="Paid leave"
            defaultChecked={leaveType?.isPaid ?? true}
          />
          <CheckboxField
            name="requiresBalance"
            label="Requires balance"
            defaultChecked={leaveType?.requiresBalance ?? true}
          />
          <CheckboxField
            name="requiresDocument"
            label="Requires document"
            defaultChecked={leaveType?.requiresDocument ?? false}
          />
          <CheckboxField
            name="allowsHalfDay"
            label="Allows half day"
            defaultChecked={leaveType?.allowsHalfDay ?? false}
          />
          <CheckboxField
            name="allowsNegativeBalance"
            label="Allows negative balance"
            defaultChecked={leaveType?.allowsNegativeBalance ?? false}
          />
          <CheckboxField
            name="carryForwardAllowed"
            label="Carry forward allowed"
            defaultChecked={leaveType?.carryForwardAllowed ?? false}
          />
          <CheckboxField
            name="isActive"
            label="Active"
            defaultChecked={leaveType?.isActive ?? true}
          />
        </div>
      </SettingsSectionChrome>
    </form>
  );
}
