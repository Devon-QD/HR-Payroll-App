"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { LifecycleKind } from "@/src/core/lifecycle/requirement-catalogue";
import { CalmCard } from "@/src/components/record/detail";
import { FieldHint, FieldLabel } from "@/src/components/ui/field";
import { humanizeEnum } from "@/src/lib/format";
import { useChange } from "@/src/modules/governance/components/use-change";
import { publishLifecycleTemplate, retireLifecycleTemplate } from "@/src/modules/hr/actions/manage-lifecycle-tasks";
import { emptyTask, LifecycleTaskFields } from "@/src/modules/hr/components/lifecycle-task-fields";
import type { OwnerOptions } from "@/src/modules/hr/data/get-lifecycle-case-views";
import { CODE_REQUIREMENTS, isMilestone, validateTemplate, type TemplateTaskInput } from "@/src/modules/hr/lib/lifecycle-task-rules";

export type EditableTemplate = { id: string | null; kind: LifecycleKind; name: string; version: number; isDefault: boolean; match: string | null; tasks: TemplateTaskInput[] };

export function LifecycleTemplateEditor({ template, steps, matches, owners }: {
  template: EditableTemplate;
  /** Built-in steps this kind of template can use. */
  steps: { code: string; label: string }[];
  matches: readonly string[];
  owners: OwnerOptions;
}) {
  const router = useRouter();
  const change = useChange();
  const { kind } = template;
  const [name, setName] = useState(template.name);
  const [match, setMatch] = useState(template.match);
  const [isDefault, setDefault] = useState(template.isDefault);
  const [tasks, setTasks] = useState(template.tasks);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [retiring, setRetiring] = useState(false);
  const changed = JSON.stringify([name, match, isDefault, tasks]) !== JSON.stringify([template.name, template.match, template.isDefault, template.tasks]);
  const problems = [...new Set(validateTemplate(kind, name, tasks))];
  const unused = steps.filter((s) => !tasks.some((t) => t.code === s.code));

  const move = (i: number, by: number) => { const next = [...tasks]; [next[i], next[i + by]] = [next[i + by]!, next[i]!]; setTasks(next); };
  const remove = (key: string) => setTasks(tasks.filter((t) => t.taskKey !== key).map((t) => ({ ...t, dependsOn: t.dependsOn.filter((k) => k !== key) })));
  const add = (code: string | null) => {
    const step = steps.find((s) => s.code === code);
    const key = code ?? `own_${crypto.randomUUID().slice(0, 12)}`;
    setTasks([...tasks, { ...emptyTask(key), ...(step ? { code: step.code, label: step.label, requirementKeys: CODE_REQUIREMENTS[step.code] ?? [], neededBy: isMilestone(kind, { code: step.code }) ? "MILESTONE" as const : "COMPLETION" as const } : {}) }]);
    setOpenKey(key);
  };
  const owner = (t: TemplateTaskInput) => t.ownerKind === "EMPLOYEE" ? "The employee" : t.ownerKind ? ((t.ownerKind === "ROLE" ? owners.roles : owners.departments).find((o) => o.id === t.ownerId)?.name ?? "Nobody chosen") : "HR officer on the case";

  return (
    <fieldset disabled={change.pending} className="space-y-5">
      <CalmCard title="When it is used">
        <div className="grid gap-4 sm:grid-cols-2">
          <div><FieldLabel htmlFor="template-name">Name</FieldLabel><Input id="template-name" className="mt-1.5" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div>
            <FieldLabel htmlFor="template-match">{kind === "onboarding" ? "For this kind of start" : "For this reason for leaving"}</FieldLabel>
            <select id="template-match" className="mt-1.5 w-full" value={match ?? ""} onChange={(e) => setMatch(e.target.value || null)}>
              <option value="">Only when chosen by hand</option>
              {matches.map((m) => <option key={m} value={m}>{humanizeEnum(m)}</option>)}
            </select>
          </div>
          <label className="flex items-start gap-2 text-sm sm:col-span-2">
            <input type="checkbox" className="mt-0.5" checked={isDefault} disabled={template.isDefault} onChange={(e) => setDefault(e.target.checked)} />
            <span>Standard template<span className="block text-xs text-muted-foreground">{template.isDefault ? "To change this, choose another template as the standard one." : "Used when no other template matches."}</span></span>
          </label>
        </div>
      </CalmCard>
      <CalmCard title="Tasks">
        <ol className="space-y-2">
          {tasks.map((t, i) => {
            const open = openKey === t.taskKey;
            return (
              <li key={t.taskKey} className="rounded-lg border border-border px-3 py-2" data-testid="template-task">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="w-5 text-muted-foreground tabular-nums">{i + 1}</span>
                  <span className="min-w-0 flex-1 basis-48">
                    <span className="font-medium">{t.label || "New task"}</span>
                    <span className="block text-xs text-muted-foreground">
                      {[owner(t), t.requirementKeys.length ? "closes by itself" : null, t.needsCheck ? "checked by someone else" : null, t.dependsOn.length ? `waits for ${t.dependsOn.length}` : null].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  {!t.mandatory ? <Badge variant="outline">Optional</Badge> : null}
                  <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move ${t.label} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp /></Button>
                  <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move ${t.label} down`} disabled={i === tasks.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
                  <Button type="button" size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpenKey(open ? null : t.taskKey)}>{open ? "Close" : "Edit"}</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => remove(t.taskKey)}>Remove</Button>
                </div>
                {open ? <div className="mt-3 border-t border-border pt-4 pb-2"><LifecycleTaskFields kind={kind} task={t} owners={owners} others={tasks.filter((o) => o.taskKey !== t.taskKey)} onChange={(next) => setTasks(tasks.map((o) => (o.taskKey === t.taskKey ? next : o)))} /></div> : null}
              </li>
            );
          })}
        </ol>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => add(null)}>Add your own task</Button>
          {unused.map((s) => <Button key={s.code} type="button" size="sm" variant="ghost" onClick={() => add(s.code)}>Add “{s.label}”</Button>)}
        </div>
      </CalmCard>
      <div className="space-y-3">
        {changed && problems.length ? <ul role="status" className="list-disc space-y-1 pl-5 text-sm text-destructive">{problems.slice(0, 5).map((p) => <li key={p}>{p}</li>)}</ul> : null}
        {change.error ? <p role="alert" className="text-sm text-destructive">{change.error}</p> : null}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" disabled={!changed || problems.length > 0} onClick={() => change.run(() => publishLifecycleTemplate({ id: template.id, kind, name, match, isDefault, tasks, expectedVersion: template.version }), (r) => { if (r.ok && !template.id) router.replace(`/people/lifecycle/templates/${r.id}`); })}>
            {change.pending ? "Publishing…" : template.id ? `Publish version ${template.version + 1}` : "Publish"}
          </Button>
          {template.id && !template.isDefault ? (
            retiring ? (
              <>
                <span className="text-sm">Stop using this template?</span>
                <Button type="button" variant="destructive" onClick={() => change.run(() => retireLifecycleTemplate(template.id!), (r) => { if (r.ok) router.replace("/people/lifecycle/templates"); })}>Stop using it</Button>
                <Button type="button" variant="ghost" onClick={() => setRetiring(false)}>Keep it</Button>
              </>
            ) : <Button type="button" variant="ghost" onClick={() => setRetiring(true)}>Stop using</Button>
          ) : null}
        </div>
        <FieldHint className="mt-0">Cases already open keep the tasks they have. New cases use the new version.</FieldHint>
      </div>
    </fieldset>
  );
}
