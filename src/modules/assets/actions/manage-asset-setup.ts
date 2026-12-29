"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { getAuditRequestMetadata } from "@/src/lib/audit-request-metadata";
import { isFeatureEnabled } from "@/src/modules/admin/lib/feature-control";
import { requireCapability } from "@/src/modules/auth/data/get-user-capabilities";
import type { AssetAction } from "@/src/modules/assets/authz/asset-actions";
import {
  activeMembershipWhere,
  getAssetAccess,
} from "@/src/modules/assets/authz/get-asset-access";
import { ASSET_CATEGORIES } from "@/src/modules/assets/lib/asset-enums";
import {
  FIELD_KEY_PATTERN,
  cleanFieldUnit,
  effectiveEntryLevel,
  SETUP_CODE_PATTERN,
  isAssetFieldType,
  parseFieldOptions,
  wouldCreateCycle,
} from "@/src/modules/assets/lib/asset-fields";
import { parseMustHave } from "@/src/modules/assets/lib/must-have";
import { findFieldTemplate, templateFieldsToAdd } from "@/src/modules/assets/lib/asset-field-templates";
import { codeFromName, uniqueCode } from "@/src/modules/assets/lib/asset-category-code";
import {
  CLASSIFICATION_CODE_PATTERN,
  CLASSIFICATION_DEFAULT_FIELD,
  CLASSIFICATION_KINDS,
  CLASSIFICATION_KIND_LABELS,
  STARTER_CLASSIFICATIONS,
  classificationCodeFromLabel,
  isClassificationKind,
  missingStarterClassifications,
} from "@/src/modules/assets/lib/asset-classification-lists";
import {
  STARTER_CATEGORIES,
  STARTER_GROUPS,
  isAssetGroupMemberRole,
} from "@/src/modules/assets/lib/asset-groups";

export type AssetSetupFormState = {
  status: "idle" | "error" | "success";
  message: string;
};

const SETUP_PATH = "/assets/setup";

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

const checked = (formData: FormData, key: string) => text(formData, key) === "on";

