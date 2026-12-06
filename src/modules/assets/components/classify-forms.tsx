"use client";

import Link from "next/link";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import {
  classifyLocations,
  confirmAssetCategories,
  confirmAssetDepartments,
  type ClassifyFormState,
} from "@/src/modules/assets/actions/classify-records";
import type {
  CategorySection,
  ClassifyAssetRow,
  ClassifyLocationRow,
  DepartmentSection,
} from "@/src/modules/assets/data/get-classification";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { LOCATION_KINDS, LOCATION_KIND_LABELS, isLocationKind } from "@/src/modules/assets/lib/location-tree";

const idle: ClassifyFormState = { status: "idle", message: "" };
const selectClass = "mt-1 flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm";
const labelClass = "text-xs text-muted-foreground";

/**
 * The toast is raised from the action's result, not from an effect: a
 * confirmed group drops out of the refreshed page, so its form unmounts
 * before an effect could run and the officer would see no confirmation.
 */
function useClassifyAction(action: (s: ClassifyFormState, f: FormData) => Promise<ClassifyFormState>) {
  const [, onSubmit, pending] = useKeepValuesFormAction(async (previous: ClassifyFormState, formData: FormData) => {
    const result = await action(previous, formData);
    if (result.status === "error") toast.error(result.message);
    if (result.status === "success") toast.success(result.message);
    return result;
  }, idle);
  return { onSubmit, pending };
}

function AssetChecklist({ assets, checked }: { assets: ClassifyAssetRow[]; checked: boolean }) {
  return (
    <ul className="max-h-64 divide-y divide-border/50 overflow-y-auto rounded-md border border-border/70 text-sm">
      {assets.map((asset) => (
        <li key={asset.id} className="flex items-center gap-2 px-3 py-1.5">
          <input
            type="checkbox"
            name="assetIds"
            value={asset.id}
            defaultChecked={checked}
            className="size-4"
            aria-label={`Include ${asset.assetNumber}`}
          />
          <Link href={`/assets/${asset.id}`} className="font-mono text-xs hover:underline">
            {asset.assetNumber}
          </Link>
          <span className="truncate">{asset.label}</span>
          {asset.holder ? <span className="ml-auto text-xs text-muted-foreground">{asset.holder}</span> : null}
        </li>
      ))}
    </ul>
  );
}

export function CategorySectionForm({ section }: { section: CategorySection }) {
  const { onSubmit, pending } = useClassifyAction(confirmAssetCategories);
  const likely = section.proposal?.confidence === "LIKELY";
  return (
    <form onSubmit={onSubmit} className="grid gap-3 rounded-lg border border-border/70 p-4" data-testid="classify-category">
      <p className="text-sm">
        <span className="font-medium">{section.assets.length}</span> {labelAssetEnum(section.builtIn).toLowerCase()} asset
        {section.assets.length === 1 ? "" : "s"}
        {section.proposal ? (
          <>
            {" "}
            · proposed <span className="font-medium">{section.proposal.label}</span>
            {likely ? "" : " (needs a decision: this built-in category has no single owner)"}
          </>
        ) : (
          " · no category set up for this built-in category yet"
        )}
      </p>
      {section.choices.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Add a category for {labelAssetEnum(section.builtIn)} on{" "}
          <Link href="/assets/setup" className="underline">
            Groups and categories
          </Link>{" "}
          first.
        </p>
      ) : (
        <>
          <AssetChecklist assets={section.assets} checked={likely} />
          <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <label className={labelClass}>
              Category for the ticked assets
              <select name="categoryId" required className={selectClass} defaultValue={section.proposal?.id ?? ""}>
                <option value="" disabled>
                  Choose…
                </option>
                {section.choices.map((choice) => (
                  <option key={choice.id} value={choice.id}>
                    {choice.label}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Confirm category"}
            </Button>
          </div>
          {section.proposal && section.proposal.requiredFields > 0 ? (
            <p className="text-xs text-muted-foreground">
              This category has {section.proposal.requiredFields} required detail
              {section.proposal.requiredFields === 1 ? "" : "s"}; they are asked for the next time each asset is edited.
            </p>
          ) : null}
        </>
      )}
    </form>
  );
}

export function DepartmentSectionForm({
  section,
  options,
}: {
  section: DepartmentSection;
  options: Array<{ id: string; label: string }>;
}) {
  const { onSubmit, pending } = useClassifyAction(confirmAssetDepartments);
  return (
    <form onSubmit={onSubmit} className="grid gap-3 rounded-lg border border-border/70 p-4" data-testid="classify-department">
      <p className="text-sm">
        <span className="font-medium">{section.assets.length}</span> asset{section.assets.length === 1 ? "" : "s"}
        {section.proposal ? (
          <>
            {" "}
            · proposed <span className="font-medium">{section.proposal.label}</span> (the holder&apos;s department)
          </>
        ) : (
          " · not held by anyone with a department: choose one"
        )}
      </p>
      <AssetChecklist assets={section.assets} checked={Boolean(section.proposal)} />
      <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <label className={labelClass}>
          Responsible department for the ticked assets
          <select name="departmentId" required className={selectClass} defaultValue={section.proposal?.id ?? ""}>
            <option value="" disabled>
              Choose…
            </option>
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Confirm department"}
        </Button>
      </div>
    </form>
  );
}

export function LocationClassifyForm({
  rows,
  parents,
}: {
  rows: ClassifyLocationRow[];
  parents: Array<{ id: string; label: string }>;
}) {
  const { onSubmit, pending } = useClassifyAction(classifyLocations);
  return (
    <form onSubmit={onSubmit} className="grid gap-3 rounded-lg border border-border/70 p-4" data-testid="classify-locations">
      <ul className="max-h-72 divide-y divide-border/50 overflow-y-auto rounded-md border border-border/70 text-sm">
        {rows.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-2 px-3 py-1.5">
            <input type="checkbox" name="locationIds" value={row.id} className="size-4" aria-label={`Include ${row.name}`} />
            <Link href={`/assets/locations/${row.id}`} className="hover:underline">
              {row.name}
            </Link>
            <span className="text-xs text-muted-foreground">
              {row.code} · entered as “{row.locationType}”
              {row.kind && isLocationKind(row.kind) ? ` · ${LOCATION_KIND_LABELS[row.kind]}` : ""}
              {row.proposedKind ? ` · proposed ${LOCATION_KIND_LABELS[row.proposedKind]}` : ""}
              {row.parentId ? "" : " · top level"}
            </span>
          </li>
        ))}
      </ul>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="useProposedKinds" defaultChecked className="size-4" />
        Use the proposed type where one is shown
      </label>
      <div className="grid gap-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
        <label className={labelClass}>
          Or set the type
          <select name="kind" className={selectClass} defaultValue="">
            <option value="">Keep / use proposal</option>
            {LOCATION_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {LOCATION_KIND_LABELS[kind]}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          Inside (only for ticked locations still at top level)
          <select name="parentId" className={selectClass} defaultValue="">
            <option value="">Leave where they are</option>
            {parents.map((parent) => (
              <option key={parent.id} value={parent.id}>
                {parent.label}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Classify ticked"}
        </Button>
      </div>
    </form>
  );
}
