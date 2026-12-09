/**
 * The reference type library and starter profiles (R4, client-safe).
 *
 * Nothing here is installed by itself. An administrator picks a profile or
 * individual types in Settings → Registry → Type library; each one is added
 * switched off, with its own numbering ready, for them to review and rename.
 */

import {
  REFERENCE_TYPE_TEMPLATES,
  type Confidentiality,
  type RecordKind,
  type TrackingMode,
} from "@/src/modules/registry/lib/registry-rules";

export const LIBRARY_CATEGORIES = [
  "GOVERNMENT",
  "CORPORATE",
  "PROCUREMENT",
  "HR",
  "FINANCE",
  "ASSETS",
  "ADMINISTRATION",
  "PROJECTS",
  "OTHER",
] as const;
export type LibraryCategory = (typeof LIBRARY_CATEGORIES)[number];
export const LIBRARY_CATEGORY_LABELS: Record<LibraryCategory, string> = {
  GOVERNMENT: "Government and public administration",
  CORPORATE: "Corporate governance",
  PROCUREMENT: "Procurement",
  HR: "Human resources",
  FINANCE: "Finance and payroll",
  ASSETS: "Assets and facilities",
  ADMINISTRATION: "Administration",
  PROJECTS: "Projects and engineering",
  OTHER: "Other",
};

export type LibraryType = {
  code: string;
  name: string;
  description: string;
  category: LibraryCategory;
  trackingMode: TrackingMode;
  recordKind: RecordKind;
  /** Numbers are issued by someone else and registered here, never generated. */
  external: boolean;
  confidentiality: Confidentiality;
};

type Extra = { kind?: RecordKind; external?: boolean; confidential?: boolean };

function entry(
  category: LibraryCategory,
  code: string,
  name: string,
  description: string,
  trackingMode: TrackingMode,
  extra: Extra = {},
): LibraryType {
  return {
    code,
    name,
    description,
    category,
    trackingMode,
    recordKind: extra.kind ?? "GENERAL",
    external: extra.external ?? false,
    confidentiality: extra.confidential ? "CONFIDENTIAL" : "NORMAL",
  };
}

/** The templates offered since v0.63, kept under their codes, with a category. */
const TEMPLATE_CATEGORY: Record<string, LibraryCategory> = {
  EC: "GOVERNMENT",
  SEC: "GOVERNMENT",
  CN: "GOVERNMENT",
  PSS: "GOVERNMENT",
  BN: "CORPORATE",
  MN: "CORPORATE",
  CP: "CORPORATE",
  BM: "CORPORATE",
  BD: "CORPORATE",
  MEMO: "ADMINISTRATION",
  ADM: "ADMINISTRATION",
  COR: "ADMINISTRATION",
  IN: "ADMINISTRATION",
  RQ: "PROCUREMENT",
  PA: "PROCUREMENT",
  EA: "HR",
  FA: "FINANCE",
  ADN: "ASSETS",
  PP: "PROJECTS",
};

const FROM_TEMPLATES: LibraryType[] = REFERENCE_TYPE_TEMPLATES.map((row) =>
  entry(TEMPLATE_CATEGORY[row.code] ?? "OTHER", row.code, row.name, row.description, row.trackingMode, { kind: row.recordKind }),
);

const T: TrackingMode = "TRACKING";
const N: TrackingMode = "NUMBERING_ONLY";

