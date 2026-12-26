/**
 * Helpers for making multi-user writes safe under Postgres READ COMMITTED:
 * conditional "claim" updates, transaction-scoped advisory locks, and
 * recognising unique-constraint races so users see a friendly message.
 */

type RawExecutor = {
  $executeRaw: (
    query: TemplateStringsArray,
    ...values: unknown[]
  ) => PromiseLike<number>;
};

/** Thrown when another user changed the record between read and write. */
export class ConcurrentChangeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConcurrentChangeError";
  }
}

/** Optimistic-edit forms: expected `updatedAt` no longer matches the row. */
export const STALE_EDIT_MESSAGE =
  "Someone else saved changes to this record after you opened it. Reload to see their changes, then re-apply yours.";

/**
 * Parses a form `expectedUpdatedAt` ISO value. Empty / invalid → null so
 * callers fall back to unconditional updates (old tabs, non-form callers).
 */
export function parseExpectedUpdatedAt(
  raw: string | null | undefined,
): Date | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const date = new Date(trimmed);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function advisoryLockKey(...parts: string[]): string {
  return parts.join(":");
}

/**
 * Serialises concurrent transactions on the same key until commit/rollback.
 * Only effective inside an interactive `$transaction` client.
 */
export async function lockAdvisoryXact(
  transaction: RawExecutor,
  ...parts: string[]
): Promise<void> {
  const key = advisoryLockKey(...parts);
  await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
}

/**
 * Asserts that a conditional `updateMany` (e.g. `where: { id, status: "DRAFT" }`)
 * matched exactly the expected number of rows. A miss means another request
 * already moved the record on.
 */
export function assertClaimed(
  result: { count: number },
  message: string,
  expected = 1,
): void {
  if (result.count !== expected) {
    throw new ConcurrentChangeError(message);
  }
}

function prismaErrorCode(error: unknown): string | null {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" ? code : null;
  }
  return null;
}

export function isUniqueConstraintError(error: unknown): boolean {
  return prismaErrorCode(error) === "P2002";
}

export function isRecordNotFoundError(error: unknown): boolean {
  return prismaErrorCode(error) === "P2025";
}

/**
 * PostgreSQL chose this transaction to end a deadlock or write conflict and
 * rolled all of it back (Prisma P2034), so running it again is safe.
 */
export function isDeadlockError(error: unknown): boolean {
  return prismaErrorCode(error) === "P2034";
}

/**
 * Plain words for a failure we expect (somebody else got there first), or null
 * for anything else, whose own text may be technical.
 */
export function expectedErrorMessage(error: unknown): string | null {
  if (error instanceof ConcurrentChangeError) {
    return error.message;
  }
  if (isUniqueConstraintError(error)) {
    return "Someone else just saved a conflicting record. Refresh and try again.";
  }
  if (isRecordNotFoundError(error)) {
    return "This record was changed or removed by someone else. Refresh and try again.";
  }
  return null;
}

/**
 * Message for catch blocks whose services throw errors worded for the reader:
 * translates race failures and shows any other error's own text. Where that
 * text could be technical, use expectedErrorMessage with a plain fallback.
 */
export function concurrencyAwareErrorMessage(
  error: unknown,
  fallback: string,
): string {
  return expectedErrorMessage(error) ?? (error instanceof Error ? error.message : fallback);
}
