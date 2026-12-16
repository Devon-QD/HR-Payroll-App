/**
 * First Citizens bank-file profile settings: the shape, the defaults, and
 * reading/checking what is stored. Kept apart from first-citizens-export.ts so
 * the settings editor (a client component) can use them without pulling the
 * Excel library (about 1.4 MB) into the browser. No imports on purpose.
 */
/** First Citizens ODFI routing (TT ACH participant list). */
export const FIRST_CITIZENS_ODFI_ROUTING = "010100013";

export type FirstCitizensConfiguration = {
  profileName?: string;
  originatingInstitution?: string;
  /** Masked debit account shown on control sheet only when full number unavailable. */
  balanceAccountMasked?: string;
  /**
   * Company / originator id — optional. Only used if an older FCB_Payroll_{id}_*
   * filename convention is reintroduced. Production filename is
   * FCB_ACH_SALARY_YYYYMMDD.txt (no company id).
   */
  companyAchId?: string | null;
  /**
   * Originating DFI routing for NACHA trace numbers (defaults to First Citizens).
   */
  odfiRoutingNumber?: string | null;
  templateName?: string | null;
  /** PPD (payroll default) or CCD. */
  achType?: "PPD" | "CCD";
  effectiveDateRule?: "PERIOD_END" | "PAYMENT_DATE" | "EXPLICIT";
  /** Required on FCB ACH form (e.g. Payroll). */
  globalAddenda?: string;
  /** Often the payroll period label (e.g. July 2026). */
  discretionaryData?: string;
  /** Required on FCB ACH form (e.g. Salary). */
  entryDescription?: string;
  transactionType?: "Credit" | "Debit";
  defaultPurposeCode?: string;
  exportFormat?: string;
  exportVersion?: string;
  /** Kill switch reserved for future Default Transactions format — not used by legacy no-header V1. */
  importFileDisabled?: boolean;
  importDisabledReason?: string;
};

export const DEFAULT_FIRST_CITIZENS_CONFIGURATION: FirstCitizensConfiguration = {
  profileName: "First Citizens payroll",
  originatingInstitution: "First Citizens",
  odfiRoutingNumber: FIRST_CITIZENS_ODFI_ROUTING,
  achType: "PPD",
  effectiveDateRule: "PERIOD_END",
  globalAddenda: "Payroll",
  discretionaryData: "",
  entryDescription: "Salary",
  transactionType: "Credit",
  defaultPurposeCode: "COMPENSATION OF EMPLOYEES",
  exportFormat: "MANUAL_WORKSHEET",
  exportVersion: "1",
  importFileDisabled: false,
  importDisabledReason: "",
};

