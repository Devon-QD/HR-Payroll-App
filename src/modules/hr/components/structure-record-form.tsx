"use client";

import { useEffect } from "react";
import { BriefcaseBusiness, Building2, Network, Save } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FieldError, FieldHint, FieldLabel } from "@/src/components/ui/field";
import { FormPageActions } from "@/src/components/layout/page-actions";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  createDepartment,
  createPosition,
  updateDepartment,
  updatePosition,
  type StructureFormState,
} from "@/src/modules/hr/actions/manage-people-structure";
import type {
  DepartmentProfileRecord,
  DepartmentRecord,
  PositionProfileRecord,
} from "@/src/modules/hr/data/get-people-structure";
import { POSITION_SYSTEM_ROLE_OPTIONS } from "@/src/modules/auth/lib/position-system-roles";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import {
  DEPARTMENT_KINDS,
  DEPARTMENT_KIND_LABELS,
  departmentPathLabel,
  departmentSubtree,
  departmentTreeOrder,
} from "@/src/modules/assets/lib/department-tree";

export type DepartmentStructureOptions = {
  departments: Array<{ id: string; parentId: string | null; name: string; isActive: boolean }>;
  positions: Array<{ id: string; label: string }>;
};

const selectClass = "mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm";

/** Where the department sits, its type, cost centre and head (slice 1d). */
function DepartmentStructureFields({
  department,
  options,
}: {
  department?: DepartmentProfileRecord | null;
  options: DepartmentStructureOptions;
}) {
  // A department cannot sit inside itself or its own sub-departments.
  const blocked = department ? departmentSubtree(department.id, options.departments) : new Set<string>();
  const parents = departmentTreeOrder(
    options.departments.filter(
      (d) => !blocked.has(d.id) && (d.isActive || d.id === department?.parentId),
    ),
  );
  return (
    <section data-testid="department-structure">
      <div className="mb-4 flex items-center gap-2">
        <Network className="size-4 text-muted-foreground" />
        <h2 className="text-[0.9375rem] font-semibold text-heading">Structure</h2>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <FieldLabel htmlFor="parentId">Sits inside</FieldLabel>
          <select id="parentId" name="parentId" defaultValue={department?.parentId ?? ""} className={selectClass}>
            <option value="">Top level</option>
            {parents.map((d) => (
              <option key={d.id} value={d.id}>
                {departmentPathLabel(d.id, options.departments)}
              </option>
            ))}
          </select>
          <FieldHint className="mt-1.5">
            Assets and access set on a division also cover its departments, units and teams.
          </FieldHint>
        </div>
        <div>
          <FieldLabel htmlFor="kind">Type</FieldLabel>
          <select id="kind" name="kind" defaultValue={department?.kind ?? ""} className={selectClass}>
            <option value="">Not classified</option>
            {DEPARTMENT_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {DEPARTMENT_KIND_LABELS[kind]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <FieldLabel htmlFor="costCentre">Cost centre</FieldLabel>
          <Input id="costCentre" name="costCentre" maxLength={40} defaultValue={department?.costCentre ?? ""} className="mt-2 font-mono" />
        </div>
        <div>
          <FieldLabel htmlFor="budgetRef">Budget reference</FieldLabel>
          <Input id="budgetRef" name="budgetRef" maxLength={40} defaultValue={department?.budgetRef ?? ""} className="mt-2 font-mono" />
        </div>
        <div>
          <FieldLabel htmlFor="minimumOnDuty">Minimum at work</FieldLabel>
          <Input
            id="minimumOnDuty"
            name="minimumOnDuty"
            type="number"
            inputMode="numeric"
            min={0}
            max={9999}
            step={1}
            defaultValue={department?.minimumOnDuty ?? ""}
            className="mt-2 w-32 tabular-nums"
          />
          <FieldHint className="mt-1.5">
            People who must be at work on a working day. Who&apos;s Out warns when leave takes the team below this.
          </FieldHint>
        </div>
        <div className="md:col-span-2">
          <FieldLabel htmlFor="managerPositionId">Head of department (position)</FieldLabel>
          <select
            id="managerPositionId"
            name="managerPositionId"
            defaultValue={department?.managerPositionId ?? ""}
            className={selectClass}
          >
            <option value="">Not set</option>
            {options.positions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <FieldHint className="mt-1.5">
            A position, not a person, so it carries over when the holder changes.
          </FieldHint>
        </div>
      </div>
    </section>
  );
}

const initialState: StructureFormState = {
  status: "idle",
  message: "",
};

function useStructureMessage(state: StructureFormState) {
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
    }

    if (state.status === "error") {
      toast.error(state.message);
    }

    if (state.status === "conflict") {
      toast.warning(state.message);
    }
  }, [state]);
}

