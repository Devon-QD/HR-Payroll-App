/**
 * The name to show for a sign-in account ("who did what").
 *
 * User and Employee both store first and last names, and nothing keeps the
 * account's copy in step when HR corrects a person's name. So the linked
 * person record wins; the account's own names are the fallback for accounts
 * with no person record (administrators, former links).
 *
 * Client-safe: no Prisma import.
 */
export type ActorNameSource = {
  firstName: string;
  lastName: string;
  employee?: { firstName: string; lastName: string } | null;
};

/** Prisma `select` for `actorDisplayName` on a User. */
export const actorNameSelect = {
  firstName: true,
  lastName: true,
  employee: { select: { firstName: true, lastName: true } },
} as const;

function joined(firstName: string | null | undefined, lastName: string | null | undefined): string {
  return `${firstName ?? ""} ${lastName ?? ""}`.replace(/\s+/g, " ").trim();
}

export function actorDisplayName(user: ActorNameSource): string {
  const fromEmployee = user.employee ? joined(user.employee.firstName, user.employee.lastName) : "";
  return fromEmployee || joined(user.firstName, user.lastName);
}

/** The same account with first and last name taken from the linked person when there is one. */
export function withActorNames<T extends ActorNameSource>(user: T): Omit<T, "employee"> {
  const { employee, ...rest } = user;
  const fromEmployee = employee ? joined(employee.firstName, employee.lastName) : "";
  if (!fromEmployee || !employee) return rest;
  return { ...rest, firstName: employee.firstName.trim(), lastName: employee.lastName.trim() };
}
