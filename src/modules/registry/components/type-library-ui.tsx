"use client";

import Link from "next/link";
import { useState } from "react";
import { PackagePlus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { submitKeepingValues } from "@/src/lib/use-keep-values-form-action";
import { installLibraryTypesAction, type LibraryState } from "@/src/modules/registry/actions/registry-config-actions";
import { HINT, useToastAction } from "@/src/modules/registry/components/ui";
import { RECORD_KIND_LABELS } from "@/src/modules/registry/lib/registry-rules";
import {
  LIBRARY_CATEGORIES,
  LIBRARY_CATEGORY_LABELS,
  STARTER_PROFILES,
  STARTER_PROFILE_DETAILS,
  TYPE_LIBRARY,
  type StarterProfile,
} from "@/src/modules/registry/lib/type-library";

const IDLE: LibraryState = { status: "idle", message: "" };

/** Choose a starter profile: its types are added switched off. */
export function ProfilePicker({ existing }: { existing: readonly string[] }) {
  const [profile, setProfile] = useState<StarterProfile>("SME");
  const [, action, pending] = useToastAction(installLibraryTypesAction, IDLE);
  const details = STARTER_PROFILE_DETAILS[profile];
  const fresh = details.codes.filter((code) => !existing.includes(code));
  return (
    <form onSubmit={submitKeepingValues(action)} className="space-y-4" data-testid="profile-picker">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {STARTER_PROFILES.map((key) => (
          <label key={key} className="flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5">
            <input type="radio" name="profile" value={key} checked={profile === key} onChange={() => setProfile(key)} className="mt-1" />
            <span>
              <span className="font-medium">{STARTER_PROFILE_DETAILS[key].label}</span>
              <span className={HINT}>{STARTER_PROFILE_DETAILS[key].hint}</span>
            </span>
          </label>
        ))}
      </div>
      {details.codes.length > 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="profile-summary">
          {details.codes.length} types: {details.codes.map((code) => TYPE_LIBRARY.find((row) => row.code === code)?.name ?? code).join(", ")}.
          {fresh.length < details.codes.length ? ` ${details.codes.length - fresh.length} already set up and left as they are.` : ""}
        </p>
      ) : null}
      {details.codes.length > 0 ? (
        <Button type="submit" disabled={pending || fresh.length === 0}>
          <PackagePlus />
          {pending ? "Adding…" : fresh.length === 0 ? "All added" : `Add ${fresh.length} type${fresh.length === 1 ? "" : "s"} switched off`}
        </Button>
      ) : null}
    </form>
  );
}

/** The whole library, by category: tick types to add them switched off. */
export function LibraryPicker({ existing }: { existing: readonly string[] }) {
  const [ticked, setTicked] = useState<string[]>([]);
  const [, action, pending] = useToastAction(installLibraryTypesAction, IDLE, (result) => {
    if (result.status === "success") setTicked([]);
  });
  const toggle = (code: string) => setTicked((now) => (now.includes(code) ? now.filter((c) => c !== code) : [...now, code]));
  return (
    <form onSubmit={submitKeepingValues(action)} className="space-y-5" data-testid="type-library">
      {LIBRARY_CATEGORIES.map((category) => (
        <fieldset key={category} className="space-y-2">
          <legend className="text-sm font-semibold">{LIBRARY_CATEGORY_LABELS[category]}</legend>
          <ul className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
            {TYPE_LIBRARY.filter((row) => row.category === category).map((row) => {
              const added = existing.includes(row.code);
              return (
                <li key={row.code} className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="code"
                    value={row.code}
                    aria-label={row.name}
                    disabled={added}
                    checked={added || ticked.includes(row.code)}
                    onChange={() => toggle(row.code)}
                    className="mt-1"
                  />
                  <span className="min-w-0">
                    <span className="font-medium">{row.name}</span> <span className="font-mono text-xs text-muted-foreground">{row.code}</span>{" "}
                    {added ? <Badge variant="outline">Added</Badge> : null}
                    {row.recordKind !== "GENERAL" ? <Badge variant="outline">{RECORD_KIND_LABELS[row.recordKind].label}</Badge> : null}
                    {row.external ? <Badge variant="outline">Registered, not issued</Badge> : null}
                    <span className={HINT}>
                      {row.description}{" "}
                      {added ? null : (
                        <Link href={`/settings/registry/types/new?template=${row.code}`} className="text-primary underline">
                          Set up with changes
                        </Link>
                      )}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </fieldset>
      ))}
      <div className="sticky bottom-0 flex items-center gap-3 border-t bg-background py-3">
        <Button type="submit" disabled={pending || ticked.length === 0}>
          <PackagePlus />
          {pending ? "Adding…" : ticked.length ? `Add ${ticked.length} switched off` : "Tick types to add"}
        </Button>
        <span className="text-xs text-muted-foreground">Each is added switched off, numbered like CODE/2026/001, for you to rename, adjust and switch on.</span>
      </div>
    </form>
  );
}