export function DepartmentRecordForm({
  department,
  structureOptions,
}: {
  department?: DepartmentProfileRecord | null;
  /** Omitted: the structure fields are not shown (and left as they are). */
  structureOptions?: DepartmentStructureOptions;
}) {
  const action = department ? updateDepartment : createDepartment;

  const [state, formAction, pending] = useKeepValuesFormAction(action, initialState);

  useStructureMessage(state);

  return (
    <form onSubmit={formAction}>
      <PageShell>
        <PeoplePageHeader
          title={department ? "Edit department" : "New department"}
          description="Configure the department identity and status."
          actions={
            <FormPageActions
              cancelHref={
                department
                  ? `/people/structure/departments/${department.id}`
                  : "/people/structure"
              }
            >
              <Button type="submit" disabled={pending}>
                <Save />
                {pending ? "Saving…" : "Save department"}
              </Button>
            </FormPageActions>
          }
        />

        {department && (
          <>
            <input type="hidden" name="id" value={department.id} />
            <input
              type="hidden"
              name="updatedAt"
              value={department.updatedAt}
            />
          </>
        )}

        <section>
          <div className="mb-4 flex items-center gap-2">
            <Building2 className="size-4 text-muted-foreground" />
            <h2 className="text-[0.9375rem] font-semibold text-heading">
              Department details
            </h2>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <FieldLabel htmlFor="name">Department name</FieldLabel>
              <Input
                id="name"
                name="name"
                defaultValue={department?.name ?? ""}
                className="mt-2"
                aria-invalid={Boolean(state.fieldErrors?.name)}
                required
              />
              {state.fieldErrors?.name ? (
                <FieldError className="mt-1.5">{state.fieldErrors.name}</FieldError>
              ) : null}
            </div>

            <div>
              <FieldLabel htmlFor="code">Code</FieldLabel>
              <Input
                id="code"
                name="code"
                defaultValue={department?.code ?? ""}
                className="mt-2 font-mono"
                aria-invalid={Boolean(state.fieldErrors?.code)}
              />
              {state.fieldErrors?.code ? (
                <FieldError className="mt-1.5">{state.fieldErrors.code}</FieldError>
              ) : null}
            </div>

            <div className="md:col-span-2">
              <FieldLabel htmlFor="description">Description</FieldLabel>
              <Textarea
                id="description"
                name="description"
                defaultValue={department?.description ?? ""}
                rows={4}
                className="mt-2"
              />
            </div>

            {department && (
              <label className="flex items-center gap-3 md:col-span-2">
                <input
                  type="checkbox"
                  name="isActive"
                  defaultChecked={department.isActive}
                  className="size-4"
                />
                <span className="text-sm font-medium">
                  Department is active
                </span>
              </label>
            )}
          </div>
        </section>

        {structureOptions ? (
          <DepartmentStructureFields department={department} options={structureOptions} />
        ) : null}
      </PageShell>
    </form>
  );
}

export function PositionRecordForm({
  position,
  departments,
}: {
  position?: PositionProfileRecord | null;
  departments: DepartmentRecord[];
}) {
  const action = position ? updatePosition : createPosition;

  const [state, formAction, pending] = useKeepValuesFormAction(action, initialState);

  useStructureMessage(state);

  return (
    <form onSubmit={formAction}>
      <PageShell>
        <PeoplePageHeader
          title={position ? "Edit position" : "New position"}
          description="Configure the position identity and department."
          actions={
            <FormPageActions
              cancelHref={
                position
                  ? `/people/structure/positions/${position.id}`
                  : "/people/structure"
              }
            >
              <Button type="submit" disabled={pending}>
                <Save />
                {pending ? "Saving…" : "Save position"}
              </Button>
            </FormPageActions>
          }
        />

        {position && (
          <>
            <input type="hidden" name="id" value={position.id} />
            <input type="hidden" name="updatedAt" value={position.updatedAt} />
          </>
        )}

        <section>
          <div className="mb-4 flex items-center gap-2">
            <BriefcaseBusiness className="size-4 text-muted-foreground" />
            <h2 className="text-[0.9375rem] font-semibold text-heading">
              Position details
            </h2>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <FieldLabel htmlFor="departmentId">Department</FieldLabel>
              <select
                id="departmentId"
                name="departmentId"
                defaultValue={position?.department.id ?? ""}
                className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
                required
              >
                <option value="">Select department</option>
                {departments
                  .filter(
                    (department) =>
                      department.isActive || department.id === position?.department.id,
                  )
                  .map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                    </option>
                  ))}
              </select>
              {position ? (
                <FieldHint className="mt-1.5">
                  Choosing another department moves the position. The people in it move with it; their past records stay as they were.
                </FieldHint>
              ) : null}
            </div>

            <div>
              <FieldLabel htmlFor="title">Position</FieldLabel>
              <Input
                id="title"
                name="title"
                defaultValue={position?.title ?? ""}
                className="mt-2"
                required
              />
            </div>

            <div>
              <FieldLabel htmlFor="code">Code</FieldLabel>
              <Input
                id="code"
                name="code"
                defaultValue={position?.code ?? ""}
                className="mt-2 font-mono"
              />
            </div>

            <div>
              <FieldLabel htmlFor="systemRoleCode">System access role</FieldLabel>
              <select
                id="systemRoleCode"
                name="systemRoleCode"
                defaultValue={position?.systemRoleCode ?? ""}
                className="mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm"
              >
                <option value="">Employee self-service only</option>
                {POSITION_SYSTEM_ROLE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <FieldHint>
                Holders of this position receive the selected elevated access in
                addition to employee self-service.
              </FieldHint>
            </div>

            <div className="md:col-span-2">
              <FieldLabel htmlFor="description">Description</FieldLabel>
              <Textarea
                id="description"
                name="description"
                defaultValue={position?.description ?? ""}
                rows={4}
                className="mt-2"
              />
            </div>

            {position && (
              <label className="flex items-center gap-3 md:col-span-2">
                <input
                  type="checkbox"
                  name="isActive"
                  defaultChecked={position.isActive}
                  className="size-4"
                />
                <span className="text-sm font-medium">Position is active</span>
              </label>
            )}
          </div>
        </section>
      </PageShell>
    </form>
  );
}
