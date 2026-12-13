/**
 * First sign-in of a brand-new install (owner's decision, 2026-12-13): always
 * the same user name and password, changed at first sign-in. Nothing in the
 * install's environment can replace it: installs made before v0.113.0 have a
 * random INITIAL_ADMIN_PASSWORD in stack.env, which kept the default from
 * working after an update.
 */
export const DEFAULT_ADMIN_LOGIN = "administrator";
export const DEFAULT_ADMIN_PASSWORD = "Password123456";

export type AdministratorAccount = {
  email: string;
  mustChangePassword: boolean;
  lastLoginAt: Date | null;
};

/**
 * An install set up by an older version, whose only account is the default
 * administrator nobody has ever signed in with, and whose organisation was
 * never named: give it the default password too. Anything else is in use and
 * is left alone.
 */
export function isUnusedDefaultAdministrator(accounts: AdministratorAccount[], organizationIsDraft: boolean): boolean {
  const [only] = accounts;
  return (
    organizationIsDraft &&
    accounts.length === 1 &&
    only !== undefined &&
    only.email === DEFAULT_ADMIN_LOGIN &&
    only.mustChangePassword &&
    only.lastLoginAt === null
  );
}
