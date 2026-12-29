"use client";

import { useState } from "react";
import { toast } from "sonner";

import { DETAIL_KEYS, DETAIL_LABELS, type DetailKey } from "@/src/modules/assets/lib/must-have";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  addAssetGroupMember,
  addStarterAssetSetup,
  createAssetCategory,
  addStarterClassifications,
  applyAssetFieldTemplate,
  createAssetField,
  createClassification,
  setCategoryClassificationDefaults,
  setCategoryMustHave,
  updateClassification,
  createAssetGroup,
  endAssetGroupMember,
  updateAssetCategory,
  updateAssetField,
  updateAssetGroup,
  type AssetSetupFormState,
} from "@/src/modules/assets/actions/manage-asset-setup";
import type { AssetSetupCategory, AssetSetupGroup } from "@/src/modules/assets/data/get-asset-categories";
import { ASSET_CATEGORIES, labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { ASSET_FIELD_TEMPLATES } from "@/src/modules/assets/lib/asset-field-templates";
import {
  CLASSIFICATION_DEFAULT_FIELD,
  CLASSIFICATION_KINDS,
  CLASSIFICATION_KIND_LABELS,
  classificationChoices,
  type ClassificationKind,
  type ClassificationOption,
} from "@/src/modules/assets/lib/asset-classification-lists";
import {
  ASSET_FIELD_TYPES,
  ASSET_FIELD_TYPE_LABELS,
  FIELD_ENTRY_LEVELS,
  FIELD_ENTRY_LEVEL_LABELS,
  type FieldEntryLevel,
  type FieldDefinition,
} from "@/src/modules/assets/lib/asset-fields";
import {
  ASSET_GROUP_MEMBER_ROLES,
  ASSET_GROUP_MEMBER_ROLE_LABELS,
} from "@/src/modules/assets/lib/asset-groups";
import { RemoveRecordButton } from "@/src/modules/admin/components/remove-record-button";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";

const initialState: AssetSetupFormState = { status: "idle", message: "" };

type Option = { id: string; label: string };

const selectClass = "mt-1 flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm";
const labelClass = "text-xs text-muted-foreground";

/**
 * Form with toast feedback; resets after a successful create. The toast is
 * raised from the action's result, not from an effect: some forms (the
 * suggested set) leave the refreshed page on success, so an effect would
 * never run and nothing would confirm the change.
 */
function useSetupAction(
  action: (state: AssetSetupFormState, formData: FormData) => Promise<AssetSetupFormState>,
  /** Clear the form after a save. False when it edits something saved already. */
  resetOnSuccess = true,
) {
  const [state, formAction, pending] = useKeepValuesFormAction(
    async (previous: AssetSetupFormState, formData: FormData) => {
      const result = await action(previous, formData);
      if (result.status === "error") toast.error(result.message);
      if (result.status === "success" && result.message) toast.success(result.message);
      return result;
    },
    initialState,
    { resetOnSuccess },
  );
  return { state, formAction, pending };
}

export function StarterSetupForm() {
  const { formAction, pending } = useSetupAction(addStarterAssetSetup);
  return (
    <form onSubmit={formAction}>
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? "Adding…" : "Add suggested groups and categories"}
      </Button>
    </form>
  );
}

export function NewGroupForm() {
  const { formAction, pending } = useSetupAction(createAssetGroup);
  return (
    <form onSubmit={formAction} className="grid gap-3 @xl:grid-cols-[10rem_1fr_1fr_auto] @xl:items-end">
      <label className={labelClass}>
        Code
        <Input name="code" required placeholder="e.g. ICT" className="mt-1 uppercase" />
      </label>
      <label className={labelClass}>
        Name
        <Input name="name" required placeholder="e.g. ICT" className="mt-1" />
      </label>
      <label className={labelClass}>
        Description
        <Input name="description" className="mt-1" />
      </label>
      <Button type="submit" disabled={pending}>
        {pending ? "Adding…" : "Add group"}
      </Button>
    </form>
  );
}

