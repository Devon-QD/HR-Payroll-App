"use client";

import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";

import { HINT, LABEL } from "@/src/modules/registry/components/ui";

export type AssignablePerson = {
  id: string;
  name: string;
  email: string;
  departmentId: string | null;
  departmentName: string | null;
};

type Option = { id: string; name: string };

/**
 * "Who can use it?" on the reference type form: everyone who issues
 * references, or only the departments and people chosen here. Submits
 * `issuingDepartmentIds` and `issuingUserIds`; nothing chosen means everyone.
 */
export function TypeAssigneesPicker({
  departments,
  people,
  initialDepartmentIds,
  initialUserIds,
  typeName,
}: {
  departments: Option[];
  people: AssignablePerson[];
  initialDepartmentIds: string[];
  initialUserIds: string[];
  typeName: string;
}) {
  const [limited, setLimited] = useState(initialDepartmentIds.length > 0 || initialUserIds.length > 0);
  const [departmentIds, setDepartmentIds] = useState<Set<string>>(() => new Set(initialDepartmentIds));
  const [userIds, setUserIds] = useState<Set<string>>(() => new Set(initialUserIds));
  const [query, setQuery] = useState("");

  const toggle = (set: Set<string>, id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };

  const byId = useMemo(() => new Map(people.map((person) => [person.id, person])), [people]);
  const chosenPeople = [...userIds].map((id) => byId.get(id)).filter((person): person is AssignablePerson => Boolean(person));
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    return people
      .filter((person) => !userIds.has(person.id))
      .filter((person) =>
        [person.name, person.email, person.departmentName ?? ""].some((text) => text.toLowerCase().includes(needle)),
      )
      .slice(0, 8);
  }, [people, query, userIds]);

  const fromDepartments = people.filter((person) => person.departmentId && departmentIds.has(person.departmentId)).length;
  const extra = chosenPeople.filter((person) => !(person.departmentId && departmentIds.has(person.departmentId))).length;
  const nothingChosen = departmentIds.size === 0 && userIds.size === 0;
  const name = typeName || "this type";

  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="sr-only">Who can use it</legend>
        <div className="flex flex-wrap gap-2" role="radiogroup">
          {[
            { value: false, label: "Everyone who issues references" },
            { value: true, label: "Only chosen departments and people" },
          ].map((option) => (
            <label
              key={String(option.value)}
              className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${
                limited === option.value
                  ? "border-primary bg-primary/10 font-medium text-primary"
                  : "border-border bg-card hover:bg-muted"
              }`}
            >
              <input
                type="radio"
                name="assignMode"
                checked={limited === option.value}
                onChange={() => setLimited(option.value)}
                className="sr-only"
              />
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>

      {limited ? (
        <>
          {[...departmentIds].map((id) => (
            <input key={id} type="hidden" name="issuingDepartmentIds" value={id} />
          ))}
          {[...userIds].map((id) => (
            <input key={id} type="hidden" name="issuingUserIds" value={id} />
          ))}

          <fieldset className="space-y-2">
            <legend className={LABEL}>Departments</legend>
            <p className="text-xs text-muted-foreground">Everyone in a ticked department can use {name}.</p>
            {departments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No departments are set up yet.</p>
            ) : (
              <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                {departments.map((department) => (
                  <label key={department.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={departmentIds.has(department.id)}
                      onChange={() => setDepartmentIds((current) => toggle(current, department.id))}
                    />
                    {department.name}
                  </label>
                ))}
              </div>
            )}
          </fieldset>

          <div className="space-y-2">
            <label className={LABEL} htmlFor="assign-person-search">
              People
              <span className={HINT}>Add anyone else who should use {name}, from any department.</span>
            </label>
            {chosenPeople.length > 0 ? (
              <ul className="flex flex-wrap gap-2" aria-label="People chosen">
                {chosenPeople.map((person) => {
                  const covered = person.departmentId !== null && departmentIds.has(person.departmentId);
                  return (
                    <li
                      key={person.id}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/60 py-1 pl-3 pr-1 text-sm"
                    >
                      <span>
                        {person.name}
                        <span className="text-muted-foreground">
                          {" · "}
                          {covered ? "already in a ticked department" : (person.departmentName ?? "no department")}
                        </span>
                      </span>
                      <button
                        type="button"
                        className="rounded-full p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                        aria-label={`Remove ${person.name}`}
                        onClick={() => setUserIds((current) => toggle(current, person.id))}
                      >
                        <X className="size-3.5" aria-hidden />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <input
                id="assign-person-search"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    if (matches[0]) {
                      setUserIds((current) => toggle(current, matches[0].id));
                      setQuery("");
                    }
                  }
                }}
                placeholder="Search by name, email or department"
                autoComplete="off"
                className="h-10 w-full rounded-lg border border-input bg-card pl-9 pr-3 text-sm"
              />
            </div>
            {query.trim() ? (
              matches.length > 0 ? (
                <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card" aria-label="Matching people">
                  {matches.map((person) => (
                    <li key={person.id}>
                      <button
                        type="button"
                        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted"
                        onClick={() => {
                          setUserIds((current) => toggle(current, person.id));
                          setQuery("");
                        }}
                      >
                        <span>
                          {person.name}
                          <span className="block text-xs text-muted-foreground">{person.email}</span>
                        </span>
                        <span className="text-xs text-muted-foreground">{person.departmentName ?? "No department"}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">No one matches “{query.trim()}”.</p>
              )
            ) : null}
          </div>

          {nothingChosen ? (
            <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
              Tick a department or add a person. With nothing chosen, everyone who issues references can use {name}.
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              Only {describe(fromDepartments, departmentIds.size, extra)} can use {name}. Registry administrators can too, to
              look after it. No one else sees it in their list.
            </p>
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Anyone allowed to issue references can use {name}.</p>
      )}
    </div>
  );
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

function describe(fromDepartments: number, departmentCount: number, extra: number): string {
  const parts: string[] = [];
  if (departmentCount > 0) {
    parts.push(
      `the ${plural(fromDepartments, "person", "people")} in ${departmentCount === 1 ? "the ticked department" : `the ${departmentCount} ticked departments`}`,
    );
  }
  if (extra > 0) parts.push(departmentCount > 0 ? plural(extra, "other person", "other people") : plural(extra, "person", "people"));
  return parts.join(" and ");
}
