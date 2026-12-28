/**
 * Validation for giving asset access (pure: the action loads the facts and
 * this decides). Kept separate so every rule has a unit test.
 */
import { isAssetAction, type AssetAction } from "@/src/modules/assets/authz/asset-actions";
import {
  grantIsWithin,
  isKnownCategoryCode,
  type AssetGrant,
  type AssetGroupIndex,
} from "@/src/modules/assets/authz/asset-scope";

export type AssetGrantInput = {
  subjectKind: "user" | "role" | "group" | "department";
  subjectId: string;
  actions: string[];
  organisationWide: boolean;
  categoryCodes: string[];
  locationIds: string[];
  managementGroupIds: string[];
  departmentIds: string[];
  effectiveFrom: Date;
  effectiveUntil: Date | null;
  reason: string | null;
  delegatedFromGrantId: string | null;
};

export type ValidGrant = Omit<AssetGrantInput, "actions"> & { actions: AssetAction[] };

export type GrantValidationContext = {
  /** Location ids that exist (and are active) in the organisation. */
  knownLocationIds: ReadonlySet<string>;
  /** Management group ids that exist (and are active) in the organisation. */
  knownGroupIds: ReadonlySet<string>;
  /** Department ids that exist (and are active) in the organisation. */
  knownDepartmentIds: ReadonlySet<string>;
  /** The subject exists in the organisation. */
  subjectExists: boolean;
  /** Actor may manage asset permissions organisation-wide. */
  actorIsAdministrator: boolean;
  /** For delegation: the parent grant, when it belongs to the actor and is active. */
  parent: (AssetGrant & { effectiveUntil: Date | null; userId: string | null }) | null;
  actorUserId: string;
  /** Location and department trees, so a delegation may name a room inside the parent's building. */
  scopeIndex?: AssetGroupIndex;
};

export type GrantValidationResult =
  | { ok: true; grant: ValidGrant }
  | { ok: false; message: string };

const unique = (values: string[]) => [...new Set(values.map((v) => v.trim()).filter(Boolean))];

export function validateAssetGrantInput(
  input: AssetGrantInput,
  context: GrantValidationContext,
): GrantValidationResult {
  const actions = unique(input.actions);
  if (actions.length === 0) {
    return { ok: false, message: "Choose at least one action." };
  }
  const unknownAction = actions.find((action) => !isAssetAction(action));
  if (unknownAction) {
    return { ok: false, message: `Unknown action: ${unknownAction}.` };
  }

  const categoryCodes = unique(input.categoryCodes);
  const unknownCategory = categoryCodes.find((code) => !isKnownCategoryCode(code));
  if (unknownCategory) {
    return { ok: false, message: `Unknown category: ${unknownCategory}.` };
  }

  const locationIds = unique(input.locationIds);
  if (locationIds.some((id) => !context.knownLocationIds.has(id))) {
    return { ok: false, message: "One of the chosen locations no longer exists." };
  }

  const managementGroupIds = unique(input.managementGroupIds);
  if (managementGroupIds.some((id) => !context.knownGroupIds.has(id))) {
    return { ok: false, message: "One of the chosen management groups no longer exists." };
  }

  const departmentIds = unique(input.departmentIds);
  if (departmentIds.some((id) => !context.knownDepartmentIds.has(id))) {
    return { ok: false, message: "One of the chosen departments no longer exists." };
  }

  const limited =
    categoryCodes.length + locationIds.length + managementGroupIds.length + departmentIds.length > 0;
  if (input.organisationWide && limited) {
    return {
      ok: false,
      message:
        "An organisation-wide grant cannot also be limited to groups, categories, departments or locations.",
    };
  }
  if (!input.organisationWide && !limited) {
    return {
      ok: false,
      message:
        "Limit the grant to at least one group, category, department or location, or make it organisation-wide.",
    };
  }

  if (input.effectiveUntil && input.effectiveUntil <= input.effectiveFrom) {
    return { ok: false, message: "The end date must be after the start date." };
  }

  if (!context.subjectExists) {
    return { ok: false, message: "We couldn't find the person, role, group or department you chose. It may have been removed — refresh the page and choose again." };
  }

  const grant: ValidGrant = {
    ...input,
    actions: actions as AssetAction[],
    categoryCodes,
    locationIds,
    managementGroupIds,
    departmentIds,
  };

  if (input.delegatedFromGrantId) {
    const parent = context.parent;
    if (!parent || parent.id !== input.delegatedFromGrantId) {
      return { ok: false, message: "You can only delegate an active grant of your own." };
    }
    if (parent.userId !== context.actorUserId) {
      return { ok: false, message: "You can only delegate an active grant of your own." };
    }
    if (input.subjectKind === "user" && input.subjectId === context.actorUserId) {
      return { ok: false, message: "Delegate to someone else." };
    }
    if (actions.includes("manage_permissions")) {
      return { ok: false, message: "Permission management cannot be delegated." };
    }
    const child: AssetGrant = {
      id: "new",
      source: input.subjectKind,
      actions: grant.actions,
      organisationWide: grant.organisationWide,
      categoryCodes: grant.categoryCodes,
      locationIds: grant.locationIds,
      managementGroupIds: grant.managementGroupIds,
      departmentIds: grant.departmentIds,
    };
    if (!grantIsWithin(child, parent, context.scopeIndex)) {
      return { ok: false, message: "A delegation cannot be wider than the grant it comes from." };
    }
    if (!input.effectiveUntil) {
      return { ok: false, message: "A delegation needs an end date." };
    }
    if (parent.effectiveUntil && input.effectiveUntil > parent.effectiveUntil) {
      return { ok: false, message: "A delegation cannot outlast the grant it comes from." };
    }
    return { ok: true, grant };
  }

  if (!context.actorIsAdministrator) {
    return { ok: false, message: "Only an asset access administrator can give new access." };
  }
  return { ok: true, grant };
}
