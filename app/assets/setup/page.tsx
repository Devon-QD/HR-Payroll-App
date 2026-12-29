import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Plus, Settings2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { formatDisplayDate } from "@/src/lib/format";
import { AssetCountFilters } from "@/src/modules/assets/components/asset-count-filters";
import {
  AssetListPanelLayout,
  AssetPickList,
  AssetPickRow,
  AssetSidePanel,
  Pill,
  withParams,
} from "@/src/modules/assets/components/asset-list-panel";
import { AssetSectionTabs, AssetSetupTabs } from "@/src/modules/assets/components/asset-section-tabs";
import { requireAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import {
  AddMemberForm,
  EditCategoryForm,
  ApplyFieldTemplateForm,
  CategoryDefaultsForm,
  MustHaveForm,
  EditFieldForm,
  EditGroupForm,
  EndMemberForm,
  NewCategoryForm,
  NewFieldForm,
  NewGroupForm,
  StarterSetupForm,
} from "@/src/modules/assets/components/asset-setup-forms";
import { loadMustHaveRules } from "@/src/modules/assets/data/get-missing-details";
import { mustHaveFor } from "@/src/modules/assets/lib/must-have";
import { getAssetSetup, type AssetSetupCategory } from "@/src/modules/assets/data/get-asset-categories";
import { STARTER_CATEGORIES } from "@/src/modules/assets/lib/asset-groups";
import {
  loadCategoryClassificationDefaults,
  loadClassificationOptions,
} from "@/src/modules/assets/data/get-asset-classifications";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { ASSET_FIELD_TYPE_LABELS } from "@/src/modules/assets/lib/asset-fields";
import {
  ASSET_GROUP_MEMBER_ROLE_LABELS,
  isAssetGroupMemberRole,
} from "@/src/modules/assets/lib/asset-groups";
import { ASSETS_SHELL_SIZE } from "@/src/modules/assets/lib/assets-shell";

export const metadata: Metadata = {
  title: "Asset groups and categories",
};

export const dynamic = "force-dynamic";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function fieldSummary(category: AssetSetupCategory): string {
  const own = category.fields.filter((field) => field.isActive).length;
  if (own > 0) return plural(own, "detail");
  return category.depth > 0 ? "Parent's details" : "No details";
}

/**
 * Management groups, their members, and configurable categories with their
 * own fields. Organisation-wide configure_categories (assets.manage today);
 * membership changes also need organisation-wide manage_permissions, because
 * access can be given to a group's members. Groups and categories are each a
 * list; the picked one (or the "add" form) opens in the side panel.
 */
export default async function AssetSetupPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; group?: string; category?: string; add?: string }>;
}) {
  const access = await requireAssetAccess("configure_categories");
  if (!access.canEverywhere("configure_categories")) notFound();
  const canManageMembers = access.canEverywhere("manage_permissions");
  const params = await searchParams;
  const view = params.view === "categories" ? "categories" : "groups";

  const [setup, classificationOptions, categoryDefaults, mustHaveRules] = await Promise.all([
    getAssetSetup(access.organizationId),
    loadClassificationOptions(access.organizationId),
    loadCategoryClassificationDefaults(access.organizationId),
    loadMustHaveRules(access.organizationId),
  ]);
  const groupOptions = setup.groups
    .filter((group) => group.isActive)
    .map((group) => ({ id: group.id, label: group.name }));
  const groupName = new Map(setup.groups.map((group) => [group.id, group.name]));
  const empty = setup.groups.length === 0 && setup.categories.length === 0;
  // Suggested categories not added yet (e.g. the office ones added in v0.237.0).
  const haveCodes = new Set(setup.categories.map((c) => c.code));
  const haveLegacy = new Set(setup.categories.map((c) => c.legacyCategory).filter(Boolean));
  const missingSuggested = STARTER_CATEGORIES.filter((c) => !haveCodes.has(c.code) && !(c.legacyCategory && haveLegacy.has(c.legacyCategory))).length;

  const pickedGroup =
    view === "groups" && !params.add ? (setup.groups.find((group) => group.id === params.group) ?? null) : null;
  /** What the category follows without a choice of its own. */
  const usualFor = (id: string) => mustHaveFor({ categoryDefinitionId: id, assetType: "" }, new Map([...mustHaveRules].map(([key, rule]) => [key, key === id ? { ...rule, mustHave: null } : rule])));
  const pickedCategory =
    view === "categories" && !params.add
      ? (setup.categories.find((category) => category.id === params.category) ?? null)
      : null;
  const viewHref = (next: "groups" | "categories") =>
    withParams("/assets/setup", { view: next === "groups" ? undefined : next });
  const addHref = withParams("/assets/setup", { view: view === "groups" ? undefined : view, add: "1" });

  const groupPanel = pickedGroup ? (
    <AssetSidePanel
      label="Group details"
      testId="asset-setup-panel"
      eyebrow={`Management group · ${pickedGroup.code}${pickedGroup.isActive ? "" : " · retired"}`}
      title={pickedGroup.name}
      closeHref={viewHref("groups")}
    >
      {pickedGroup.description ? <p className="text-sm text-muted-foreground">{pickedGroup.description}</p> : null}
      <section className="space-y-2">
        <h3 className="text-sm font-semibold">Members</h3>
        {pickedGroup.members.length === 0 ? (
          <p className="text-sm text-warning-ink">No members yet.</p>
        ) : (
          <ul className="divide-y divide-border/60 rounded-lg border border-border/70 text-sm">
            {pickedGroup.members.map((member) => (
              <li key={member.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span className="min-w-0">
                  <span className="font-medium">{member.label}</span>{" "}
                  <Pill>
                    {isAssetGroupMemberRole(member.memberRole)
                      ? ASSET_GROUP_MEMBER_ROLE_LABELS[member.memberRole]
                      : member.memberRole}
                  </Pill>
                  {member.effectiveUntil ? (
                    <span className="block text-xs text-muted-foreground">
                      Until {formatDisplayDate(member.effectiveUntil)}
                    </span>
                  ) : null}
                </span>
                {canManageMembers ? <EndMemberForm memberId={member.id} /> : null}
              </li>
            ))}
          </ul>
        )}
        {canManageMembers && pickedGroup.isActive ? (
          <AddMemberForm groupId={pickedGroup.id} users={setup.users} />
        ) : null}
        <p className="text-xs text-muted-foreground">
          Each group is a register of its own. Being in it gives no access: choose who looks after it on{" "}
          <Link href="/assets/access" className="underline">
            Who manages what
          </Link>
          .
        </p>
      </section>
      <section className="space-y-1">
        <h3 className="text-sm font-semibold">Categories</h3>
        <p className="text-sm">
          {setup.categories
            .filter((category) => category.groupId === pickedGroup.id)
            .map((category) => category.name)
            .join(", ") || <span className="text-muted-foreground">None yet.</span>}
        </p>
      </section>
      <details className="rounded-lg border border-border/70 p-3">
        <summary className="cursor-pointer text-sm font-medium">Edit group</summary>
        <div className="mt-3">
          <EditGroupForm group={pickedGroup} />
        </div>
      </details>
    </AssetSidePanel>
  ) : (
    <AssetSidePanel
      label="Add a group"
      testId="asset-setup-panel"
      eyebrow="New"
      title="Add a group"
      closeHref={params.add ? viewHref("groups") : undefined}
    >
      <p className="text-sm text-muted-foreground">
        Groups are the teams that look after kinds of assets. Pick one on the left to see its members.
      </p>
      <NewGroupForm />
    </AssetSidePanel>
  );

  const categoryPanel = pickedCategory ? (
    <AssetSidePanel
      label="Category details"
      testId="asset-setup-panel"
      eyebrow={`Category · ${pickedCategory.code}${pickedCategory.isActive ? "" : " · retired"}`}
      title={pickedCategory.name}
      closeHref={viewHref("categories")}
    >
      <p className="text-sm text-muted-foreground">
        {(() => {
          const ownerId = pickedCategory.groupId ?? pickedCategory.inheritedGroupId;
          const owner = ownerId
            ? `Looked after by ${groupName.get(ownerId) ?? "a removed group"}${pickedCategory.groupId ? "" : " (from its parent)"}.`
            : "No group yet.";
          const legacy = pickedCategory.legacyCategory
            ? ` Stands for the built-in ${labelAssetEnum(pickedCategory.legacyCategory)}.`
            : "";
          return `${owner}${legacy} ${plural(pickedCategory.assetCount, "asset")}.`;
        })()}
      </p>
      <section className="space-y-2">
        <h3 className="text-sm font-semibold">Details asked when registering</h3>
        {pickedCategory.fields.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {pickedCategory.depth > 0 ? "Only its parent's details." : "None."}
          </p>
        ) : (
          <ul className="space-y-1 text-sm">
            {pickedCategory.fields.map((field) => (
              <li key={field.id}>
                <details>
                  <summary className="cursor-pointer">
                    {field.label}{" "}
                    <span className="text-xs text-muted-foreground">
                      {field.key} · {ASSET_FIELD_TYPE_LABELS[field.fieldType]}
                      {field.unit ? ` (${field.unit})` : ""}
                      {field.required ? " · required" : ""}
                      {field.entryLevel === "ADVANCED" ? " · Advanced Add only" : ""}
                      {field.isActive ? "" : " · retired"}
                    </span>
                  </summary>
                  <div className="mt-2 pl-4">
                    <EditFieldForm field={field} />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
        <details className="rounded-lg border border-border/70 p-3">
          <summary className="cursor-pointer text-sm font-medium">Add a field</summary>
          <div className="mt-3">
            <NewFieldForm categoryId={pickedCategory.id} />
          </div>
        </details>
        <details className="rounded-lg border border-border/70 p-3">
          <summary className="cursor-pointer text-sm font-medium">Defaults for new assets</summary>
          <div className="mt-3 space-y-2">
            {classificationOptions.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Set up the usage, mobility and ownership lists first under{" "}
                <Link href="/assets/setup/lists" className="underline">
                  Usage and ownership
                </Link>
                .
              </p>
            ) : (
              <>
                <p className="text-xs text-muted-foreground">
                  Preselected when someone registers an asset in this category. They can still change them.
                </p>
                <CategoryDefaultsForm
                  categoryId={pickedCategory.id}
                  defaults={categoryDefaults[pickedCategory.id] ?? {}}
                  options={classificationOptions}
                />
              </>
            )}
          </div>
        </details>
        <details className="rounded-lg border border-border/70 p-3">
          <summary className="cursor-pointer text-sm font-medium">Add details from a template</summary>
          <div className="mt-3 space-y-2">
            <p className="text-xs text-muted-foreground">
              Adds common details for that kind of asset. Details this category already has are left as they are, and you
              can rename or retire any of them afterwards.
            </p>
            <ApplyFieldTemplateForm categoryId={pickedCategory.id} />
          </div>
        </details>
        <p className="text-xs text-muted-foreground">A field&apos;s key and type are fixed once created.</p>
      </section>
      <details className="rounded-lg border border-border/70 p-3">
        <summary className="cursor-pointer text-sm font-medium">Details these assets must have</summary>
        <div className="mt-3 space-y-3">
          <p className="text-xs text-muted-foreground">Assets without them are listed under Missing details, and reports say how complete they are. Nobody is stopped from adding an asset.</p>
          <MustHaveForm key={pickedCategory.id} categoryId={pickedCategory.id} chosen={mustHaveRules.get(pickedCategory.id)?.mustHave ?? null} inherited={usualFor(pickedCategory.id)} />
        </div>
      </details>
      <details className="rounded-lg border border-border/70 p-3">
        <summary className="cursor-pointer text-sm font-medium">Edit category</summary>
        <div className="mt-3">
          <EditCategoryForm category={pickedCategory} categories={setup.categories} groups={groupOptions} />
        </div>
      </details>
    </AssetSidePanel>
  ) : (
    <AssetSidePanel
      label="Add a category"
      testId="asset-setup-panel"
      eyebrow="New"
      title="Add a category"
      closeHref={params.add ? viewHref("categories") : undefined}
    >
      <p className="text-sm text-muted-foreground">
        Sub-categories take their parent&apos;s group and details. Retired categories are no longer offered, but
        assets keep them.
      </p>
      <NewCategoryForm categories={setup.categories} groups={groupOptions} />
    </AssetSidePanel>
  );

  return (
    <PageShell size={ASSETS_SHELL_SIZE}>
      <PageHeader
        title="Resources"
        description="Groups are the teams that look after kinds of assets. Categories decide the group and the details asked when an asset is registered."
        icon={Settings2}
        actions={
          <PageActionsEnd>
            <Button nativeButton={false} render={<Link href={addHref} />}>
              <Plus />
              {view === "groups" ? "Add group" : "Add category"}
            </Button>
          </PageActionsEnd>
        }
      />
      <AssetSectionTabs access={access} current="setup" />
      <AssetSetupTabs access={access} current="groups" />

      {empty || missingSuggested > 0 ? (
        <section className="mt-6 space-y-3 rounded-xl border border-dashed border-border p-5" data-testid="asset-setup-suggested">
          <p className="text-sm text-muted-foreground">
            {empty
              ? "Nothing is set up yet, so registration uses the built-in categories. Start with the suggested set, then adjust it: the groups (ICT, Furniture & Appliances, Facilities, Fleet, Health & Safety) and the categories a typical office has, such as Laptops, Printers, Copiers and multifunction machines, Desks and Air conditioners."
              : `${missingSuggested} suggested categor${missingSuggested === 1 ? "y is" : "ies are"} not added yet, such as the usual office kinds (Printers, Copiers and multifunction machines, Desks …). Adding them never changes a category you have.`}{" "}
            Anything else you need, add with Add category.
          </p>
          <StarterSetupForm />
        </section>
      ) : null}

      <div className="mt-6">
        <AssetCountFilters
          ariaLabel="Groups or categories"
          items={[
            { key: "groups", label: "Management groups", count: setup.groups.length, href: viewHref("groups"), active: view === "groups" },
            { key: "categories", label: "Categories", count: setup.categories.length, href: viewHref("categories"), active: view === "categories" },
          ]}
        />
      </div>

      <AssetListPanelLayout
        panelFirst={Boolean(pickedGroup ?? pickedCategory)}
        list={
          view === "groups" ? (
            setup.groups.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                No groups yet.
              </p>
            ) : (
              <AssetPickList label="Management groups" testId="asset-group-list">
                {setup.groups.map((group) => (
                  <AssetPickRow
                    key={group.id}
                    href={withParams("/assets/setup", { group: group.id })}
                    selected={group.id === pickedGroup?.id}
                    end={plural(group.categoryCount, "category", "categories")}
                  >
                    <span className="font-semibold">{group.name}</span>
                    {group.members.length === 0 ? (
                      <Pill tone="warning">No members</Pill>
                    ) : (
                      <Pill>{plural(group.members.length, "member")}</Pill>
                    )}
                    {group.isActive ? null : <Pill>Retired</Pill>}
                    {group.description ? (
                      <span className="w-full truncate text-xs text-muted-foreground">{group.description}</span>
                    ) : null}
                  </AssetPickRow>
                ))}
              </AssetPickList>
            )
          ) : setup.categories.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              No categories yet.
            </p>
          ) : (
            <AssetPickList label="Categories" testId="asset-category-list">
              {setup.categories.map((category) => {
                const ownerId = category.groupId ?? category.inheritedGroupId;
                return (
                  <AssetPickRow
                    key={category.id}
                    href={withParams("/assets/setup", { view: "categories", category: category.id })}
                    selected={category.id === pickedCategory?.id}
                    depth={category.depth}
                    end={plural(category.assetCount, "asset")}
                  >
                    <span className={category.depth === 0 ? "font-semibold" : "font-medium"}>{category.name}</span>
                    {ownerId ? (
                      <Pill>{groupName.get(ownerId) ?? "Removed group"}</Pill>
                    ) : (
                      <Pill tone="warning">No group yet</Pill>
                    )}
                    {category.isActive ? null : <Pill>Retired</Pill>}
                    <span className="text-xs text-muted-foreground">{fieldSummary(category)}</span>
                  </AssetPickRow>
                );
              })}
            </AssetPickList>
          )
        }
        panel={view === "groups" ? groupPanel : categoryPanel}
      />
    </PageShell>
  );
}
