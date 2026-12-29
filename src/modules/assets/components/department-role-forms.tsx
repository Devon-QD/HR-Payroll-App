"use client";

import { useEffect } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import {
  addDepartmentAssetRole,
  endDepartmentAssetRole,
  type DepartmentRoleFormState,
} from "@/src/modules/assets/actions/manage-department-roles";
import { DEPARTMENT_ASSET_ROLES, DEPARTMENT_ASSET_ROLE_LABELS } from "@/src/modules/assets/lib/department-tree";

const idle: DepartmentRoleFormState = { status: "idle", message: "" };
const selectClass = "mt-1 flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm";
const labelClass = "text-xs text-muted-foreground";

function useToast(state: DepartmentRoleFormState) {
  useEffect(() => {
    if (state.status === "error") toast.error(state.message);
    if (state.status === "success") toast.success(state.message);
  }, [state]);
}

export function AddDepartmentRoleForm({
  departmentId,
  employees,
}: {
  departmentId: string;
  employees: Array<{ id: string; label: string }>;
}) {
  const [state, onSubmit, pending] = useKeepValuesFormAction(addDepartmentAssetRole, idle, {
    resetOnSuccess: true,
  });
  useToast(state);
  return (
    <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-4 sm:items-end" data-testid="add-department-role-form">
      <input type="hidden" name="departmentId" value={departmentId} />
      <label className={`${labelClass} sm:col-span-2`}>
        Employee
        <select name="employeeId" required className={selectClass} defaultValue="">
          <option value="" disabled>
            Choose an employee
          </option>
          {employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.label}
            </option>
          ))}
        </select>
      </label>
      <label className={labelClass}>
        Contact as
        <select name="role" required className={selectClass} defaultValue="CUSTODIAN">
          {DEPARTMENT_ASSET_ROLES.map((role) => (
            <option key={role} value={role}>
              {DEPARTMENT_ASSET_ROLE_LABELS[role]}
            </option>
          ))}
        </select>
      </label>
      <label className={labelClass}>
        Until (optional)
        <Input type="date" name="effectiveUntil" className="mt-1" />
      </label>
      <label className={`${labelClass} sm:col-span-3`}>
        Note (optional)
        <Input name="note" placeholder="e.g. Covering while the custodian is on leave" className="mt-1" />
      </label>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Add contact"}
        </Button>
      </div>
    </form>
  );
}

export function EndDepartmentRoleForm({ roleId }: { roleId: string }) {
  const [state, onSubmit, pending] = useKeepValuesFormAction(endDepartmentAssetRole, idle);
  useToast(state);
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="roleId" value={roleId} />
      <Input name="reason" required minLength={3} placeholder="Reason" aria-label="Reason for ending this contact" className="h-8 w-44" />
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        End
      </Button>
    </form>
  );
}
