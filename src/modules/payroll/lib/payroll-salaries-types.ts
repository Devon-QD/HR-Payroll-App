/** Client-safe payroll salary roster DTOs (no Prisma / pg). */

export type PayrollSalaryRow = {
  employeeId: string;
  employeeNumber: string;
  displayName: string;
  /** Workforce / pay-run payee group (EMPLOYEE, BOARD, …). */
  workforceCategory: string;
  workforceCategoryLabel: string | null;
  departmentName: string | null;
  positionTitle: string | null;
  payFrequency: string | null;
  currency: string | null;
  /** Standing rate from the live current contract, in its pay basis. Null when none. */
  baseSalary: number | null;
  /** SALARIED: baseSalary is monthly. DAILY / HOURLY: it is per day or per hour. */
  payBasis: "SALARIED" | "DAILY" | "HOURLY";
  /** Current-month contract allowances, normalised then prorated by paid days. */
  monthlyAllowances: number | null;
  /**
   * Expected gross for the current calendar month from contract segments
   * (gaps unpaid). Falls back to standing base+allowances when no segments.
   */
  grossPay: number | null;
  /** Taxable pay for the current calendar month (segment-aware). */
  monthlyTaxableEarnings: number | null;
  hasCurrentContract: boolean;
  /** Paid calendar days in the current month covered by a contract. */
  paidDays: number;
  /** Calendar days in the current month with no contract (unpaid break). */
  unpaidGapDays: number;
  /** Number of distinct contract pay segments in the current month. */
  segmentCount: number;
  /** Human-readable coverage note when the month is split or has gaps. */
  coverageNote: string | null;
  isReady: boolean;
};

export type PayrollSalariesGroupCount = {
  value: string;
  label: string;
  count: number;
};

export type PayrollSalariesData = {
  rows: PayrollSalaryRow[];
  totalCount: number;
  /** Counts across the org (unfiltered by search/group) for filter chips. */
  groupCounts: PayrollSalariesGroupCount[];
  /** Calendar month used for segment estimates (UTC). */
  coveragePeriodLabel: string;
};

export type PayrollSalariesFilters = {
  query?: string;
  /** Pay-run payee group / workforce category (EMPLOYEE | BOARD | …). */
  payeeGroup?: string;
};
