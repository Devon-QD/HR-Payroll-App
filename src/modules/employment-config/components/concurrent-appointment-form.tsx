"use client";

import { useMemo, useState } from "react";
import { Save, UserCog } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormPageActions } from "@/src/components/layout/page-actions";
import { PageShell } from "@/src/components/layout/page-shell";
import { FieldError, FieldHint, FieldLabel } from "@/src/components/ui/field";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import {
  type ConcurrentAppointmentFormState,
  saveConcurrentAppointment,
} from "@/src/modules/employment-config/actions/concurrent-appointment";
import {
  EmploymentCustomFields,
  EmploymentModelSelect,
  useEmploymentCapture,
} from "@/src/modules/employment-config/components/employment-capture-fields";
import type { ConcurrentFormSetup } from "@/src/modules/employment-config/data/get-concurrent-appointments";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";

const SELECT_CLASS = "mt-2 flex h-9 w-full rounded-lg border border-input bg-card px-3 text-sm";
const initialState: ConcurrentAppointmentFormState = { status: "idle", message: "" };

function Label({ htmlFor, text, required }: { htmlFor: string; text: string; required: boolean }) {
  return (
    <FieldLabel htmlFor={htmlFor}>
      {text}
      {required ? <span className="text-destructive"> *</span> : null}
    </FieldLabel>
  );
}