export function EditGroupForm({ group }: { group: AssetSetupGroup }) {
  const { formAction, pending } = useSetupAction(updateAssetGroup, false);
  return (
    <form onSubmit={formAction} className="grid gap-3 @xl:grid-cols-[1fr_1fr_auto_auto] @xl:items-end">
      <input type="hidden" name="id" value={group.id} />
      <label className={labelClass}>
        Name
        <Input name="name" required defaultValue={group.name} className="mt-1" />
      </label>
      <label className={labelClass}>
        Description
        <Input name="description" defaultValue={group.description ?? ""} className="mt-1" />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="isActive" defaultChecked={group.isActive} className="size-4" />
        Active
      </label>
      <span className="flex items-center gap-1">
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
        <RemoveRecordButton kind="assetManagementGroup" id={group.id} name={group.name} iconOnly />
      </span>
    </form>
  );
}

export function AddMemberForm({ groupId, users }: { groupId: string; users: Option[] }) {
  const { formAction, pending } = useSetupAction(addAssetGroupMember);
  return (
    <form onSubmit={formAction} className="grid gap-3 @xl:grid-cols-[1fr_10rem_10rem_auto] @xl:items-end">
      <input type="hidden" name="groupId" value={groupId} />
      <label className={labelClass}>
        Person
        <select name="userId" required className={selectClass} defaultValue="">
          <option value="" disabled>
            Choose a person
          </option>
          {users.map((user) => (
            <option key={user.id} value={user.id}>
              {user.label}
            </option>
          ))}
        </select>
      </label>
      <label className={labelClass}>
        As
        <select name="memberRole" className={selectClass} defaultValue="OFFICER">
          {ASSET_GROUP_MEMBER_ROLES.map((role) => (
            <option key={role} value={role}>
              {ASSET_GROUP_MEMBER_ROLE_LABELS[role]}
            </option>
          ))}
        </select>
      </label>
      <label className={labelClass}>
        Until (optional)
        <Input type="date" name="effectiveUntil" className="mt-1" />
      </label>
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Adding…" : "Add member"}
      </Button>
    </form>
  );
}

export function EndMemberForm({ memberId }: { memberId: string }) {
  const { formAction, pending } = useSetupAction(endAssetGroupMember);
  return (
    <form onSubmit={formAction} className="flex items-center gap-2">
      <input type="hidden" name="memberId" value={memberId} />
      <Input
        name="reason"
        required
        minLength={3}
        placeholder="Reason"
        aria-label="Reason for ending the membership"
        className="h-8 w-32"
      />
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        {pending ? "Ending…" : "End"}
      </Button>
    </form>
  );
}

function CategoryFields({
  category,
  categories,
  groups,
}: {
  category?: AssetSetupCategory;
  categories: AssetSetupCategory[];
  groups: Option[];
}) {
  return (
    <>
      <label className={labelClass}>
        Name
        <Input name="name" required defaultValue={category?.name ?? ""} className="mt-1" />
      </label>
      <label className={labelClass}>
        Inside (optional)
        <select name="parentId" className={selectClass} defaultValue={category?.parentId ?? ""}>
          <option value="">Top level</option>
          {categories
            .filter((c) => c.isActive && c.id !== category?.id)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {"  ".repeat(c.depth)}
                {c.name}
              </option>
            ))}
        </select>
      </label>
      <label className={labelClass}>
        Managed by
        <select
          name="managementGroupId"
          className={selectClass}
          defaultValue={category?.groupId ?? ""}
        >
          <option value="">{category?.parentId ? "Same as the parent" : "No group yet"}</option>
          {groups.map((group) => (
            <option key={group.id} value={group.id}>
              {group.label}
            </option>
          ))}
        </select>
      </label>
      <label className={`${labelClass} @xl:col-span-2`}>
        Description
        <Input name="description" defaultValue={category?.description ?? ""} className="mt-1" />
      </label>
    </>
  );
}

