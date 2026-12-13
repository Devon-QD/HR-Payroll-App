"use client";

import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { REQUIREMENT_CATALOGUE, type LifecycleKind } from "@/src/core/lifecycle/requirement-catalogue";
import { FieldHint, FieldLabel } from "@/src/components/ui/field";
import type { OwnerOptions } from "@/src/modules/hr/data/get-lifecycle-case-views";
import type { ConditionOptions } from "@/src/modules/hr/data/get-template-form-options";
import { CONDITION_LISTS, noCondition, parseCondition, type ConditionList } from "@/src/modules/hr/lib/lifecycle-task-conditions";
import type { DueAnchor, TemplateTaskInput } from "@/src/modules/hr/lib/lifecycle-task-rules";

export const emptyTask = (taskKey: string): TemplateTaskInput => ({
  taskKey, code: null, label: "", instructions: null, mandatory: true, neededBy: "COMPLETION", ownerKind: null, ownerId: null,
  requirementKeys: [], dependsOn: [], needsCheck: false, waivable: true, dueAnchor: null, dueOffsetDays: null,
});

export const CONDITION_LABEL: Record<ConditionList, string> = { employmentTypes: "Employment type", departmentIds: "Department", positionIds: "Position", locationIds: "Location" };

type DueWay = "NONE" | "OPENED" | "BEFORE" | "AFTER";
const dueWay = (t: TemplateTaskInput): DueWay => (!t.dueAnchor ? "NONE" : t.dueAnchor === "OPENED" ? "OPENED" : (t.dueOffsetDays ?? 0) < 0 ? "BEFORE" : "AFTER");