export function ConcurrentAppointmentForm({
  employee,
  setup,
  recordId,
  cancelHref,
}: {
  employee: { id: string; firstName: string; lastName: string; employeeNumber: string };
  setup: ConcurrentFormSetup;
  recordId: string | null;
  cancelHref: string;
}) {
  const [state, action, pending] = useKeepValuesFormAction(saveConcurrentAppointment, initialState);
  const [positionId, setPositionId] = useState(setup.initial.positionId);
  const [startDate, setStartDate] = useState(setup.initial.startDate);
  const [endDate, setEndDate] = useState(setup.initial.endDate);
  const standardValues = useMemo(
    () => ({ position: positionId || null, start_date: startDate || null, end_date: endDate || null }),
    [positionId, startDate, endDate],
  );
  const capture = useEmploymentCapture(setup.employment, standardValues, "CONCURRENT");
  const errors = state.fieldErrors ?? {};
  const shows = capture.shows;
  const requires = capture.requires;
  const label = capture.label;

  return (
    <form onSubmit={action}>
      <PageShell>
        <input type="hidden" name="employeeId" value={employee.id} />
        {recordId ? <input type="hidden" name="recordId" value={recordId} /> : null}

        <PeoplePageHeader
          title={recordId ? "Edit acting appointment" : "New acting appointment"}
          description={`${employee.firstName} ${employee.lastName} · ${employee.employeeNumber}`}
          actions={
            <FormPageActions cancelHref={cancelHref}>
              <Button type="submit" disabled={pending}>
                <Save />
                {pending ? "Saving…" : "Save appointment"}
              </Button>
            </FormPageActions>
          }
        />

        {state.status === "error" && state.message ? (
          <div className="border-y border-destructive/40 bg-destructive/5 py-3 text-sm text-destructive" role="alert">
            {state.message}
          </div>
        ) : null}

        <p className="text-sm text-muted-foreground">
          {setup.substantive
            ? `Sits beside the substantive contract (${setup.substantive.jobTitle}${setup.substantive.contractNumber ? ` · ${setup.substantive.contractNumber}` : ""}), which is not changed. `
            : "The employee has no current substantive contract; record that first. "}
          Payroll does not pay from this record: pay an acting allowance through a recurring pay item.
        </p>

        <section>
          <div className="mb-4 flex items-center gap-2">
            <UserCog className="size-4 text-muted-foreground" />
            <h2 className="text-[0.9375rem] font-semibold text-heading">Appointment details</h2>
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            {setup.employment.models.length > 1 ? (
              <EmploymentModelSelect state={capture} error={errors.employmentModelCode} />
            ) : (
              <input type="hidden" name="employmentModelCode" value={capture.modelCode} />
            )}

            {shows("position") ? (
              <div>
                <Label htmlFor="positionId" text={label("position", "Acting position")} required={requires("position")} />
                <select
                  id="positionId"
                  name="positionId"
                  value={positionId}
                  onChange={(event) => setPositionId(event.target.value)}
                  className={SELECT_CLASS}
                  required={requires("position")}
                >
                  <option value="">—</option>
                  {setup.positions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                {errors.positionId ? <FieldError>{errors.positionId}</FieldError> : null}
              </div>
            ) : null}

            {shows("department") ? (
              <div>
                <Label htmlFor="departmentId" text={label("department", "Acting department")} required={requires("department")} />
                <select
                  id="departmentId"
                  name="departmentId"
                  defaultValue={setup.initial.departmentId}
                  className={SELECT_CLASS}
                  required={requires("department")}
                >
                  <option value="">Same as the position</option>
                  {setup.departments.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                {errors.departmentId ? <FieldError>{errors.departmentId}</FieldError> : null}
              </div>
            ) : null}

            {shows("start_date") ? (
              <div>
                <Label htmlFor="startDate" text={label("start_date", "Acting commencement")} required={requires("start_date")} />
                <Input
                  id="startDate"
                  name="startDate"
                  type="date"
                  value={startDate}
                  onChange={(event) => setStartDate(event.target.value)}
                  className="mt-2"
                  required={requires("start_date")}
                />
                {errors.startDate ? <FieldError>{errors.startDate}</FieldError> : null}
              </div>
            ) : null}

            {shows("end_date") ? (
              <div>
                <Label htmlFor="endDate" text={label("end_date", "Acting expiration")} required={requires("end_date")} />
                <Input
                  id="endDate"
                  name="endDate"
                  type="date"
                  value={endDate}
                  min={startDate || undefined}
                  onChange={(event) => setEndDate(event.target.value)}
                  className="mt-2"
                  required={requires("end_date")}
                />
                {errors.endDate ? <FieldError>{errors.endDate}</FieldError> : null}
              </div>
            ) : null}

            {shows("acting_allowance") ? (
              <div>
                <Label htmlFor="actingAllowance" text={label("acting_allowance", "Acting allowance")} required={requires("acting_allowance")} />
                <Input
                  id="actingAllowance"
                  name="actingAllowance"
                  inputMode="decimal"
                  defaultValue={setup.initial.actingAllowance}
                  className="mt-2 tabular-nums"
                  required={requires("acting_allowance")}
                />
                {errors.actingAllowance ? (
                  <FieldError>{errors.actingAllowance}</FieldError>
                ) : (
                  <FieldHint>Recorded amount per month. Not paid by payroll from here.</FieldHint>
                )}
              </div>
            ) : null}

            {shows("remuneration_basis") ? (
              <div className="md:col-span-2">
                <Label htmlFor="remunerationBasis" text={label("remuneration_basis", "Remuneration basis")} required={requires("remuneration_basis")} />
                <Textarea
                  id="remunerationBasis"
                  name="remunerationBasis"
                  rows={2}
                  defaultValue={setup.initial.remunerationBasis}
                  className="mt-2"
                  required={requires("remuneration_basis")}
                />
                {errors.remunerationBasis ? <FieldError>{errors.remunerationBasis}</FieldError> : null}
              </div>
            ) : null}

            {shows("notes") ? (
              <div className="md:col-span-2">
                <Label htmlFor="notes" text={label("notes", "Notes")} required={requires("notes")} />
                <Textarea id="notes" name="notes" rows={3} defaultValue={setup.initial.notes} className="mt-2" required={requires("notes")} />
                {errors.notes ? <FieldError>{errors.notes}</FieldError> : null}
              </div>
            ) : null}
          </div>
        </section>

        <EmploymentCustomFields state={capture} fieldErrors={errors} title="Approval and additional details" />
      </PageShell>
    </form>
  );
}