const MORE: LibraryType[] = [
  // Government and public administration
  entry("GOVERNMENT", "SECM", "Secretary's Minute", "Minutes and directions from the Secretary.", T, { kind: "DECISION" }),
  entry("GOVERNMENT", "ECM", "Executive Council Minute", "Minutes of the Executive Council, registered under the Council's own number.", T, { kind: "DECISION", external: true }),
  entry("GOVERNMENT", "CABM", "Cabinet Minute", "Cabinet decisions, registered under Cabinet's own number.", T, { kind: "DECISION", external: true }),
  entry("GOVERNMENT", "MA", "Ministerial Approval", "Approvals given by a Minister.", T, { kind: "DECISION", external: true }),
  entry("GOVERNMENT", "SHA", "Shareholder Approval", "Approvals from the shareholder.", T, { kind: "DECISION", external: true }),
  entry("GOVERNMENT", "GD", "Government Directive", "Directives received from government.", T, { external: true }),
  entry("GOVERNMENT", "EXA", "External Authorisation", "Authorisations issued by an outside body.", T, { external: true }),
  // Corporate governance
  entry("CORPORATE", "BP", "Board Paper", "Papers for the Board of Directors.", T, { kind: "SUBMISSION" }),
  entry("CORPORATE", "BS", "Board Submission", "Formal submissions for a Board decision.", T, { kind: "SUBMISSION" }),
  entry("CORPORATE", "BMN", "Board Minutes", "Minutes of Board meetings.", N, { kind: "MEETING" }),
  entry("CORPORATE", "BR", "Board Resolution", "Resolutions passed by the Board.", T, { kind: "DECISION" }),
  entry("CORPORATE", "BDIR", "Board Directive", "Directives from the Board to management.", T, { kind: "DECISION" }),
  entry("CORPORATE", "CR", "Circular Resolution", "Resolutions passed in writing without a meeting.", T, { kind: "DECISION" }),
  entry("CORPORATE", "CM", "Committee Minutes", "Minutes of committee meetings.", N, { kind: "MEETING" }),
  entry("CORPORATE", "MD", "Management Decision", "Decisions of the management team.", T, { kind: "DECISION" }),
  entry("CORPORATE", "MM", "Management Memorandum", "Memoranda from management.", N),
  // Procurement
  entry("PROCUREMENT", "PR", "Purchase Requisition", "Requests to buy goods or services.", T, { kind: "REQUISITION" }),
  entry("PROCUREMENT", "RFQ", "Request for Quotation", "Requests for quotations from suppliers.", T),
  entry("PROCUREMENT", "RFP", "Request for Proposal", "Requests for proposals.", T),
  entry("PROCUREMENT", "ITT", "Invitation to Tender", "Invitations to tender.", T),
  entry("PROCUREMENT", "TND", "Tender Reference", "Tenders received and their outcome.", T),
  entry("PROCUREMENT", "EVR", "Evaluation Report", "Bid and tender evaluation reports.", T, { confidential: true }),
  entry("PROCUREMENT", "CA", "Contract Award", "Decisions to award a contract.", T, { kind: "DECISION" }),
  entry("PROCUREMENT", "PO", "Purchase Order", "Orders placed with suppliers.", N),
  entry("PROCUREMENT", "GRN", "Goods Received Note", "Goods received against an order.", N),
  entry("PROCUREMENT", "SCC", "Service Completion Certificate", "Confirmation that a service was delivered.", N),
  entry("PROCUREMENT", "PEX", "Procurement Exemption", "Exemptions from the usual procurement rules, with their approvals.", T),
  // Human resources
  entry("HR", "EMP", "Employment Contract", "Contracts of employment.", T, { confidential: true }),
  entry("HR", "CRN", "Contract Renewal", "Renewals of employment contracts.", T, { confidential: true }),
  entry("HR", "CEX", "Contract Extension", "Extensions of employment contracts.", T, { confidential: true }),
  entry("HR", "APL", "Appointment Letter", "Letters of appointment.", N, { kind: "CORRESPONDENCE", confidential: true }),
  entry("HR", "RR", "Recruitment Request", "Requests to fill a post.", T),
  entry("HR", "PRM", "Promotion", "Promotions and their approval.", T, { confidential: true }),
  entry("HR", "DIS", "Disciplinary Matter", "Disciplinary cases.", T, { confidential: true }),
  entry("HR", "GRV", "Employee Grievance", "Grievances raised by staff.", T, { confidential: true }),
  entry("HR", "TR", "Training Request", "Requests for training.", T),
  entry("HR", "SAA", "Salary Adjustment Approval", "Approvals to change an employee's salary.", T, { confidential: true }),
  entry("HR", "ACT", "Acting Appointment", "Acting appointments and their period.", T),
  entry("HR", "SEP", "Separation Document", "Resignations, retirements and terminations.", T, { confidential: true }),
  // Finance and payroll
  entry("FINANCE", "PV", "Payment Voucher", "Payment vouchers.", N),
  entry("FINANCE", "INV", "Invoice", "Supplier invoices, registered under the supplier's number.", N, { external: true }),
  entry("FINANCE", "EXP", "Expenditure Authorisation", "Authorisations to spend.", T),
  entry("FINANCE", "BRQ", "Budget Request", "Requests for budget.", T),
  entry("FINANCE", "BT", "Budget Transfer", "Transfers between budget lines.", T),
  entry("FINANCE", "FR", "Funding Request", "Requests for funding.", T),
  entry("FINANCE", "SAL", "Salary Adjustment", "Salary adjustments put into payroll.", N, { confidential: true }),
  entry("FINANCE", "ALW", "Allowance Approval", "Approvals of allowances.", T),
  entry("FINANCE", "OT", "Overtime Authorisation", "Authorisations to work overtime.", T),
  entry("FINANCE", "PAY", "Payroll Adjustment", "References for payroll adjustments.", N),
  // Assets and facilities
  entry("ASSETS", "AST", "Asset Reference", "References for assets.", N),
  entry("ASSETS", "AAR", "Asset Acquisition Request", "Requests to acquire an asset.", T, { kind: "REQUISITION" }),
  entry("ASSETS", "AAF", "Asset Assignment Form", "Assets assigned to a person or place.", N),
  entry("ASSETS", "ATF", "Asset Transfer Form", "Assets moved between people or places.", N),
  entry("ASSETS", "ADR", "Asset Disposal Request", "Requests to dispose of an asset.", T),
  entry("ASSETS", "AWO", "Asset Write-off Approval", "Approvals to write an asset off.", T, { kind: "DECISION" }),
  entry("ASSETS", "MR", "Maintenance Request", "Requests for maintenance.", T),
  entry("ASSETS", "WO", "Work Order", "Work orders.", N),
  entry("ASSETS", "VR", "Vehicle Request", "Requests to use a vehicle.", T),
  // Administration
  entry("ADMINISTRATION", "CIR", "Circular", "Circulars to staff.", N),
  entry("ADMINISTRATION", "MTG", "Meeting Minutes", "Minutes of internal meetings.", N, { kind: "MEETING" }),
  entry("ADMINISTRATION", "AR", "Administrative Request", "Administrative requests.", T),
  entry("ADMINISTRATION", "TA", "Travel Authorisation", "Authorisations to travel.", T),
  entry("ADMINISTRATION", "GR", "General Request", "General requests.", T),
  // Projects and engineering
  entry("PROJECTS", "PRJ", "Project Reference", "References for projects.", N),
  entry("PROJECTS", "VO", "Variation Order", "Variations to a contract's scope or price.", T),
  entry("PROJECTS", "CHR", "Change Request", "Requests to change a project.", T),
  entry("PROJECTS", "PGR", "Progress Report", "Project progress reports.", N),
  entry("PROJECTS", "RFI", "Request for Information", "Requests for information on a project.", T, { kind: "CORRESPONDENCE" }),
  entry("PROJECTS", "IR", "Inspection Report", "Site and works inspection reports.", N),
  entry("PROJECTS", "CC", "Completion Certificate", "Certificates of completion.", N),
  entry("PROJECTS", "WA", "Work Authorisation", "Authorisations to start work.", T),
  // Other
  entry("OTHER", "LEG", "Legal Record", "Legal matters and opinions.", T, { confidential: true }),
  entry("OTHER", "AGR", "Agreement or Lease", "Agreements and leases.", T),
  entry("OTHER", "HSE", "Health and Safety Record", "Health and safety records.", N),
  entry("OTHER", "ICT", "ICT Service Request", "Requests to the ICT team.", T),
  entry("OTHER", "INC", "Incident Report", "Reports of incidents.", T),
  entry("OTHER", "CMP", "Compliance Record", "Compliance checks and returns.", N),
  entry("OTHER", "QMR", "Quality Record", "Quality management records.", N),
  entry("OTHER", "DOC", "Organisational Document", "Other documents your organisation numbers.", N),
];