/** The details of one task, in the template editor and on a case. */
export function LifecycleTaskFields({ kind, task, others, owners, conditions, onCase = false, onChange }: {
  kind: LifecycleKind;
  task: TemplateTaskInput;
  /** Tasks it can wait for. Empty on a case. */
  others: { taskKey: string; label: string }[];
  owners: OwnerOptions;
  /** Who a task can be limited to. Not on a case. */
  conditions?: ConditionOptions;
  /** Added to one open case, not a template. */
  onCase?: boolean;
  onChange: (task: TemplateTaskInput) => void;
}) {
  const set = (part: Partial<TemplateTaskInput>) => onChange({ ...task, ...part });
  const id = (name: string) => `${task.taskKey}-${name}`;
  const way = dueWay(task);
  const days = Math.abs(task.dueOffsetDays ?? 0);
  const setDue = (next: DueWay, n: number) => {
    const amount = Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0;
    const anchor: DueAnchor | null = next === "NONE" ? null : next === "OPENED" ? "OPENED" : "START";
    // "Before" needs at least a day, or it would read back as "after".
    set({ dueAnchor: anchor, dueOffsetDays: anchor ? (next === "BEFORE" ? -Math.max(1, amount) : amount) : null });
  };
  const start = kind === "onboarding" ? "the start date" : "the last working day";
  const toggle = (list: string[], key: string, on: boolean) => (on ? [...list, key] : list.filter((k) => k !== key));
  const tick = (label: string, checked: boolean, change: (on: boolean) => void, hint?: string) => (
    <label key={label} className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-0.5" checked={checked} onChange={(e) => change(e.target.checked)} />
      <span>{label}{hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}</span>
    </label>
  );

  return (
    <div className="space-y-4">
      <div>
        <FieldLabel htmlFor={id("label")}>Task</FieldLabel>
        <Input id={id("label")} className="mt-1.5" maxLength={160} value={task.label} onChange={(e) => set({ label: e.target.value })} />
      </div>
      <div>
        <FieldLabel htmlFor={id("how")}>Instructions (optional)</FieldLabel>
        <Textarea id={id("how")} className="mt-1.5" rows={2} maxLength={2000} value={task.instructions ?? ""} onChange={(e) => set({ instructions: e.target.value || null })} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <FieldLabel htmlFor={id("owner")}>Who does it</FieldLabel>
          <select id={id("owner")} className="mt-1.5 w-full" value={task.ownerKind ?? ""} onChange={(e) => set({ ownerKind: (e.target.value || null) as TemplateTaskInput["ownerKind"], ownerId: null })}>
            <option value="">The HR officer on the case</option>
            <option value="EMPLOYEE">The employee</option>
            <option value="DEPARTMENT">A department</option>
            <option value="ROLE">People with a role</option>
          </select>
        </div>
        {task.ownerKind === "DEPARTMENT" || task.ownerKind === "ROLE" ? (
          <div>
            <FieldLabel htmlFor={id("ownerId")}>{task.ownerKind === "ROLE" ? "Role" : "Department"}</FieldLabel>
            <select id={id("ownerId")} className="mt-1.5 w-full" value={task.ownerId ?? ""} onChange={(e) => set({ ownerId: e.target.value || null })}>
              <option value="">Choose…</option>
              {(task.ownerKind === "ROLE" ? owners.roles : owners.departments).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </div>
        ) : null}
      </div>
      {task.ownerKind ? (
        <FieldHint className="mt-0">
          {task.ownerKind === "EMPLOYEE"
            ? "They see it in their To do and on Me."
            : `Everyone in the ${task.ownerKind === "ROLE" ? "role" : "department"} sees it in their To do, with the person's name and date but not why they are leaving.`}
          {task.code && !task.requirementKeys.length ? " HR marks this built-in step done." : ""}
        </FieldHint>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <FieldLabel htmlFor={id("due")}>Due</FieldLabel>
          <div className="mt-1.5 flex gap-2">
            {way !== "NONE" ? <Input aria-label="Days" type="number" min={way === "BEFORE" ? 1 : 0} max={730} className="w-20" value={days} onChange={(e) => setDue(way, e.target.valueAsNumber)} /> : null}
            <select id={id("due")} className="min-w-0 flex-1" value={way} onChange={(e) => setDue(e.target.value as DueWay, days || 5)}>
              <option value="NONE">{onCase ? "No due date" : "Standard: a week after it opens"}</option>
              <option value="OPENED">days after the case opens</option>
              <option value="BEFORE">days before {start}</option>
              <option value="AFTER">days after {start}</option>
            </select>
          </div>
        </div>
        <div>
          <FieldLabel htmlFor={id("needed")}>Needed</FieldLabel>
          <select id={id("needed")} className="mt-1.5 w-full" value={task.neededBy} onChange={(e) => set({ neededBy: e.target.value as TemplateTaskInput["neededBy"] })}>
            <option value="MILESTONE">{kind === "onboarding" ? "Before they start work" : "Before they are cleared"}</option>
            <option value="COMPLETION">Before the case closes</option>
          </select>
        </div>
      </div>
      <div className="space-y-2">
        {tick("Required", task.mandatory, (on) => set({ mandatory: on }), "Optional tasks never hold up the case.")}
        {task.code !== "REVOKE_ACCESS" ? tick("Can be waived with a reason", task.waivable, (on) => set({ waivable: on })) : null}
        {!task.code ? tick("Someone else checks it afterwards", task.needsCheck, (on) => set({ needsCheck: on })) : null}
      </div>
      {!task.code ? (
        <fieldset>
          <legend className="text-sm font-medium">Closes by itself when</legend>
          <FieldHint className="mt-0.5 mb-2">Read from the module that keeps the information. Leave empty for a task someone marks done.</FieldHint>
          <div className="grid gap-2 sm:grid-cols-2">
            {REQUIREMENT_CATALOGUE[kind].map((r) => tick(r.label, task.requirementKeys.includes(r.key), (on) => set({ requirementKeys: toggle(task.requirementKeys, r.key, on) })))}
          </div>
        </fieldset>
      ) : null}
      {others.length ? (
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Do these first</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {others.map((o) => tick(o.label || "A task with no name", task.dependsOn.includes(o.taskKey), (on) => set({ dependsOn: toggle(task.dependsOn, o.taskKey, on) })))}
          </div>
        </fieldset>
      ) : null}
      {conditions && task.code !== "REVOKE_ACCESS" ? (
        <fieldset>
          <legend className="text-sm font-medium">Only for some people</legend>
          <FieldHint className="mt-0.5 mb-2">Leave empty for everyone. Where you fill in more than one, all of them have to match. Checked once, when the case opens.</FieldHint>
          <div className="space-y-2">
            {CONDITION_LISTS.filter((list) => conditions[list].length).map((list) => {
              const chosen = task.onlyWhen?.[list] ?? [];
              return (
                <details key={list} open={chosen.length > 0 || undefined} className="rounded-lg border border-border px-3 py-2">
                  <summary className="cursor-pointer text-sm">{CONDITION_LABEL[list]}{chosen.length ? ` (${chosen.length} chosen)` : ""}</summary>
                  <div className="mt-2 grid max-h-56 gap-2 overflow-y-auto sm:grid-cols-2">
                    {conditions[list].map((o) => tick(o.name, chosen.includes(o.id), (on) => set({ onlyWhen: parseCondition({ ...(task.onlyWhen ?? noCondition()), [list]: toggle(chosen, o.id, on) }) })))}
                    {/* Chosen earlier, no longer in use. */}
                    {chosen.filter((c) => !conditions[list].some((o) => o.id === c)).map((c) => <div key={c}>{tick("No longer in use", true, () => set({ onlyWhen: parseCondition({ ...(task.onlyWhen ?? noCondition()), [list]: toggle(chosen, c, false) }) }))}</div>)}
                  </div>
                </details>
              );
            })}
          </div>
        </fieldset>
      ) : null}
    </div>
  );
}