export function NewCategoryForm({
  categories,
  groups,
}: {
  categories: AssetSetupCategory[];
  groups: Option[];
}) {
  const { formAction, pending } = useSetupAction(createAssetCategory);
  const usedLegacy = new Set(categories.map((c) => c.legacyCategory).filter(Boolean));
  return (
    <form onSubmit={formAction} className="grid gap-3 @xl:grid-cols-3 @xl:items-end" data-testid="new-category-form">
      <CategoryFields categories={categories} groups={groups} />
      <details className="@xl:col-span-3">
        <summary className="cursor-pointer text-sm text-muted-foreground">More options</summary>
        <div className="mt-3 grid gap-3 @xl:grid-cols-2">
          <label className={labelClass}>
            Code (optional)
            <Input name="code" placeholder="Made from the name, e.g. COPIERS" className="mt-1 uppercase" />
          </label>
          <label className={labelClass}>
            Stands for built-in category (optional)
            <select name="legacyCategory" className={selectClass} defaultValue="">
              <option value="">None</option>
              {ASSET_CATEGORIES.filter((code) => !usedLegacy.has(code)).map((code) => (
                <option key={code} value={code}>
                  {labelAssetEnum(code)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </details>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Adding…" : "Add category"}
        </Button>
      </div>
    </form>
  );
}

export function EditCategoryForm({
  category,
  categories,
  groups,
}: {
  category: AssetSetupCategory;
  categories: AssetSetupCategory[];
  groups: Option[];
}) {
  const { formAction, pending } = useSetupAction(updateAssetCategory, false);
  return (
    <form onSubmit={formAction} className="grid gap-3 @xl:grid-cols-3 @xl:items-end">
      <input type="hidden" name="id" value={category.id} />
      <CategoryFields category={category} categories={categories} groups={groups} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="isActive" defaultChecked={category.isActive} className="size-4" />
        Active (offered when registering)
      </label>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {pending ? "Saving…" : "Save category"}
        </Button>
        <RemoveRecordButton kind="assetCategory" id={category.id} name={category.name} iconOnly />
      </div>
    </form>
  );
}

export function NewFieldForm({ categoryId }: { categoryId: string }) {
  const { formAction, pending } = useSetupAction(createAssetField);
  const [fieldType, setFieldType] = useState("TEXT");
  return (
    <form onSubmit={formAction} className="grid gap-3 @xl:grid-cols-4 @xl:items-end">
      <input type="hidden" name="categoryDefinitionId" value={categoryId} />
      <label className={labelClass}>
        Label
        <Input name="label" required placeholder="e.g. RAM (GB)" className="mt-1" />
      </label>
      <label className={labelClass}>
        Key
        <Input name="key" required placeholder="e.g. ram_gb" className="mt-1 lowercase" />
      </label>
      <label className={labelClass}>
        Type
        <select
          name="fieldType"
          className={selectClass}
          value={fieldType}
          onChange={(event) => setFieldType(event.target.value)}
        >
          {ASSET_FIELD_TYPES.map((type) => (
            <option key={type} value={type}>
              {ASSET_FIELD_TYPE_LABELS[type]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="required" className="size-4" />
        Required
      </label>
      <EntryLevelSelect defaultValue="STANDARD" />
      {fieldType === "NUMBER" ? (
        <label className={labelClass}>
          Unit (optional)
          <Input name="unit" maxLength={20} placeholder="e.g. GB" className="mt-1" />
        </label>
      ) : null}
      {fieldType === "SELECT" ? (
        <label className={`${labelClass} @xl:col-span-2`}>
          Options (one per line)
          <Textarea name="options" rows={3} className="mt-1" />
        </label>
      ) : null}
      <label className={`${labelClass} @xl:col-span-2`}>
        Help text (optional)
        <Input name="helpText" className="mt-1" />
      </label>
      <div>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Adding…" : "Add field"}
        </Button>
      </div>
    </form>
  );
}

export function EditFieldForm({ field }: { field: FieldDefinition }) {
  const { formAction, pending } = useSetupAction(updateAssetField, false);
  return (
    <form onSubmit={formAction} className="grid gap-3 @xl:grid-cols-4 @xl:items-end">
      <input type="hidden" name="id" value={field.id} />
      <label className={labelClass}>
        Label
        <Input name="label" required defaultValue={field.label} className="mt-1" />
      </label>
      <label className={`${labelClass} @xl:col-span-2`}>
        Help text
        <Input name="helpText" defaultValue={field.helpText ?? ""} className="mt-1" />
      </label>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="required" defaultChecked={field.required} className="size-4" />
          Required
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="isActive" defaultChecked={field.isActive} className="size-4" />
          Active
        </label>
      </div>
      <EntryLevelSelect defaultValue={field.entryLevel ?? "STANDARD"} />
      {field.fieldType === "NUMBER" ? (
        <label className={labelClass}>
          Unit (optional)
          <Input name="unit" maxLength={20} defaultValue={field.unit ?? ""} placeholder="e.g. GB" className="mt-1" />
        </label>
      ) : null}
      {field.fieldType === "SELECT" ? (
        <label className={`${labelClass} @xl:col-span-2`}>
          Options (one per line)
          <Textarea name="options" rows={3} defaultValue={field.options.join("\n")} className="mt-1" />
        </label>
      ) : null}
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {pending ? "Saving…" : "Save field"}
        </Button>
        <RemoveRecordButton kind="assetField" id={field.id} name={field.label} iconOnly />
      </div>
    </form>
  );
}

/** Which add form shows the field. A required field is always on Standard Add (the server enforces it). */
function EntryLevelSelect({ defaultValue }: { defaultValue: FieldEntryLevel }) {
  return (
    <label className={labelClass}>
      Shown on
      <select name="entryLevel" defaultValue={defaultValue} className={selectClass}>
        {FIELD_ENTRY_LEVELS.map((level) => (
          <option key={level} value={level}>
            {FIELD_ENTRY_LEVEL_LABELS[level]}
          </option>
        ))}
      </select>
      <span className="mt-1 block text-xs font-normal text-muted-foreground">Required fields always show on Standard Add.</span>
    </label>
  );
}

/** Adds a starter template's details to the category; existing fields are left alone. */
export function ApplyFieldTemplateForm({ categoryId }: { categoryId: string }) {
  const { formAction, pending } = useSetupAction(applyAssetFieldTemplate);
  return (
    <form onSubmit={formAction} className="grid gap-3 @xl:grid-cols-[minmax(0,1fr)_auto] @xl:items-end" data-testid="field-template-form">
      <input type="hidden" name="categoryDefinitionId" value={categoryId} />
      <label className={labelClass}>
        Template
        <select name="templateCode" required defaultValue="" className={selectClass}>
          <option value="" disabled>
            Choose a template
          </option>
          {ASSET_FIELD_TEMPLATES.map((template) => (
            <option key={template.code} value={template.code}>
              {template.name} ({template.fields.map((field) => field.label).join(", ")})
            </option>
          ))}
        </select>
      </label>
      <div>
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {pending ? "Adding…" : "Add these details"}
        </Button>
      </div>
    </form>
  );
}

// ── Classification lists (phase C) ────────────────────────────────────────

export function StarterClassificationsForm() {
  const { formAction, pending } = useSetupAction(addStarterClassifications);
  return (
    <form onSubmit={formAction}>
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? "Adding…" : "Add suggested values"}
      </Button>
    </form>
  );
}

export function NewClassificationForm({ kind }: { kind: ClassificationKind }) {
  const { formAction, pending } = useSetupAction(createClassification);
  return (
    <form onSubmit={formAction} className="grid gap-3 @xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] @xl:items-end">
      <input type="hidden" name="kind" value={kind} />
      <label className={labelClass}>
        Name
        <Input name="label" required minLength={2} maxLength={80} className="mt-1" />
      </label>
      <label className={labelClass}>
        Description (optional)
        <Input name="description" maxLength={200} className="mt-1" />
      </label>
      <div>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Adding…" : "Add"}
        </Button>
      </div>
    </form>
  );
}

export function EditClassificationForm({ option }: { option: ClassificationOption }) {
  const { formAction, pending } = useSetupAction(updateClassification, false);
  return (
    <form onSubmit={formAction} className="grid gap-3 @xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_5rem_auto_auto] @xl:items-end">
      <input type="hidden" name="id" value={option.id} />
      <label className={labelClass}>
        Name
        <Input name="label" required defaultValue={option.label} minLength={2} maxLength={80} className="mt-1" />
      </label>
      <label className={labelClass}>
        Description
        <Input name="description" defaultValue={option.description ?? ""} maxLength={200} className="mt-1" />
      </label>
      <label className={labelClass}>
        Order
        <Input name="sortOrder" type="number" defaultValue={option.sortOrder} className="mt-1" />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="isActive" defaultChecked={option.isActive} className="size-4" />
        Offered
      </label>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
        <RemoveRecordButton kind="assetClassification" id={option.id} name={option.label} iconOnly />
      </div>
    </form>
  );
}

/** Which details this category's assets must have. The one place it is chosen. */
export function MustHaveForm({ categoryId, chosen, inherited }: { categoryId: string; chosen: DetailKey[] | null; inherited: DetailKey[] }) {
  const { formAction, pending } = useSetupAction(setCategoryMustHave, false);
  const [own, setOwn] = useState(chosen !== null);
  return (
    <form onSubmit={formAction} className="space-y-3" data-testid="must-have-form">
      <input type="hidden" name="categoryDefinitionId" value={categoryId} />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="usual" checked={!own} onChange={(event) => setOwn(!event.target.checked)} className="size-4" />
        The usual ones: {inherited.length ? inherited.map((key) => DETAIL_LABELS[key].toLowerCase()).join(", ") : "none"}
      </label>
      {own ? (
        <fieldset className="grid gap-2 @sm:grid-cols-2">
          <legend className="sr-only">Details these assets must have</legend>
          {DETAIL_KEYS.map((key) => (
            <label key={key} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="mustHave" value={key} defaultChecked={(chosen ?? inherited).includes(key)} className="size-4" />
              {DETAIL_LABELS[key]}
            </label>
          ))}
        </fieldset>
      ) : null}
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}

/** A category's preselected usage, mobility and ownership for new assets. */
export function CategoryDefaultsForm({
  categoryId,
  defaults,
  options,
}: {
  categoryId: string;
  defaults: Partial<Record<(typeof CLASSIFICATION_DEFAULT_FIELD)[ClassificationKind], string | null>>;
  options: ClassificationOption[];
}) {
  const { formAction, pending } = useSetupAction(setCategoryClassificationDefaults, false);
  return (
    <form onSubmit={formAction} className="grid gap-3 @xl:grid-cols-4 @xl:items-end" data-testid="category-defaults-form">
      <input type="hidden" name="categoryDefinitionId" value={categoryId} />
      {CLASSIFICATION_KINDS.map((kind) => {
        const field = CLASSIFICATION_DEFAULT_FIELD[kind];
        const current = defaults[field] ?? "";
        return (
          <label key={kind} className={labelClass}>
            {CLASSIFICATION_KIND_LABELS[kind]}
            <select name={field} defaultValue={current} className={selectClass}>
              <option value="">No default</option>
              {classificationChoices(options, kind, current).map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                  {option.isActive ? "" : " (retired)"}
                </option>
              ))}
            </select>
          </label>
        );
      })}
      <div>
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {pending ? "Saving…" : "Save defaults"}
        </Button>
      </div>
    </form>
  );
}
