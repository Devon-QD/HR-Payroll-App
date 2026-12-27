/**
 * Role catalogue migration (roadmap §2.4) — pure rules, unit-tested without
 * Prisma.
 *
 * The migration is additive: approving a proposal ADDS new template roles
 * beside the user's current ones. Legacy roles are retired separately (role
 * `isActive = false`, never deleted), and only when no active user depends on
 * that legacy role alone. Roles that are not legacy templates are never
 * proposed for change. The hand-made SYSTEM_ADMINISTRATOR_CUSTOM is retirable
 * by owner decision (1 Dec 2026).
 */

import {
  catalogueRoleCodes,
  catalogueRoleTemplates,
} from "@/prisma/access-catalog";

export const ROLE_CATALOGUE_MIGRATION_REASON = "Role catalogue migration";

export type LegacyRoleMapping = {
  /** Catalogue roles proposed for holders of the legacy role. */
  replacements: readonly string[];
  /** What changes for the holder — shown on the review screen. */
  note: string;
};

/**
 * Retired role → the roles that replace it (§2.4 "Replaces / absorbs").
 * SYSTEM_ADMINISTRATOR is a kept role, so it is never listed or proposed.
 */
export const LEGACY_ROLE_MAPPING: Readonly<Record<string, LegacyRoleMapping>> =
  {
    LEAVE_APPROVER: {
      replacements: ["SUPERVISOR"],
      note: "Same approvals, plus the staff directory and birthdays.",
    },
    HR_LEAVE_OFFICER: {
      replacements: ["HR_OFFICER"],
      note: "HR Officer is a superset (adds people records and contracts).",
    },
    HR_ADMINISTRATOR: {
      replacements: ["HR_OFFICER", "ASSET_OFFICER"],
      note: "Asset management moves out of HR into Asset Officer — untick it if this person should stop managing assets.",
    },
    HR_CLERK: {
      replacements: ["HR_OFFICER", "ASSET_OFFICER"],
      note: "Expanded: HR Officer also manages leave, medical documents and disciplinary cases. Untick it if this person should not see those.",
    },
    PAYROLL_CLERK: {
      replacements: ["PAYROLL_ACCOUNTS_OFFICER"],
      note: "Expanded: Payroll / Accounts Officer also prepares pay runs and ACH files.",
    },
    PAYROLL_OFFICER: {
      replacements: ["PAYROLL_ACCOUNTS_OFFICER"],
      note: "Approvals (pay runs, payment batches, statutory overrides, tax adjustments) move to Finance Manager. This person keeps approving only while the legacy role stays active.",
    },
    BANK_EXPORT_OFFICER: {
      replacements: ["PAYROLL_ACCOUNTS_OFFICER"],
      note: "Expanded: Payroll / Accounts Officer also prepares payroll.",
    },
    HR_PAYROLL_ADMINISTRATOR: {
      replacements: ["HR_OFFICER", "PAYROLL_ACCOUNTS_OFFICER"],
      note: "Combination role retired: HR Officer + Payroll / Accounts Officer.",
    },
    SYSTEM_ADMINISTRATOR_CUSTOM: {
      replacements: ["ADMINISTRATOR"],
      note: "Hand-made copy of System Administrator. Retire it once nobody depends on it alone (owner decision 1 Dec 2026).",
    },
    // The 10-role tidy-up (20270328090000_simple_roles).
    DEPARTMENT_MANAGER: {
      replacements: ["SUPERVISOR"],
      note: "Merged into Manager, which allows exactly the same.",
    },
    SUPER_ADMINISTRATOR: {
      replacements: ["SYSTEM_ADMINISTRATOR"],
      note: "Merged into System Administrator, which also opens payroll, HR records and assets. It is never proposed: give it by hand if that is right for this person, or Administrator if it is not.",
    },
    INTAKE_CLERK: {
      replacements: [],
      note: "No longer offered. Give another role if they need one, then remove this one.",
    },
  };

/** Legacy roles the retire action may deactivate. */
export const RETIRABLE_LEGACY_ROLE_CODES = Object.keys(LEGACY_ROLE_MAPPING);

const CATALOGUE_SET = new Set<string>(catalogueRoleCodes);

export function isCatalogueRoleCode(code: string): boolean {
  return CATALOGUE_SET.has(code);
}

export function catalogueRoleName(code: string): string {
  return (
    catalogueRoleTemplates.find((template) => template.code === code)?.name ??
    code
  );
}

export type RoleProposal = {
  /** Catalogue roles to add (excludes ones the user already holds). */
  add: { code: string; because: string[] }[];
  /** Catalogue roles the user already holds. */
  alreadyHeld: string[];
  /** Current roles with no mapping — left exactly as they are. */
  untouched: string[];
  notes: { legacyCode: string; note: string }[];
};

/**
 * Proposed catalogue roles for one user from their current active role codes.
 * EMPLOYEE is reused as-is (nothing to add).
 */
export function proposeCatalogueRoles(
  currentRoleCodes: readonly string[],
): RoleProposal {
  const held = new Set(currentRoleCodes);
  const because = new Map<string, string[]>();
  const untouched: string[] = [];
  const notes: RoleProposal["notes"] = [];

  for (const code of [...held].sort()) {
    const mapping = LEGACY_ROLE_MAPPING[code];

    if (!mapping) {
      if (code !== "EMPLOYEE" && !CATALOGUE_SET.has(code)) {
        untouched.push(code);
      }
      continue;
    }

    notes.push({ legacyCode: code, note: mapping.note });

    for (const replacement of mapping.replacements) {
      const sources = because.get(replacement) ?? [];
      sources.push(code);
      because.set(replacement, sources);
    }
  }

  const ordered = catalogueRoleCodes.filter((code) => because.has(code));

  return {
    add: ordered
      .filter((code) => !held.has(code))
      .map((code) => ({ code, because: because.get(code)! })),
    alreadyHeld: catalogueRoleCodes.filter((code) => held.has(code)),
    untouched,
    notes,
  };
}

