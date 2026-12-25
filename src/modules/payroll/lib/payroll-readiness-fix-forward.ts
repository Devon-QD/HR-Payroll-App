/** Tells bank-detail blockers from the rest, so Readiness can offer the bulk import. */
const BANKING_ISSUE_MATCHERS = [
  /payment instruction/i,
  /bank \/ institution/i,
  /account number/i,
  /account holder/i,
  /account type/i,
  /savings or chequing/i,
];

export function isBankingReadinessIssue(issue: string): boolean {
  return BANKING_ISSUE_MATCHERS.some((pattern) => pattern.test(issue));
}
