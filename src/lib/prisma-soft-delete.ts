/**
 * People deleted because they were added in error (v0.51.0) are soft
 * deleted: `hr.employees.deletedAt` is set and the row is kept for the audit
 * trail. This hides them from every direct read of the Employee model
 * (lists, counts, look-ups by id), so pages, pickers, reports, payroll
 * readiness and the directory search all skip them without each query
 * having to remember to.
 *
 * Reads that must still see them (audit labels) pass `deletedAt` themselves,
 * for example `...INCLUDE_DELETED_EMPLOYEES`; any `deletedAt` key in the
 * where clause turns the default off. Writes are never changed.
 */

/** Spread into an Employee `where` to read deleted people too. */
export const INCLUDE_DELETED_EMPLOYEES = { deletedAt: undefined } as const;

const READ_OPERATIONS = new Set([
  "findMany",
  "findFirst",
  "findFirstOrThrow",
  "findUnique",
  "findUniqueOrThrow",
  "count",
  "aggregate",
  "groupBy",
]);

type Args = { where?: Record<string, unknown> } & Record<string, unknown>;

export function hideDeletedEmployees<A>(operation: string, args: A): A {
  if (!READ_OPERATIONS.has(operation)) return args;
  const current = (args ?? {}) as Args;
  const where = current.where;
  if (where && Object.prototype.hasOwnProperty.call(where, "deletedAt")) return args;
  return { ...current, where: { ...(where ?? {}), deletedAt: null } } as A;
}
