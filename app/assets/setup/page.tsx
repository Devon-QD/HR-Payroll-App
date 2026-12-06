import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { formatDisplayDate } from "@/src/lib/format";
import { AssetSectionTabs, AssetSetupTabs } from "@/src/modules/assets/components/asset-section-tabs";
import { requireAssetAccess } from "@/src/modules/assets/authz/get-asset-access";
import {
  AddMemberForm,
  EditCategoryForm,
  EditFieldForm,
  EditGroupForm,
  EndMemberForm,
  NewCategoryForm,
  NewFieldForm,
  NewGroupForm,
  StarterSetupForm,
} from "@/src/modules/assets/components/asset-setup-forms";
import { getAssetSetup } from "@/src/modules/assets/data/get-asset-categories";
import { labelAssetEnum } from "@/src/modules/assets/lib/asset-enums";
import { ASSET_FIELD_TYPE_LABELS } from "@/src/modules/assets/lib/asset-fields";
import {
  ASSET_GROUP_MEMBER_ROLE_LABELS,
  isAssetGroupMemberRole,
} from "@/src/modules/assets/lib/asset-groups";

export const metadata: Metadata = {
  title: "Asset groups and categories",
};

export const dynamic = "force-dynamic";

/**
 * Management groups, their members, and configurable categories with their
 * own fields. Organisation-wide configure_categories (assets.manage today);
 * membership changes also need organisation-wide manage_permissions, because
 * access can be given to a group's members.
 */
export default async function AssetSetupPage() {
  const access = await requireAssetAccess("configure_categories");
  if (!access.canEverywhere("configure_categories")) notFound();
  const canManageMembers = access.canEverywhere("manage_permissions");

  const setup = await getAssetSetup(access.organizationId);
  const groupOptions = setup.groups
    .filter((group) => group.isActive)
    .map((group) => ({ id: group.id, label: group.name }));
  const groupName = new Map(setup.groups.map((group) => [group.id, group.name]));

  return (
    <PageShell size="lg">
      <PageHeader
        title="Asset groups and categories"
        description="Groups are the teams that look after kinds of assets. Categories decide which group an asset belongs to and which extra details are asked for when it is registered."
      />
      <AssetSectionTabs access={access} current="setup" />
      <AssetSetupTabs access={access} current="groups" />
      <p className="mt-2 text-sm">
        <Link href="/assets/setup/classify" className="underline">
          Classify existing records
        </Link>{" "}
        <span className="text-muted-foreground">— give assets registered earlier a category and a department.</span>
      </p>

      {setup.groups.length === 0 && setup.categories.length === 0 ? (
        <section className="mt-6 space-y-3 rounded-lg border border-dashed border-border p-4">
          <p className="text-sm text-muted-foreground">
            Nothing is set up yet, so registration uses the built-in categories. Start with the
            suggested set (ICT, Furniture & Office Equipment, Facilities, Fleet, Health & Safety, and
            one category for each built-in category), then adjust it.
          </p>
          <StarterSetupForm />
        </section>
      ) : null}

      <section className="mt-8 space-y-4">
        <h2 className="text-base font-semibold">Management groups</h2>
        <p className="text-sm text-muted-foreground">
          Being in a group gives no access on its own. Give access to a group&apos;s members on the
          Asset access page.
        </p>
        <ul className="space-y-3">
          {setup.groups.map((group) => (
            <li key={group.id} className="rounded-lg border border-border/70 p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-medium">
                  {group.name}{" "}
                  <span className="text-xs text-muted-foreground">
                    {group.code} · {group.categoryCount} categor{group.categoryCount === 1 ? "y" : "ies"}
                    {group.isActive ? "" : " · retired"}
                  </span>
                </p>
              </div>
              {group.description ? (
                <p className="mt-1 text-sm text-muted-foreground">{group.description}</p>
              ) : null}

              <div className="mt-3 space-y-2">
                {group.members.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No members.</p>
                ) : (
                  <ul className="divide-y divide-border/60 text-sm">
                    {group.members.map((member) => (
                      <li key={member.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                        <span>
                          {member.label}{" "}
                          <span className="text-xs text-muted-foreground">
                            {isAssetGroupMemberRole(member.memberRole)
                              ? ASSET_GROUP_MEMBER_ROLE_LABELS[member.memberRole]
                              : member.memberRole}
                            {member.effectiveUntil
                              ? ` · until ${formatDisplayDate(member.effectiveUntil)}`
                              : ""}
                          </span>
                        </span>
                        {canManageMembers ? <EndMemberForm memberId={member.id} /> : null}
                      </li>
                    ))}
                  </ul>
                )}
                {canManageMembers && group.isActive ? (
                  <AddMemberForm groupId={group.id} users={setup.users} />
                ) : null}
              </div>

              <details className="mt-3">
                <summary className="cursor-pointer text-sm text-muted-foreground">Edit group</summary>
                <div className="mt-3">
                  <EditGroupForm group={group} />
                </div>
              </details>
            </li>
          ))}
        </ul>
        <div className="rounded-lg border border-border/70 p-4">
          <h3 className="mb-3 text-sm font-semibold">Add a group</h3>
          <NewGroupForm />
        </div>
      </section>

      <section className="mt-10 space-y-4">
        <h2 className="text-base font-semibold">Categories</h2>
        <p className="text-sm text-muted-foreground">
          Sub-categories inherit their parent&apos;s group and fields. Retired categories are no longer
          offered, but assets keep them. A field&apos;s key and type are fixed once created.
        </p>
        <ul className="space-y-3">
          {setup.categories.map((category) => {
            const ownerId = category.groupId ?? category.inheritedGroupId;
            return (
              <li
                key={category.id}
                className="rounded-lg border border-border/70 p-4"
                style={{ marginLeft: `${Math.min(category.depth, 4) * 1.5}rem` }}
              >
                <p className="font-medium">
                  {category.name}{" "}
                  <span className="text-xs text-muted-foreground">
                    {category.code}
                    {" · "}
                    {ownerId
                      ? `${groupName.get(ownerId) ?? "Removed group"}${category.groupId ? "" : " (from parent)"}`
                      : "no group yet"}
                    {category.legacyCategory
                      ? ` · stands for ${labelAssetEnum(category.legacyCategory)}`
                      : ""}
                    {` · ${category.assetCount} asset${category.assetCount === 1 ? "" : "s"}`}
                    {category.isActive ? "" : " · retired"}
                  </span>
                </p>
                {category.fields.length > 0 ? (
                  <ul className="mt-2 space-y-1 text-sm">
                    {category.fields.map((field) => (
                      <li key={field.id}>
                        <details>
                          <summary className="cursor-pointer">
                            {field.label}{" "}
                            <span className="text-xs text-muted-foreground">
                              {field.key} · {ASSET_FIELD_TYPE_LABELS[field.fieldType]}
                              {field.required ? " · required" : ""}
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
                ) : null}
                <details className="mt-3">
                  <summary className="cursor-pointer text-sm text-muted-foreground">Add a field</summary>
                  <div className="mt-3">
                    <NewFieldForm categoryId={category.id} />
                  </div>
                </details>
                <details className="mt-2">
                  <summary className="cursor-pointer text-sm text-muted-foreground">Edit category</summary>
                  <div className="mt-3">
                    <EditCategoryForm
                      category={category}
                      categories={setup.categories}
                      groups={groupOptions}
                    />
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
        <div className="rounded-lg border border-border/70 p-4">
          <h3 className="mb-3 text-sm font-semibold">Add a category</h3>
          <NewCategoryForm categories={setup.categories} groups={groupOptions} />
        </div>
      </section>
    </PageShell>
  );
}