function dateOnly(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

const fail = (message: string): AssetSetupFormState => ({ status: "error", message });
const done = (message: string): AssetSetupFormState => {
  revalidatePath(SETUP_PATH);
  revalidatePath("/assets/access");
  return { status: "success", message };
};

/**
 * Setup is organisation-wide by nature: categories and groups decide who sees
 * what, so only someone holding the action on every asset may change them.
 */
async function requireSetupActor(action: AssetAction) {
  if (!(await isFeatureEnabled("assets"))) {
    return { ok: false as const, message: "The Assets area is switched off for your organisation. Ask an administrator to switch it on in Settings." };
  }
  try {
    await requireCapability();
  } catch (error) {
    return {
      ok: false as const,
      message: error instanceof Error ? error.message : "Sign in again to continue.",
    };
  }
  const access = await getAssetAccess();
  if (!access || !access.canEverywhere(action)) {
    return { ok: false as const, message: "You don't have access to do this. Ask an administrator if you need it." };
  }
  return {
    ok: true as const,
    userId: access.capabilities.userId,
    organizationId: access.organizationId,
  };
}

type AuditInput = {
  action: string;
  entityType: string;
  entityId: string;
  description: string;
  oldValues?: Prisma.InputJsonValue;
  newValues?: Prisma.InputJsonValue;
};

async function audit(
  tx: Prisma.TransactionClient,
  actor: { userId: string; organizationId: string },
  formData: FormData,
  input: AuditInput,
) {
  await tx.auditEvent.create({
    data: {
      userId: actor.userId,
      organizationId: actor.organizationId,
      moduleKey: "assets",
      ...input,
      ...(await getAuditRequestMetadata(formData)),
    },
  });
}

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

// ── Groups ────────────────────────────────────────────────────────────────

export async function createAssetGroup(
  _previous: AssetSetupFormState,
  formData: FormData,
): Promise<AssetSetupFormState> {
  const actor = await requireSetupActor("configure_categories");
  if (!actor.ok) return fail(actor.message);
  const code = text(formData, "code").toUpperCase();
  const name = text(formData, "name");
  const description = text(formData, "description") || null;
  if (!SETUP_CODE_PATTERN.test(code)) {
    return fail("Code: 2–40 capital letters, digits or underscores, starting with a letter.");
  }
  if (name.length < 2) return fail("Enter a name.");
  try {
    await prisma.$transaction(async (tx) => {
      const group = await tx.assetManagementGroup.create({
        data: { organizationId: actor.organizationId, code, name, description },
      });
      await audit(tx, actor, formData, {
        action: "ASSET_GROUP_CREATED",
        entityType: "AssetManagementGroup",
        entityId: group.id,
        description: `Created asset management group ${name}.`,
        newValues: { code, name, description },
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) return fail("A group with that code already exists.");
    throw error;
  }
  return done("Group added.");
}

export async function updateAssetGroup(
  _previous: AssetSetupFormState,
  formData: FormData,
): Promise<AssetSetupFormState> {
  const actor = await requireSetupActor("configure_categories");
  if (!actor.ok) return fail(actor.message);
  const id = text(formData, "id");
  const name = text(formData, "name");
  const description = text(formData, "description") || null;
  const isActive = checked(formData, "isActive");
  if (name.length < 2) return fail("Enter a name.");
  const existing = await prisma.assetManagementGroup.findFirst({
    where: { id, organizationId: actor.organizationId },
    select: { id: true, name: true, description: true, isActive: true },
  });
  if (!existing) return fail("We couldn't find this group. It may have been deleted — refresh the page.");
  await prisma.$transaction(async (tx) => {
    await tx.assetManagementGroup.update({ where: { id }, data: { name, description, isActive } });
    await audit(tx, actor, formData, {
      action: "ASSET_GROUP_UPDATED",
      entityType: "AssetManagementGroup",
      entityId: id,
      description:
        existing.isActive && !isActive
          ? `Retired asset management group ${name}; grants given to its members stop applying.`
          : `Updated asset management group ${name}.`,
      oldValues: {
        name: existing.name,
        description: existing.description,
        isActive: existing.isActive,
      },
      newValues: { name, description, isActive },
    });
  });
  return done(isActive ? "Group saved." : "Group retired.");
}

// ── Members (they can receive access, so this is permission management) ──

export async function addAssetGroupMember(
  _previous: AssetSetupFormState,
  formData: FormData,
): Promise<AssetSetupFormState> {
  const actor = await requireSetupActor("manage_permissions");
  if (!actor.ok) return fail(actor.message);
  const groupId = text(formData, "groupId");
  const userId = text(formData, "userId");
  const memberRole = text(formData, "memberRole") || "OFFICER";
  const untilRaw = text(formData, "effectiveUntil");
  const effectiveUntil = untilRaw ? dateOnly(untilRaw) : null;
  if (!isAssetGroupMemberRole(memberRole)) return fail("Choose a member role.");
  if (untilRaw && (!effectiveUntil || effectiveUntil <= new Date())) {
    return fail("The end date must be a future date (YYYY-MM-DD).");
  }
  const [group, user, current] = await Promise.all([
    prisma.assetManagementGroup.findFirst({
      where: { id: groupId, organizationId: actor.organizationId, isActive: true },
      select: { id: true, name: true },
    }),
    prisma.user.findFirst({
      where: { id: userId, organizationId: actor.organizationId, isActive: true },
      select: { id: true },
    }),
    prisma.assetGroupMember.count({
      where: { groupId, userId, ...activeMembershipWhere(new Date()) },
    }),
  ]);
  if (!group) return fail("We couldn't find this group. It may have been deleted — refresh the page.");
  if (!user) return fail("We couldn't find this person. Their record may have been deleted — refresh the page.");
  if (current > 0) return fail("That person is already a member. End the membership first to change it.");
  await prisma.$transaction(async (tx) => {
    const member = await tx.assetGroupMember.create({
      data: { groupId, userId, memberRole, effectiveUntil, createdByUserId: actor.userId },
    });
    await audit(tx, actor, formData, {
      action: "ASSET_GROUP_MEMBER_ADDED",
      entityType: "AssetGroupMember",
      entityId: member.id,
      description: `Added a member to ${group.name}.`,
      newValues: {
        groupId,
        userId,
        memberRole,
        effectiveUntil: effectiveUntil?.toISOString() ?? null,
      },
    });
  });
  return done("Member added.");
}

export async function endAssetGroupMember(
  _previous: AssetSetupFormState,
  formData: FormData,
): Promise<AssetSetupFormState> {
  const actor = await requireSetupActor("manage_permissions");
  if (!actor.ok) return fail(actor.message);
  const id = text(formData, "memberId");
  const reason = text(formData, "reason");
  if (reason.length < 3) return fail("Add a short reason.");
  const member = await prisma.assetGroupMember.findFirst({
    where: { id, endedAt: null, group: { organizationId: actor.organizationId } },
    select: { id: true, userId: true, memberRole: true, groupId: true, group: { select: { name: true } } },
  });
  if (!member) return fail("We couldn't find this membership. It may have been deleted — refresh the page.");
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.assetGroupMember.update({
      where: { id },
      data: { endedAt: now, endedByUserId: actor.userId, endReason: reason },
    });
    await audit(tx, actor, formData, {
      action: "ASSET_GROUP_MEMBER_ENDED",
      entityType: "AssetGroupMember",
      entityId: id,
      description: `Ended a membership of ${member.group.name}.`,
      oldValues: { groupId: member.groupId, userId: member.userId, memberRole: member.memberRole },
      newValues: { endedAt: now.toISOString(), reason },
    });
  });
  return done("Membership ended.");
}

// ── Categories ────────────────────────────────────────────────────────────

async function categoryFacts(organizationId: string, parentId: string | null, groupId: string | null) {
  const [nodes, group] = await Promise.all([
    prisma.assetCategoryDefinition.findMany({
      where: { organizationId },
      select: {
        id: true,
        code: true,
        name: true,
        parentId: true,
        managementGroupId: true,
        legacyCategory: true,
        isActive: true,
        sortOrder: true,
      },
    }),
    groupId
      ? prisma.assetManagementGroup.findFirst({
          where: { id: groupId, organizationId, isActive: true },
          select: { id: true },
        })
      : Promise.resolve(null),
  ]);
  const parent = parentId ? nodes.find((node) => node.id === parentId && node.isActive) : null;
  return { nodes, parentOk: !parentId || Boolean(parent), groupOk: !groupId || Boolean(group) };
}

export async function createAssetCategory(
  _previous: AssetSetupFormState,
  formData: FormData,
): Promise<AssetSetupFormState> {
  const actor = await requireSetupActor("configure_categories");
  if (!actor.ok) return fail(actor.message);
  const name = text(formData, "name");
  // The code is optional: made from the name ("Copiers" → COPIERS), kept unique.
  const typed = text(formData, "code").toUpperCase();
  const code = typed || (await freeCategoryCode(actor.organizationId, name));
  const description = text(formData, "description") || null;
  const parentId = text(formData, "parentId") || null;
  const managementGroupId = text(formData, "managementGroupId") || null;
  const legacyRaw = text(formData, "legacyCategory");
  const legacyCategory = (ASSET_CATEGORIES as readonly string[]).includes(legacyRaw)
    ? (legacyRaw as (typeof ASSET_CATEGORIES)[number])
    : null;
  if (!SETUP_CODE_PATTERN.test(code)) {
    return fail("Code: 2–40 capital letters, digits or underscores, starting with a letter.");
  }
  if (name.length < 2) return fail("Enter a name.");
  if (legacyRaw && !legacyCategory) return fail("Unknown built-in category.");
  const facts = await categoryFacts(actor.organizationId, parentId, managementGroupId);
  if (!facts.parentOk) return fail("We couldn't find the parent category you chose. It may have been removed — refresh the page and choose again.");
  if (!facts.groupOk) return fail("We couldn't find this group. It may have been deleted — refresh the page.");
  try {
    await prisma.$transaction(async (tx) => {
      const category = await tx.assetCategoryDefinition.create({
        data: {
          organizationId: actor.organizationId,
          code,
          name,
          description,
          parentId,
          managementGroupId,
          legacyCategory,
        },
      });
      await audit(tx, actor, formData, {
        action: "ASSET_CATEGORY_CREATED",
        entityType: "AssetCategoryDefinition",
        entityId: category.id,
        description: `Created asset category ${name}.`,
        newValues: { code, name, description, parentId, managementGroupId, legacyCategory },
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return fail(
        legacyCategory
          ? "That code is taken, or another category already stands for that built-in category."
          : "A category with that code already exists.",
      );
    }
    throw error;
  }
  return done("Category added.");
}

export async function updateAssetCategory(
  _previous: AssetSetupFormState,
  formData: FormData,
): Promise<AssetSetupFormState> {
  const actor = await requireSetupActor("configure_categories");
  if (!actor.ok) return fail(actor.message);
  const id = text(formData, "id");
  const name = text(formData, "name");
  const description = text(formData, "description") || null;
  const parentId = text(formData, "parentId") || null;
  const managementGroupId = text(formData, "managementGroupId") || null;
  const isActive = checked(formData, "isActive");
  if (name.length < 2) return fail("Enter a name.");
  const facts = await categoryFacts(actor.organizationId, parentId, managementGroupId);
  const existing = facts.nodes.find((node) => node.id === id);
  if (!existing) return fail("We couldn't find this category. It may have been deleted — refresh the page.");
  if (!facts.parentOk) return fail("We couldn't find the parent category you chose. It may have been removed — refresh the page and choose again.");
  if (!facts.groupOk) return fail("We couldn't find this group. It may have been deleted — refresh the page.");
  if (parentId === id || wouldCreateCycle(id, parentId, facts.nodes)) {
    return fail("A category cannot sit under itself or one of its own sub-categories.");
  }
  const old = await prisma.assetCategoryDefinition.findUniqueOrThrow({
    where: { id },
    select: { name: true, description: true, parentId: true, managementGroupId: true, isActive: true },
  });
  const groupChanged = old.managementGroupId !== managementGroupId || old.parentId !== parentId;
  await prisma.$transaction(async (tx) => {
    await tx.assetCategoryDefinition.update({
      where: { id },
      data: { name, description, parentId, managementGroupId, isActive },
    });
    await audit(tx, actor, formData, {
      action: "ASSET_CATEGORY_UPDATED",
      entityType: "AssetCategoryDefinition",
      entityId: id,
      description: groupChanged
        ? `Updated asset category ${name}; its assets may now belong to a different group.`
        : `Updated asset category ${name}.`,
      oldValues: old,
      newValues: { name, description, parentId, managementGroupId, isActive },
    });
  });
  return done(isActive ? "Category saved." : "Category retired. Its assets keep it.");
}

// ── Fields ────────────────────────────────────────────────────────────────

export async function createAssetField(
  _previous: AssetSetupFormState,
  formData: FormData,
): Promise<AssetSetupFormState> {
  const actor = await requireSetupActor("configure_categories");
  if (!actor.ok) return fail(actor.message);
  const categoryDefinitionId = text(formData, "categoryDefinitionId");
  const key = text(formData, "key").toLowerCase();
  const label = text(formData, "label");
  const fieldType = text(formData, "fieldType") || "TEXT";
  const required = checked(formData, "required");
  const options = parseFieldOptions(text(formData, "options"));
  const helpText = text(formData, "helpText") || null;
  const entryLevel = effectiveEntryLevel(text(formData, "entryLevel"), required);
  const unit = cleanFieldUnit(fieldType, text(formData, "unit"));
  if (!FIELD_KEY_PATTERN.test(key)) {
    return fail("Key: lower-case letters, digits or underscores, starting with a letter (40 at most).");
  }
  if (label.length < 2) return fail("Enter a label.");
  if (!isAssetFieldType(fieldType)) return fail("Choose a field type.");
  if (fieldType === "SELECT" && options.length < 2) return fail("A choice list needs at least two options.");
  const category = await prisma.assetCategoryDefinition.findFirst({
    where: { id: categoryDefinitionId, organizationId: actor.organizationId },
    select: { id: true, name: true },
  });
  if (!category) return fail("We couldn't find this category. It may have been deleted — refresh the page.");
  try {
    await prisma.$transaction(async (tx) => {
      const field = await tx.assetFieldDefinition.create({
        data: {
          categoryDefinitionId,
          key,
          label,
          fieldType,
          required,
          options: fieldType === "SELECT" ? options : [],
          helpText,
          entryLevel,
          unit,
        },
      });
      await audit(tx, actor, formData, {
        action: "ASSET_FIELD_CREATED",
        entityType: "AssetFieldDefinition",
        entityId: field.id,
        description: `Added field ${label} to ${category.name}.`,
        newValues: { categoryDefinitionId, key, label, fieldType, required, options, helpText, entryLevel, unit },
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) return fail("This category already has a field with that key.");
    throw error;
  }
  return done("Field added.");
}

/** Key and type are fixed once created, so stored values keep their meaning. */
export async function updateAssetField(
  _previous: AssetSetupFormState,
  formData: FormData,
): Promise<AssetSetupFormState> {
  const actor = await requireSetupActor("configure_categories");
  if (!actor.ok) return fail(actor.message);
  const id = text(formData, "id");
  const label = text(formData, "label");
  const required = checked(formData, "required");
  const isActive = checked(formData, "isActive");
  const helpText = text(formData, "helpText") || null;
  const options = parseFieldOptions(text(formData, "options"));
  if (label.length < 2) return fail("Enter a label.");
  const existing = await prisma.assetFieldDefinition.findFirst({
    where: { id, category: { organizationId: actor.organizationId } },
    select: {
      label: true,
      fieldType: true,
      required: true,
      options: true,
      helpText: true,
      isActive: true,
      entryLevel: true,
      unit: true,
    },
  });
  if (!existing) return fail("We couldn't find this field. It may have been deleted — refresh the page.");
  // A form without the new inputs (an older page still open) keeps what is stored.
  const entryLevel = effectiveEntryLevel(
    formData.has("entryLevel") ? text(formData, "entryLevel") : existing.entryLevel,
    required,
  );
  const unit = formData.has("unit") ? cleanFieldUnit(existing.fieldType, text(formData, "unit")) : existing.unit;
  if (existing.fieldType === "SELECT") {
    if (options.length < 2) return fail("A choice list needs at least two options.");
    // Values already chosen stay valid on the assets that have them; the
    // option only disappears from the form.
  }
  await prisma.$transaction(async (tx) => {
    await tx.assetFieldDefinition.update({
      where: { id },
      data: {
        label,
        required,
        isActive,
        helpText,
        entryLevel,
        unit,
        options: existing.fieldType === "SELECT" ? options : [],
      },
    });
    await audit(tx, actor, formData, {
      action: "ASSET_FIELD_UPDATED",
      entityType: "AssetFieldDefinition",
      entityId: id,
      description: `Updated field ${label}.`,
      oldValues: existing,
      newValues: { label, required, isActive, helpText, options, entryLevel, unit },
    });
  });
  return done(isActive ? "Field saved." : "Field retired. Values already entered are kept.");
}

// ── Starter set ───────────────────────────────────────────────────────────

async function freeCategoryCode(organizationId: string, name: string): Promise<string> {
  const taken = new Set((await prisma.assetCategoryDefinition.findMany({ where: { organizationId }, select: { code: true } })).map((c) => c.code));
  return uniqueCode(codeFromName(name), taken);
}

type SetupTx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/**
 * The suggested categories that are missing, top-level first, each under its
 * parent, with its ready-made details. Never changes a category that exists.
 */
async function addStarterCategories(
  tx: SetupTx,
  organizationId: string,
  existing: { id: string; code: string; legacyCategory: string | null }[],
  groupId: Map<string, string>,
): Promise<string[]> {
  const idByCode = new Map(existing.map((c) => [c.code, c.id]));
  const idByLegacy = new Map(existing.filter((c) => c.legacyCategory).map((c) => [c.legacyCategory!, c.id]));
  const added: string[] = [];
  for (const [index, category] of STARTER_CATEGORIES.entries()) {
    if (idByCode.has(category.code)) continue;
    if (category.legacyCategory && idByLegacy.has(category.legacyCategory)) {
      // Already there under another code: children go under that one.
      idByCode.set(category.code, idByLegacy.get(category.legacyCategory)!);
      continue;
    }
    const parentId = category.parentCode ? (idByCode.get(category.parentCode) ?? null) : null;
    const created = await tx.assetCategoryDefinition.create({
      data: {
        organizationId,
        code: category.code,
        name: category.name,
        legacyCategory: category.legacyCategory,
        parentId,
        managementGroupId: category.groupCode ? (groupId.get(category.groupCode) ?? null) : null,
        sortOrder: index,
      },
      select: { id: true },
    });
    idByCode.set(category.code, created.id);
    added.push(category.code);
    const template = category.templateCode ? findFieldTemplate(category.templateCode) : null;
    if (template) {
      const inherited = parentId ? await tx.assetFieldDefinition.findMany({ where: { categoryDefinitionId: parentId, isActive: true }, select: { key: true } }) : [];
      const fields = templateFieldsToAdd(template, [], inherited.map((f) => f.key));
      if (fields.length > 0) {
        await tx.assetFieldDefinition.createMany({
          data: fields.map((field, i) => ({
            categoryDefinitionId: created.id,
            key: field.key,
            label: field.label,
            fieldType: field.fieldType,
            required: false,
            options: field.options ?? [],
            helpText: field.helpText ?? null,
            entryLevel: field.entryLevel,
            unit: field.unit ?? null,
            sortOrder: i + 1,
          })),
        });
      }
    }
  }
  return added;
}

/**
 * Adds the suggested groups and categories (the five built-in ones and the
 * usual office kinds under them). Only adds what is missing; never changes a
 * group or category that exists.
 */
export async function addStarterAssetSetup(
  _previous: AssetSetupFormState,
  formData: FormData,
): Promise<AssetSetupFormState> {
  const actor = await requireSetupActor("configure_categories");
  if (!actor.ok) return fail(actor.message);
  const added = await prisma.$transaction(async (tx) => {
    const [groups, categories] = await Promise.all([
      tx.assetManagementGroup.findMany({
        where: { organizationId: actor.organizationId },
        select: { id: true, code: true },
      }),
      tx.assetCategoryDefinition.findMany({
        where: { organizationId: actor.organizationId },
        select: { id: true, code: true, legacyCategory: true },
      }),
    ]);
    const groupId = new Map(groups.map((g) => [g.code, g.id]));
    const newGroups: string[] = [];
    for (const [index, group] of STARTER_GROUPS.entries()) {
      if (groupId.has(group.code)) continue;
      const created = await tx.assetManagementGroup.create({
        data: { organizationId: actor.organizationId, ...group, sortOrder: index },
      });
      groupId.set(group.code, created.id);
      newGroups.push(group.code);
    }
    const newCategories = await addStarterCategories(tx, actor.organizationId, categories, groupId);
    if (newGroups.length + newCategories.length > 0) {
      await audit(tx, actor, formData, {
        action: "ASSET_SETUP_STARTER_ADDED",
        entityType: "Organization",
        entityId: actor.organizationId,
        description: "Added the suggested asset groups and categories.",
        newValues: { groups: newGroups, categories: newCategories },
      });
    }
    return { groups: newGroups.length, categories: newCategories.length };
  });
  if (added.groups + added.categories === 0) return done("Everything suggested is already set up.");
  return done(`Added ${added.groups} group(s) and ${added.categories} category(s).`);
}

// ── Field templates (phase B) ─────────────────────────────────────────────

/**
 * Adds a template's details to a category as ordinary fields. Only adds keys
 * the category does not use yet; never changes or removes a field.
 */
export async function applyAssetFieldTemplate(
  _previous: AssetSetupFormState,
  formData: FormData,
): Promise<AssetSetupFormState> {
  const actor = await requireSetupActor("configure_categories");
  if (!actor.ok) return fail(actor.message);
  const categoryDefinitionId = text(formData, "categoryDefinitionId");
  const template = findFieldTemplate(text(formData, "templateCode"));
  if (!template) return fail("Choose a template.");
  const nodes = await prisma.assetCategoryDefinition.findMany({
    where: { organizationId: actor.organizationId },
    select: { id: true, name: true, parentId: true },
  });
  const category = nodes.find((node) => node.id === categoryDefinitionId);
  if (!category) return fail("We couldn't find this category. It may have been deleted — refresh the page.");
  // Ancestors' active fields are inherited, so their keys count as taken.
  const ancestorIds: string[] = [];
  const byId = new Map(nodes.map((node) => [node.id, node]));
  for (let parent = category.parentId; parent && !ancestorIds.includes(parent); parent = byId.get(parent)?.parentId ?? null) {
    ancestorIds.push(parent);
  }
  const added = await prisma.$transaction(async (tx) => {
    const [own, inherited] = await Promise.all([
      tx.assetFieldDefinition.findMany({ where: { categoryDefinitionId }, select: { key: true, sortOrder: true } }),
      tx.assetFieldDefinition.findMany({
        where: { categoryDefinitionId: { in: ancestorIds }, isActive: true },
        select: { key: true },
      }),
    ]);
    const toAdd = templateFieldsToAdd(
      template,
      own.map((field) => field.key),
      inherited.map((field) => field.key),
    );
    if (toAdd.length === 0) return [];
    const start = own.reduce((max, field) => Math.max(max, field.sortOrder), 0) + 1;
    await tx.assetFieldDefinition.createMany({
      data: toAdd.map((field, index) => ({
        categoryDefinitionId,
        key: field.key,
        label: field.label,
        fieldType: field.fieldType,
        required: false,
        options: field.options ?? [],
        helpText: field.helpText ?? null,
        entryLevel: field.entryLevel,
        unit: field.unit ?? null,
        sortOrder: start + index,
      })),
    });
    await audit(tx, actor, formData, {
      action: "ASSET_FIELD_TEMPLATE_APPLIED",
      entityType: "AssetCategoryDefinition",
      entityId: categoryDefinitionId,
      description: `Added ${toAdd.length} detail(s) from the ${template.name} template to ${category.name}.`,
      newValues: { template: template.code, keys: toAdd.map((field) => field.key) },
    });
    return toAdd;
  });
  if (added.length === 0) return done(`${category.name} already has every detail in that template.`);
  const skipped = template.fields.length - added.length;
  return done(
    `Added ${added.length} detail${added.length === 1 ? "" : "s"} to ${category.name}${
      skipped ? `; ${skipped} ${skipped === 1 ? "was" : "were"} already there` : ""
    }.`,
  );
}

// ── Classification lists (phase C) ────────────────────────────────────────

const LISTS_PATH = "/assets/setup/lists";

const listsDone = (message: string): AssetSetupFormState => {
  revalidatePath(LISTS_PATH);
  return done(message);
};

/** Adds the suggested usage, mobility and ownership values that are missing. Never changes one that exists. */
export async function addStarterClassifications(
  _previous: AssetSetupFormState,
  formData: FormData,
): Promise<AssetSetupFormState> {
  const actor = await requireSetupActor("configure_categories");
  if (!actor.ok) return fail(actor.message);
  const added = await prisma.$transaction(async (tx) => {
    const existing = await tx.assetClassification.findMany({
      where: { organizationId: actor.organizationId },
      select: { kind: true, code: true },
    });
    const missing = missingStarterClassifications(existing);
    if (missing.length === 0) return 0;
    await tx.assetClassification.createMany({
      data: missing.map((row) => ({
        organizationId: actor.organizationId,
        kind: row.kind,
        code: row.code,
        label: row.label,
        description: row.description,
        sortOrder: STARTER_CLASSIFICATIONS.indexOf(row),
      })),
    });
    await audit(tx, actor, formData, {
      action: "ASSET_CLASSIFICATIONS_STARTER_ADDED",
      entityType: "Organization",
      entityId: actor.organizationId,
      description: `Added ${missing.length} suggested usage, mobility and ownership values.`,
      newValues: { values: missing.map((row) => `${row.kind}:${row.code}`) },
    });
    return missing.length;
  });
  return listsDone(added === 0 ? "Every suggested value is already there." : `Added ${added} suggested value${added === 1 ? "" : "s"}.`);
}

export async function createClassification(
  _previous: AssetSetupFormState,
  formData: FormData,
): Promise<AssetSetupFormState> {
  const actor = await requireSetupActor("configure_categories");
  if (!actor.ok) return fail(actor.message);
  const kind = text(formData, "kind");
  const label = text(formData, "label");
  const description = text(formData, "description") || null;
  if (!isClassificationKind(kind)) return fail("Choose a list.");
  if (label.length < 2 || label.length > 80) return fail("Enter a name (2 to 80 characters).");
  const code = text(formData, "code").toUpperCase() || classificationCodeFromLabel(label);
  if (!CLASSIFICATION_CODE_PATTERN.test(code)) {
    return fail("Code: capital letters, digits or underscores, starting with a letter (40 at most).");
  }
  try {
    await prisma.$transaction(async (tx) => {
      const last = await tx.assetClassification.aggregate({
        where: { organizationId: actor.organizationId, kind },
        _max: { sortOrder: true },
      });
      const created = await tx.assetClassification.create({
        data: {
          organizationId: actor.organizationId,
          kind,
          code,
          label,
          description,
          sortOrder: (last._max.sortOrder ?? -1) + 1,
        },
      });
      await audit(tx, actor, formData, {
        action: "ASSET_CLASSIFICATION_CREATED",
        entityType: "AssetClassification",
        entityId: created.id,
        description: `Added ${CLASSIFICATION_KIND_LABELS[kind].toLowerCase()} value ${label}.`,
        newValues: { kind, code, label, description },
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) return fail("That list already has a value with this code.");
    throw error;
  }
  return listsDone(`${label} added.`);
}

/** Rename, describe, reorder or retire. The code and list are fixed, so assets keep their meaning. */
export async function updateClassification(
  _previous: AssetSetupFormState,
  formData: FormData,
): Promise<AssetSetupFormState> {
  const actor = await requireSetupActor("configure_categories");
  if (!actor.ok) return fail(actor.message);
  const id = text(formData, "id");
  const label = text(formData, "label");
  const description = text(formData, "description") || null;
  const isActive = checked(formData, "isActive");
  const sortOrder = Number.parseInt(text(formData, "sortOrder") || "0", 10);
  if (label.length < 2 || label.length > 80) return fail("Enter a name (2 to 80 characters).");
  const existing = await prisma.assetClassification.findFirst({
    where: { id, organizationId: actor.organizationId },
    select: { label: true, description: true, isActive: true, sortOrder: true },
  });
  if (!existing) return fail("We couldn't find this value. It may have been deleted — refresh the page.");
  await prisma.$transaction(async (tx) => {
    await tx.assetClassification.update({
      where: { id },
      data: { label, description, isActive, sortOrder: Number.isFinite(sortOrder) ? sortOrder : existing.sortOrder },
    });
    await audit(tx, actor, formData, {
      action: "ASSET_CLASSIFICATION_UPDATED",
      entityType: "AssetClassification",
      entityId: id,
      description: `Updated classification value ${label}.`,
      oldValues: existing,
      newValues: { label, description, isActive, sortOrder },
    });
  });
  return listsDone(isActive ? "Saved." : "Retired. Assets that have it keep it; it is no longer offered.");
}

/** A category's preselected usage, mobility and ownership for new assets. */
export async function setCategoryClassificationDefaults(
  _previous: AssetSetupFormState,
  formData: FormData,
): Promise<AssetSetupFormState> {
  const actor = await requireSetupActor("configure_categories");
  if (!actor.ok) return fail(actor.message);
  const id = text(formData, "categoryDefinitionId");
  const category = await prisma.assetCategoryDefinition.findFirst({
    where: { id, organizationId: actor.organizationId },
    select: {
      name: true,
      defaultUsageClassificationId: true,
      defaultMobilityClassificationId: true,
      defaultOwnershipClassificationId: true,
    },
  });
  if (!category) return fail("We couldn't find this category. It may have been deleted — refresh the page.");
  const options = await prisma.assetClassification.findMany({
    where: { organizationId: actor.organizationId },
    select: { id: true, kind: true, isActive: true },
  });
  const data: Record<string, string | null> = {};
  for (const kind of CLASSIFICATION_KINDS) {
    const field = CLASSIFICATION_DEFAULT_FIELD[kind];
    const chosen = text(formData, field) || null;
    if (chosen && chosen !== category[field]) {
      const option = options.find((row) => row.id === chosen);
      if (!option || option.kind !== kind || !option.isActive) return fail(`Choose a listed ${CLASSIFICATION_KIND_LABELS[kind].toLowerCase()}.`);
    }
    data[field] = chosen;
  }
  await prisma.$transaction(async (tx) => {
    await tx.assetCategoryDefinition.update({ where: { id }, data });
    await audit(tx, actor, formData, {
      action: "ASSET_CATEGORY_DEFAULTS_UPDATED",
      entityType: "AssetCategoryDefinition",
      entityId: id,
      description: `Updated the defaults for new assets in ${category.name}.`,
      oldValues: {
        defaultUsageClassificationId: category.defaultUsageClassificationId,
        defaultMobilityClassificationId: category.defaultMobilityClassificationId,
        defaultOwnershipClassificationId: category.defaultOwnershipClassificationId,
      },
      newValues: data,
    });
  });
  return done("Defaults saved. They apply to new assets; existing assets are not changed.");
}

/** Which details a category's assets must have; "usual" follows the parent, else the usual ones for the kind. */
export async function setCategoryMustHave(
  _previous: AssetSetupFormState,
  formData: FormData,
): Promise<AssetSetupFormState> {
  const actor = await requireSetupActor("configure_categories");
  if (!actor.ok) return fail(actor.message);
  const id = text(formData, "categoryDefinitionId");
  const category = await prisma.assetCategoryDefinition.findFirst({ where: { id, organizationId: actor.organizationId }, select: { name: true, mustHave: true } });
  if (!category) return fail("We couldn't find this category. It may have been deleted — refresh the page.");
  const mustHave = checked(formData, "usual") ? null : (parseMustHave(formData.getAll("mustHave")) ?? []);
  await prisma.$transaction(async (tx) => {
    await tx.assetCategoryDefinition.update({ where: { id }, data: { mustHave: mustHave ?? Prisma.DbNull } });
    await audit(tx, actor, formData, {
      action: "ASSET_CATEGORY_MUST_HAVE_UPDATED",
      entityType: "AssetCategoryDefinition",
      entityId: id,
      description: `Changed which details ${category.name} must have.`,
      oldValues: { mustHave: parseMustHave(category.mustHave) },
      newValues: { mustHave },
    });
  });
  return done(mustHave ? "Saved." : "Saved. It follows the usual ones.");
}
