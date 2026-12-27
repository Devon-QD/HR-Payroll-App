"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, Pencil, Send } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FieldError } from "@/src/components/ui/field";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import { useUnsavedFormWarning } from "@/src/lib/use-unsaved-changes";
import { APPRAISAL_KINDS } from "@/src/modules/appraisals/lib/appraisal-governed";
import { closeAppraisalRound, createAppraisalRound, updateAppraisalRound, type AppraisalFormState } from "@/src/modules/appraisals/actions/appraisal-actions";

const idle: AppraisalFormState = { status: "idle", message: "" };

type Option = { id: string; name: string };
type Person = { id: string; name: string; number: string; department: string | null };

function DateField({ name, label, error, required = true }: { name: string; label: string; error?: string; required?: boolean }) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <Input type="date" name={name} required={required} className="mt-1" aria-invalid={error ? true : undefined} data-testid={`round-${name}`} />
      {error ? <FieldError>{error}</FieldError> : null}
    </label>
  );
}

export function RoundForm({ templates, departments, employees }: { templates: Option[]; departments: Option[]; employees: Person[] }) {
  const [state, onSubmit, pending] = useKeepValuesFormAction(createAppraisalRound, idle);
  const [audience, setAudience] = useState<"ALL" | "DEPARTMENT" | "SELECTED">("ALL");
  const [filter, setFilter] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [formElement, setFormElement] = useState<HTMLFormElement | null>(null);
  // Creating redirects to the round; refused saves keep the warning.
  const unsavedDialog = useUnsavedFormWarning(formElement);
  const errors = state.fieldErrors ?? {};
  useEffect(() => {
    if (state.status === "error") toast.error(state.message);
  }, [state]);
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? employees.filter((e) => `${e.name} ${e.number} ${e.department ?? ""}`.toLowerCase().includes(q)) : employees;
  }, [employees, filter]);

  return (
    <form ref={setFormElement} onSubmit={onSubmit} className="space-y-6" data-testid="appraisal-round-form">
      {unsavedDialog}
      <section className="grid gap-4 rounded-xl border border-border bg-card p-4 sm:grid-cols-2 sm:p-5">
        <label className="block text-sm font-medium sm:col-span-2">
          Title
          <Input name="title" required maxLength={160} placeholder="e.g. 2026 annual appraisal" className="mt-1" aria-invalid={errors.title ? true : undefined} data-testid="round-title" />
          {errors.title ? <FieldError>{errors.title}</FieldError> : null}
        </label>
        <label className="block text-sm font-medium sm:col-span-2">
          Template
          <select name="templateId" required defaultValue="" className="mt-1 block h-9 w-full rounded-lg border border-input bg-card px-3 text-sm" data-testid="round-template">
            <option value="" disabled>
              {templates.length ? "Choose an active template…" : "No active templates: create one first"}
            </option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          {errors.templateId ? <FieldError>{errors.templateId}</FieldError> : null}
        </label>
        <label className="block text-sm font-medium sm:col-span-2">
          Kind of appraisal (optional)
          <select name="kind" defaultValue="" className="mt-1 block h-9 w-full rounded-lg border border-input bg-card px-3 text-sm" data-testid="round-kind">
            <option value="">No kind</option>
            {APPRAISAL_KINDS.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
          </select>
          <span className="mt-1 block text-xs font-normal text-muted-foreground">Shown on each appraisal. A kind can have its own workflow in Workflow Studio.</span>
        </label>
        <DateField name="periodStart" label="Period from" error={errors.periodStart} />
        <DateField name="periodEnd" label="Period to" error={errors.periodEnd} />
        <DateField name="selfDueDate" label="Self-ratings due" error={errors.selfDueDate} />
        <DateField name="supervisorDueDate" label="Supervisor ratings due" error={errors.supervisorDueDate} />
        <DateField name="completeByDate" label="Signed off by (optional)" error={errors.completeByDate} required={false} />
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
        <h2 className="text-[0.9375rem] font-semibold text-heading">Who is appraised</h2>
        <p className="text-sm text-muted-foreground">Current staff only. Board members are never included. Each person&apos;s supervisor comes from their reporting line; HR can change it on the appraisal.</p>
        <div role="radiogroup" className="flex flex-wrap gap-4 text-sm">
          {(
            [
              ["ALL", "All staff"],
              ["DEPARTMENT", "A department"],
              ["SELECTED", "Selected people"],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="flex items-center gap-2">
              <input type="radio" name="audience" value={value} checked={audience === value} onChange={() => setAudience(value)} data-testid={`round-audience-${value}`} />
              {label}
            </label>
          ))}
        </div>
        {errors.audience ? <FieldError>{errors.audience}</FieldError> : null}
        {audience === "DEPARTMENT" ? (
          <label className="block text-sm font-medium">
            Department
            <select name="departmentId" required defaultValue="" className="mt-1 block h-9 w-full max-w-md rounded-lg border border-input bg-card px-3 text-sm">
              <option value="" disabled>
                Choose…
              </option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            {errors.departmentId ? <FieldError>{errors.departmentId}</FieldError> : null}
          </label>
        ) : null}
        {audience === "SELECTED" ? (
          <div className="space-y-2">
            <Input value={filter} onChange={(e) => setFilter(e.target.value)} data-unsaved-ignore placeholder="Filter by name, number or department" className="max-w-md" aria-label="Filter people" />
            <p className="text-xs text-muted-foreground">{picked.size} selected</p>
            {[...picked].map((id) => (
              <input key={id} type="hidden" name="employeeIds" value={id} />
            ))}
            <ul className="max-h-72 divide-y divide-border/60 overflow-y-auto rounded-lg border border-border" data-testid="round-people">
              {shown.map((e) => (
                <li key={e.id}>
                  <label className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-muted/30">
                    <input
                      type="checkbox"
                      checked={picked.has(e.id)}
                      onChange={(ev) =>
                        setPicked((p) => {
                          const next = new Set(p);
                          if (ev.target.checked) next.add(e.id);
                          else next.delete(e.id);
                          return next;
                        })
                      }
                      aria-label={e.name}
                    />
                    <span className="font-medium">{e.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {e.number}
                      {e.department ? ` · ${e.department}` : ""}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            {errors.employeeIds ? <FieldError>{errors.employeeIds}</FieldError> : null}
          </div>
        ) : null}
      </section>

      <div className="flex justify-end">
        <Button type="submit" disabled={pending} data-testid="round-create">
          <Send />
          {pending ? "Starting…" : "Start round"}
        </Button>
      </div>
    </form>
  );
}

export function CloseRoundButton({ roundId }: { roundId: string }) {
  const router = useRouter();
  const [state, onSubmit, pending] = useKeepValuesFormAction(closeAppraisalRound, idle);
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    } else if (state.status === "error") toast.error(state.message);
  }, [state, router]);
  return (
    <form onSubmit={onSubmit}>
      <input type="hidden" name="roundId" value={roundId} />
      <Button type="submit" variant="outline" disabled={pending}>
        <Lock />
        Close round
      </Button>
    </form>
  );
}

/** Edit a round's title and due dates (inline, from the round page). */
export function EditRoundForm({
  round,
}: {
  round: { id: string; title: string; selfDueDate: string; supervisorDueDate: string; completeByDate: string | null };
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, onSubmit, pending] = useKeepValuesFormAction(updateAppraisalRound, idle);
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      setOpen(false);
      router.refresh();
    } else if (state.status === "error") toast.error(state.message);
  }, [state, router]);
  if (!open) {
    return (
      <Button type="button" variant="outline" onClick={() => setOpen(true)} data-testid="round-edit-open">
        <Pencil />
        Edit round
      </Button>
    );
  }
  const err = state.fieldErrors ?? {};
  return (
    <form onSubmit={onSubmit} className="grid w-full gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2" data-testid="round-edit-form">
      <input type="hidden" name="roundId" value={round.id} />
      <label className="block text-sm font-medium sm:col-span-2">
        Title
        <Input name="title" defaultValue={round.title} required maxLength={160} className="mt-1" aria-invalid={err.title ? true : undefined} />
        {err.title ? <FieldError>{err.title}</FieldError> : null}
      </label>
      {(
        [
          ["selfDueDate", "Self-ratings due", round.selfDueDate, true],
          ["supervisorDueDate", "Supervisor ratings due", round.supervisorDueDate, true],
          ["completeByDate", "Signed off by (optional)", round.completeByDate ?? "", false],
        ] as const
      ).map(([name, label, value, required]) => (
        <label key={name} className="block text-sm font-medium">
          {label}
          <Input type="date" name={name} defaultValue={value} required={required} className="mt-1" aria-invalid={err[name] ? true : undefined} />
          {err[name] ? <FieldError>{err[name]}</FieldError> : null}
        </label>
      ))}
      <p className="text-xs text-muted-foreground sm:col-span-2">Appraisals in the round that are still under way take the new title and dates.</p>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save round"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
