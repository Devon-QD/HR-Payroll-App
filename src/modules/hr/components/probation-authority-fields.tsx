"use client";

import { useState } from "react";
import { Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  PROBATION_AUTHORITY_LABELS,
  PROBATION_AUTHORITY_TYPES,
} from "@/src/modules/hr/lib/probation-decision";
import { searchLinkableReferencesAction } from "@/src/modules/registry/actions/registry-link-actions";
import { HitList, useSearch, type Hit } from "@/src/modules/registry/components/registry-links-ui";
import { CONTROL, ERROR, HINT, LABEL } from "@/src/modules/registry/components/ui";

export type AuthorityValues = {
  authorityType: string | null;
  authorityNumber: string | null;
  authorityDate: string | null;
};

/** Note / Board decision / letter number: typed, or picked from the Registry. */
export function ProbationAuthorityFields({
  values,
  fieldErrors,
  canUseRegistry,
  today,
}: {
  values?: AuthorityValues;
  fieldErrors?: Record<string, string>;
  canUseRegistry: boolean;
  today: string;
}) {
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Hit | null>(null);
  const { hits, busy } = useSearch(
    async (q) =>
      (await searchLinkableReferencesAction(q))
        .filter((row) => row.reference !== "Draft")
        .map((row) => ({ id: row.id, label: row.reference, secondary: row.subject })),
    picking ? query : "",
    "probation-authority",
  );

  return (
    <div className="grid gap-5 md:grid-cols-3">
      <input type="hidden" name="registryRecordId" value={picked?.id ?? ""} />
      <label className={LABEL}>
        Type
        <select name="authorityType" className={CONTROL} defaultValue={values?.authorityType ?? ""}>
          <option value="">None yet</option>
          {PROBATION_AUTHORITY_TYPES.map((type) => (
            <option key={type} value={type}>
              {PROBATION_AUTHORITY_LABELS[type]}
            </option>
          ))}
        </select>
        {fieldErrors?.authorityType ? <span className={ERROR}>{fieldErrors.authorityType}</span> : null}
      </label>

      <div>
        <label className={LABEL}>
          Number
          {picked ? (
            <Input value={picked.label} readOnly className="mt-1.5 h-10" />
          ) : (
            <Input
              name="authorityNumber"
              defaultValue={values?.authorityNumber ?? ""}
              maxLength={120}
              className="mt-1.5 h-10"
              autoComplete="off"
              aria-invalid={Boolean(fieldErrors?.authorityNumber)}
            />
          )}
        </label>
        {fieldErrors?.authorityNumber ? <span className={ERROR}>{fieldErrors.authorityNumber}</span> : null}
        {picked ? (
          <span className={HINT}>
            From the Registry: {picked.secondary}{" "}
            <button type="button" className="font-medium text-foreground underline underline-offset-4" onClick={() => setPicked(null)}>
              Type it instead
            </button>
          </span>
        ) : canUseRegistry ? (
          <Button type="button" variant="link" size="sm" className="mt-1 h-auto px-0" onClick={() => setPicking((open) => !open)}>
            {picking ? "Close Registry search" : "Find it in the Registry"}
          </Button>
        ) : null}
      </div>

      <label className={LABEL}>
        Date <span className="font-normal text-muted-foreground">(optional)</span>
        <Input name="authorityDate" type="date" max={today} defaultValue={values?.authorityDate ?? ""} className="mt-1.5 h-10" />
        {fieldErrors?.authorityDate ? <span className={ERROR}>{fieldErrors.authorityDate}</span> : null}
      </label>

      {picking && !picked ? (
        <div className="space-y-2 md:col-span-3">
          <label className={LABEL}>
            Registry number or subject
            <span className="relative mt-1.5 block">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.preventDefault();
                }}
                className="h-10 pl-9"
                autoComplete="off"
              />
            </span>
          </label>
          <HitList
            hits={hits}
            chosen=""
            onChoose={(id) => {
              setPicked(hits.find((hit) => hit.id === id) ?? null);
              setPicking(false);
              setQuery("");
            }}
            busy={busy}
            empty={query.trim().length < 2 ? "Type at least 2 characters." : "No references found."}
          />
        </div>
      ) : null}
    </div>
  );
}
