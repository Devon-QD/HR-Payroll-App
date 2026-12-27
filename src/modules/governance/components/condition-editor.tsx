"use client";

import { useState } from "react";
import { Brackets, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { ConditionField } from "@/src/modules/governance/lib/contexts";
import { OPERATOR_TEXT } from "@/src/modules/governance/lib/explain";
import { testsIn } from "@/src/modules/governance/lib/graph";
import type { Condition, ConditionOperator, ConditionTest, Fact } from "@/src/modules/governance/lib/model";

type Fields = readonly ConditionField[];
const NUMBER_OPS: readonly ConditionOperator[] = ["gt", "gte", "lt", "lte", "between", "eq", "ne"];
const LIST_OPS: readonly ConditionOperator[] = ["eq", "ne", "in", "notIn"];

/** Every figure starts empty: the organisation gives its own. */
const emptyValue = (field: ConditionField, op: ConditionOperator): Fact | Fact[] => (op === "between" ? [null, null] : op === "in" || op === "notIn" ? [] : field.type === "yesno" ? true : null);
const firstTest = (field: ConditionField): ConditionTest => { const op = field.type === "number" ? "gt" : "eq"; return { field: field.field, op, value: emptyValue(field, op) }; };

/** Keeps what was typed, so "0." or an emptied box is not turned into a figure. */
function NumberBox({ label, value, onChange }: { label: string; value: Fact; onChange: (v: number | null) => void }) {
  const [typed, setTyped] = useState(value == null ? "" : String(value));
  const shown = (typed.trim() === "" ? null : Number(typed)) === value ? typed : value == null ? "" : String(value);
  return <Input aria-label={label} type="number" step="any" placeholder="Number" value={shown} onChange={(e) => { setTyped(e.target.value); const n = e.target.value.trim() === "" ? NaN : Number(e.target.value); onChange(Number.isFinite(n) ? n : null); }} />;
}

function ValueFields({ test, field, put }: { test: ConditionTest; field: ConditionField; put: (value: Fact | Fact[]) => void }) {
  const { op, value } = test;
  const list = Array.isArray(value) ? value : [];
  if (op === "between") return <div className="col-span-2 flex items-center gap-1.5"><NumberBox label="Lowest" value={list[0] ?? null} onChange={(v) => put([v, list[1] ?? null])} /><span className="text-muted-foreground">and</span><NumberBox label="Highest" value={list[1] ?? null} onChange={(v) => put([list[0] ?? null, v])} /></div>;
  if (op === "in" || op === "notIn") return (
    <div className="col-span-2 max-h-40 space-y-1 overflow-auto rounded-md border border-border p-2" role="group" aria-label="Choices">
      {field.options?.length ? field.options.map((o) => <label key={o.value} className="flex items-center gap-2"><input type="checkbox" checked={list.includes(o.value)} onChange={(e) => put(e.target.checked ? [...list, o.value] : list.filter((v) => v !== o.value))} />{o.label}</label>) : <p className="text-muted-foreground">Nothing to choose from yet.</p>}
    </div>
  );
  if (field.type === "number") return <NumberBox label="Value" value={Array.isArray(value) ? null : value} onChange={put} />;
  if (field.type === "yesno") return <select aria-label="Value" className="w-full min-w-0" value={value === false ? "no" : "yes"} onChange={(e) => put(e.target.value === "yes")}><option value="yes">Yes</option><option value="no">No</option></select>;
  const chosen = value == null || Array.isArray(value) ? "" : String(value);
  if (field.options) return <select aria-label="Value" className="w-full min-w-0" value={chosen} onChange={(e) => put(e.target.value || null)}><option value="">Choose</option>{chosen && !field.options.some((o) => o.value === chosen) ? <option value={chosen}>No longer there</option> : null}{field.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;
  return <Input aria-label="Value" value={chosen} onChange={(e) => put(e.target.value || null)} />;
}

function TestFields({ test, fields, onChange, onRemove }: { test: ConditionTest; fields: Fields; onChange: (t: ConditionTest) => void; onRemove: () => void }) {
  const field = fields.find((f) => f.field === test.field) ?? fields[0]!;
  const ops = field.type === "number" ? NUMBER_OPS : field.type === "yesno" ? (["eq"] as const) : field.options ? LIST_OPS : (["eq", "ne"] as const);
  return (
    <div className="space-y-1.5 rounded-lg border border-border bg-card p-2">
      <div className="flex gap-1.5">
        <select aria-label="Fact" className="min-w-0 flex-1" value={test.field} onChange={(e) => onChange(firstTest(fields.find((f) => f.field === e.target.value)!))}>{fields.map((f) => <option key={f.field} value={f.field}>{f.label}</option>)}</select>
        <Button type="button" size="icon-sm" variant="ghost" aria-label="Remove condition" onClick={onRemove}><Trash2 /></Button>
      </div>
      {field.period ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <select aria-label="Counted over" className="min-w-0 flex-1" value={test.months === undefined ? "year" : "months"} onChange={(e) => { const { months: _, ...rest } = test; onChange(e.target.value === "year" ? rest : { ...rest, months: 12 }); }}><option value="year">This leave year</option><option value="months">A number of months</option></select>
          {test.months === undefined ? null : <span className="flex items-center gap-1.5"><Input aria-label="Months counted" type="number" min={1} max={120} className="w-20" value={test.months || ""} onChange={(e) => onChange({ ...test, months: Math.round(Number(e.target.value)) })} />months</span>}
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-1.5">
        <select aria-label="Compare" className="w-full min-w-0" value={test.op} onChange={(e) => { const op = e.target.value as ConditionOperator; const many = (o: string) => o === "in" || o === "notIn"; onChange({ ...test, op, value: op === "between" || many(op) !== many(test.op) || test.op === "between" ? emptyValue(field, op) : test.value }); }}>{(ops as readonly ConditionOperator[]).map((o) => <option key={o} value={o}>{OPERATOR_TEXT[o]}</option>)}{(ops as readonly ConditionOperator[]).includes(test.op) ? null : <option value={test.op}>{OPERATOR_TEXT[test.op]}</option>}</select>
        <ValueFields test={test} field={field} put={(value) => onChange({ ...test, value })} />
      </div>
    </div>
  );
}

function Group({ condition, fields, inner, onChange }: { condition: Condition; fields: Fields; inner: boolean; onChange: (c: Condition) => void }) {
  const groups = condition.groups ?? [];
  const put = (c: Partial<Condition>) => { const next = { ...condition, ...c }; if (!next.groups?.length) delete next.groups; onChange(next); };
  return (
    <div className="space-y-2">
      {condition.tests.length + groups.length > 1 ? <select aria-label={inner ? "Match in brackets" : "Match"} className="w-full" value={condition.match} onChange={(e) => put({ match: e.target.value as Condition["match"] })}><option value="ALL">All of these are true</option><option value="ANY">Any of these is true</option></select> : null}
      {condition.tests.map((t, i) => <TestFields key={i} test={t} fields={fields} onChange={(next) => put({ tests: condition.tests.map((x, j) => (j === i ? next : x)) })} onRemove={() => put({ tests: condition.tests.filter((_, j) => j !== i) })} />)}
      {groups.map((g, i) => (
        <div key={i} role="group" aria-label={`Brackets ${i + 1}`} className="space-y-2 rounded-lg border-l-2 border-primary/50 bg-muted/50 p-2">
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground"><span>In brackets, judged on their own</span><Button type="button" size="icon-sm" variant="ghost" aria-label="Remove brackets" onClick={() => put({ groups: groups.filter((_, j) => j !== i) })}><Trash2 /></Button></div>
          <Group condition={g} fields={fields} inner onChange={(next) => put({ groups: groups.map((x, j) => (j === i ? next : x)) })} />
        </div>
      ))}
      <div className="flex flex-wrap gap-1.5">
        <Button type="button" size="sm" variant="outline" onClick={() => put({ tests: [...condition.tests, firstTest(fields[0]!)] })}><Plus />Add condition</Button>
        {!inner && condition.tests.length ? <Button type="button" size="sm" variant="ghost" onClick={() => put({ groups: [...groups, { match: condition.match === "ALL" ? "ANY" : "ALL", tests: [firstTest(fields[0]!), firstTest(fields[0]!)] }] })}><Brackets />Add brackets</Button> : null}
      </div>
    </div>
  );
}

export function ConditionEditor({ condition, fields, label, hint, className, onChange }: { condition: Condition | null; fields: Fields; label: string; hint?: string; className?: string; onChange: (c: Condition | null) => void }) {
  return (
    <fieldset className={cn("min-w-0 space-y-2", className)}>
      <legend className="font-medium">{label}</legend>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      <Group condition={condition ?? { match: "ALL", tests: [] }} fields={fields} inner={false} onChange={(next) => onChange(testsIn(next).length ? next : null)} />
    </fieldset>
  );
}