export const TYPE_LIBRARY: readonly LibraryType[] = [...FROM_TEMPLATES, ...MORE];

export function libraryType(code: string): LibraryType | undefined {
  return TYPE_LIBRARY.find((row) => row.code === code);
}

export const STARTER_PROFILES = ["GOVERNMENT", "SPC", "CORPORATE", "SME", "CONSTRUCTION", "NGO", "CUSTOM"] as const;
export type StarterProfile = (typeof STARTER_PROFILES)[number];

export const STARTER_PROFILE_DETAILS: Record<StarterProfile, { label: string; hint: string; codes: readonly string[] }> = {
  GOVERNMENT: {
    label: "Government or public sector",
    hint: "Ministry, department or agency: Council and Cabinet papers, correspondence and the core finance and procurement documents.",
    codes: ["SEC", "SECM", "EC", "ECM", "CN", "CABM", "PSS", "MA", "GD", "EXA", "IN", "COR", "MEMO", "CIR", "MTG", "ADM", "TA", "RQ", "RFQ", "ITT", "PO", "GRN", "PV", "EXP", "BRQ", "AST", "ADR", "APL", "DIS", "SEP"],
  },
  SPC: {
    label: "Special-purpose company",
    hint: "A state-owned or special-purpose company with a Board, outside approvals, procurement and projects.",
    codes: ["BN", "BP", "BM", "BD", "BR", "CR", "CP", "CM", "MN", "MD", "SHA", "ECM", "MA", "EXA", "IN", "COR", "MEMO", "RQ", "PA", "RFQ", "ITT", "TND", "EVR", "CA", "PO", "GRN", "PV", "FA", "EA", "EMP", "CRN", "APL", "AST", "ADN", "PP", "PRJ", "LEG", "AGR"],
  },
  CORPORATE: {
    label: "Corporate organisation",
    hint: "A company with a Board and committees, purchasing, HR and legal records.",
    codes: ["BP", "BN", "BM", "BD", "BR", "CP", "CM", "MN", "MD", "MM", "IN", "COR", "MEMO", "CIR", "PR", "PO", "GRN", "INV", "PV", "BRQ", "EMP", "APL", "PRM", "DIS", "GRV", "TR", "AST", "ATF", "ADR", "LEG", "AGR", "CMP"],
  },
  SME: {
    label: "Small or medium business",
    hint: "Just the essentials: letters, memos, orders, invoices, contracts and assets.",
    codes: ["IN", "COR", "MEMO", "PR", "PO", "INV", "PV", "EMP", "APL", "AST", "AGR", "GR"],
  },
  CONSTRUCTION: {
    label: "Construction or engineering",
    hint: "Projects, variations, inspections, site safety and the purchasing around them.",
    codes: ["PRJ", "VO", "CHR", "PGR", "RFI", "IR", "CC", "WA", "WO", "HSE", "INC", "QMR", "RFQ", "PO", "GRN", "SCC", "INV", "PV", "IN", "COR", "MEMO", "MTG", "AGR", "VR", "MR"],
  },
  NGO: {
    label: "NGO or nonprofit",
    hint: "A Board, funding and budgets, projects and the documents donors ask for.",
    codes: ["BN", "BM", "BD", "MN", "IN", "COR", "MEMO", "CIR", "MTG", "FR", "BRQ", "BT", "PV", "EXP", "PR", "PO", "GRN", "TA", "PRJ", "PGR", "AGR", "CMP", "TR"],
  },
  CUSTOM: {
    label: "Custom",
    hint: "Start with nothing and pick the types you want from the library below.",
    codes: [],
  },
};

export function coerceProfile(value: unknown): StarterProfile | null {
  return (STARTER_PROFILES as readonly unknown[]).includes(value) ? (value as StarterProfile) : null;
}