/** Roles that prepare payroll (maker). */
export const PAYROLL_PREPARER_ROLE_CODES = [
  "PAYROLL_ACCOUNTS_OFFICER",
  "PAYROLL_OFFICER",
  "PAYROLL_CLERK",
  "HR_PAYROLL_ADMINISTRATOR",
] as const;

/** Roles that approve payroll (checker). */
export const PAYROLL_APPROVER_ROLE_CODES = ["FINANCE_MANAGER"] as const;

export type SodConflict = {
  preparerRoles: string[];
  approverRoles: string[];
  message: string;
};

/**
 * Separation of duties: one person should not both prepare payroll and hold
 * Finance Manager approval rights. This is a warning — the per-record
 * maker-checker (preparer cannot approve their own pay run / batch) still
 * applies at approval time.
 */
export function detectSeparationOfDutiesConflict(
  roleCodes: readonly string[],
): SodConflict | null {
  const held = new Set(roleCodes);
  const preparerRoles = PAYROLL_PREPARER_ROLE_CODES.filter((code) =>
    held.has(code),
  );
  const approverRoles = PAYROLL_APPROVER_ROLE_CODES.filter((code) =>
    held.has(code),
  );

  if (preparerRoles.length === 0 || approverRoles.length === 0) {
    return null;
  }

  return {
    preparerRoles,
    approverRoles,
    message: `Separation of duties: this person would both prepare payroll (${preparerRoles.join(
      ", ",
    )}) and approve it (${approverRoles.join(
      ", ",
    )}). They still cannot approve a pay run or payment batch they prepared, but one person holding both weakens the two-person check.`,
  };
}

export type ActiveAssignment = {
  userId: string;
  userIsActive: boolean;
  roleCode: string;
  source: string;
};

export type RetirementImpact = {
  legacyCode: string;
  replacements: readonly string[];
  /** Active users with an effective assignment to the legacy role. */
  holders: string[];
  /** Holders with none of the replacement roles — retiring would strip them. */
  dependentUsers: string[];
  /** Holders whose legacy assignment comes from a position link. */
  positionSourcedUsers: string[];
  /** Positions whose systemRoleCode still points at the legacy role. */
  linkedPositionCount: number;
  /** True when the role can be retired now. */
  canRetire: boolean;
  blockers: string[];
};

/**
 * Impact of retiring (deactivating) a legacy role, from the active
 * assignments of all users. Blocks while any active user depends on it alone,
 * or while position sync would keep granting it.
 */
export function legacyRoleRetirementImpact(input: {
  legacyCode: string;
  assignments: readonly ActiveAssignment[];
  linkedPositionCount: number;
  /** LEAVE_APPROVER is granted automatically to anyone with direct reports. */
  autoGrantedByPositionSync?: boolean;
}): RetirementImpact {
  const mapping = LEGACY_ROLE_MAPPING[input.legacyCode];
  const replacements = mapping?.replacements ?? [];
  const byUser = new Map<string, Set<string>>();

  for (const assignment of input.assignments) {
    if (!assignment.userIsActive) {
      continue;
    }
    const codes = byUser.get(assignment.userId) ?? new Set<string>();
    codes.add(assignment.roleCode);
    byUser.set(assignment.userId, codes);
  }

  const holders: string[] = [];
  const dependentUsers: string[] = [];

  for (const [userId, codes] of byUser) {
    if (!codes.has(input.legacyCode)) {
      continue;
    }
    holders.push(userId);
    if (!replacements.some((code) => codes.has(code))) {
      dependentUsers.push(userId);
    }
  }

  const positionSourcedUsers = [
    ...new Set(
      input.assignments
        .filter(
          (assignment) =>
            assignment.userIsActive &&
            assignment.roleCode === input.legacyCode &&
            assignment.source === "POSITION",
        )
        .map((assignment) => assignment.userId),
    ),
  ];

  const blockers: string[] = [];

  if (!mapping) {
    blockers.push("Not a legacy template role.");
  }
  if (dependentUsers.length > 0) {
    blockers.push(
      replacements.length > 0
        ? `${dependentUsers.length} active user(s) depend on this role alone — give them the new role first.`
        : `${dependentUsers.length} active user(s) still hold this role — remove it from them first.`,
    );
  }
  if (input.linkedPositionCount > 0) {
    blockers.push(
      `${input.linkedPositionCount} position(s) still link this role (systemRoleCode) — change them first.`,
    );
  }
  if (input.autoGrantedByPositionSync) {
    blockers.push(
      "Position sync still grants this role automatically to people with direct reports.",
    );
  }

  return {
    legacyCode: input.legacyCode,
    replacements,
    holders: holders.sort(),
    dependentUsers: dependentUsers.sort(),
    positionSourcedUsers: positionSourcedUsers.sort(),
    linkedPositionCount: input.linkedPositionCount,
    canRetire: blockers.length === 0,
    blockers,
  };
}

/** Parse `${userId}::${roleCode}` selections from the review form. */
export function parseAssignmentSelections(
  values: readonly string[],
): { userId: string; roleCode: string }[] {
  const seen = new Set<string>();
  const out: { userId: string; roleCode: string }[] = [];

  for (const value of values) {
    const [userId, roleCode, ...rest] = value.split("::");
    if (!userId || !roleCode || rest.length > 0) {
      continue;
    }
    if (!CATALOGUE_SET.has(roleCode)) {
      continue;
    }
    const key = `${userId}::${roleCode}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push({ userId, roleCode });
  }

  return out;
}