export function parseFirstCitizensConfiguration(
  value: unknown,
): FirstCitizensConfiguration {
  if (typeof value !== "object" || value == null || Array.isArray(value)) {
    return { ...DEFAULT_FIRST_CITIZENS_CONFIGURATION };
  }
  const record = value as Record<string, unknown>;
  const parsed: FirstCitizensConfiguration = {
    ...DEFAULT_FIRST_CITIZENS_CONFIGURATION,
    profileName:
      typeof record.profileName === "string"
        ? record.profileName
        : DEFAULT_FIRST_CITIZENS_CONFIGURATION.profileName,
    originatingInstitution:
      typeof record.originatingInstitution === "string"
        ? record.originatingInstitution
        : DEFAULT_FIRST_CITIZENS_CONFIGURATION.originatingInstitution,
    balanceAccountMasked:
      typeof record.balanceAccountMasked === "string"
        ? record.balanceAccountMasked
        : undefined,
    companyAchId:
      typeof record.companyAchId === "string" ? record.companyAchId : null,
    odfiRoutingNumber:
      typeof record.odfiRoutingNumber === "string"
        ? record.odfiRoutingNumber
        : DEFAULT_FIRST_CITIZENS_CONFIGURATION.odfiRoutingNumber,
    templateName:
      typeof record.templateName === "string" ? record.templateName : null,
    achType: record.achType === "CCD" ? "CCD" : "PPD",
    effectiveDateRule:
      record.effectiveDateRule === "PAYMENT_DATE" ||
      record.effectiveDateRule === "EXPLICIT"
        ? record.effectiveDateRule
        : "PERIOD_END",
    globalAddenda:
      typeof record.globalAddenda === "string"
        ? record.globalAddenda
        : DEFAULT_FIRST_CITIZENS_CONFIGURATION.globalAddenda,
    discretionaryData:
      typeof record.discretionaryData === "string"
        ? record.discretionaryData
        : DEFAULT_FIRST_CITIZENS_CONFIGURATION.discretionaryData,
    entryDescription:
      typeof record.entryDescription === "string"
        ? record.entryDescription
        : DEFAULT_FIRST_CITIZENS_CONFIGURATION.entryDescription,
    transactionType: record.transactionType === "Debit" ? "Debit" : "Credit",
    defaultPurposeCode:
      typeof record.defaultPurposeCode === "string"
        ? record.defaultPurposeCode
        : DEFAULT_FIRST_CITIZENS_CONFIGURATION.defaultPurposeCode,
    exportFormat:
      typeof record.exportFormat === "string"
        ? record.exportFormat
        : DEFAULT_FIRST_CITIZENS_CONFIGURATION.exportFormat,
    exportVersion:
      typeof record.exportVersion === "string"
        ? record.exportVersion
        : DEFAULT_FIRST_CITIZENS_CONFIGURATION.exportVersion,
    importFileDisabled: record.importFileDisabled === true,
    importDisabledReason:
      typeof record.importDisabledReason === "string"
        ? record.importDisabledReason
        : DEFAULT_FIRST_CITIZENS_CONFIGURATION.importDisabledReason,
  };

  return normalizeFirstCitizensConfiguration(parsed);
}

/**
 * Upgrade legacy / blank First Citizens profile values to bank-form defaults.
 * - empty Global Addenda → Payroll
 * - empty / "Salaries" Entry Description → Salary
 */
export function normalizeFirstCitizensConfiguration(
  config: FirstCitizensConfiguration,
): FirstCitizensConfiguration {
  const globalAddenda =
    config.globalAddenda?.trim() ||
    DEFAULT_FIRST_CITIZENS_CONFIGURATION.globalAddenda!;
  let entryDescription = config.entryDescription?.trim() || "";
  if (!entryDescription || /^salaries$/i.test(entryDescription)) {
    entryDescription = DEFAULT_FIRST_CITIZENS_CONFIGURATION.entryDescription!;
  }
  const purposeCode =
    config.defaultPurposeCode?.trim() ||
    DEFAULT_FIRST_CITIZENS_CONFIGURATION.defaultPurposeCode!;

  return {
    ...config,
    globalAddenda,
    entryDescription,
    defaultPurposeCode: purposeCode,
    transactionType: config.transactionType === "Debit" ? "Debit" : "Credit",
    discretionaryData: config.discretionaryData?.trim() ?? "",
  };
}

/**
 * Validate + normalize configuration before persisting a First Citizens profile.
 */
export function prepareFirstCitizensConfigurationForStorage(
  value: unknown,
): { ok: true; config: FirstCitizensConfiguration } | { ok: false; errors: string[] } {
  const config = normalizeFirstCitizensConfiguration(
    parseFirstCitizensConfiguration(value),
  );
  const errors: string[] = [];
  if (!config.globalAddenda?.trim()) {
    errors.push("Global Addenda is required (e.g. Payroll).");
  }
  if (!config.entryDescription?.trim()) {
    errors.push("Entry Description is required (e.g. Salary).");
  }
  if (!config.defaultPurposeCode?.trim()) {
    errors.push("Purpose Code is required (e.g. COMPENSATION OF EMPLOYEES).");
  }
  if (!config.balanceAccountMasked?.trim()) {
    errors.push(
      "Balance Account is required (masked label as shown on Business Online, e.g. xxx5620 - TTD).",
    );
  }
  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, config };
}
