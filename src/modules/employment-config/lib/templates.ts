/**
 * Operating-model starting templates. A template is only a starting point:
 * administrators change any of it in the configuration workspace. Templates
 * never encode statutory rules as compliant defaults; they choose which
 * existing, verified mechanisms are shown and which references are captured.
 *
 * STATE_ENTERPRISE reproduces the existing TURHC contract experience; it is
 * also the built-in configuration until an organisation publishes its own.
 */
import type {
  CaptureRule,
  EmploymentConfigDocument,
  HeaderConfig,
  LayoutCell,
  ModelLayout,
  OperatingModel,
  OverviewSection,
  QuickFactGroup,
  RegisterView,
} from "./config-document";

const R: CaptureRule = { visibility: "REQUIRED" };
const O: CaptureRule = { visibility: "OPTIONAL" };
const H: CaptureRule = { visibility: "HIDDEN" };

const cell = (field: string, extra: Partial<LayoutCell> = {}): LayoutCell => ({ field, ...extra });
const row = (...cells: LayoutCell[]) => ({ cells });
const section = (
  key: string,
  rows: LayoutCell[][],
  extra: Partial<OverviewSection> = {},
): OverviewSection => ({ key, enabled: true, rows: rows.map((cells) => row(...cells)), ...extra });
const HIDE = { emptyDisplay: "HIDE" as const };

/** Capture rules every contract-backed model starts from. */
function contractCapture(overrides: Record<string, CaptureRule>): Record<string, CaptureRule> {
  return {
    job_title: R,
    start_date: R,
    base_salary: R,
    end_date: O,
    official_contract_number: O,
    probation_end_date: O,
    notice_period: O,
    fte: O,
    standard_hours: O,
    signed_date: O,
    document_reference: O,
    notes: O,
    gratuity_eligible: O,
    ...overrides,
  };
}

const PERSON_GROUP: QuickFactGroup = { key: "person", fields: [{ field: "employee_card" }] };
const PAY_GROUP: QuickFactGroup = {
  key: "pay",
  fields: [
    { field: "base_salary" },
    { field: "allowances_monthly" },
    { field: "total_remuneration" },
    { field: "annual_remuneration" },
  ],
};
const PAPERWORK_GROUP: QuickFactGroup = {
  key: "paperwork",
  fields: [{ field: "signed_date", label: "Signed" }, { field: "collection_status", ...HIDE }],
};

/** The existing TURHC fixed-term contract page, field for field. */
function fixedTermLayout(options: { boardRef: boolean; endRequired: boolean }): ModelLayout {
  return {
    enabled: true,
    capture: contractCapture({
      end_date: options.endRequired ? R : O,
      personnel_file_ref: O,
      board_approval_ref: O,
    }),
    header: {
      titleField: "job_title",
      chips: ["status", "classification", "collection", "amended_after_collection", "probation"],
    },
    quickFacts: [
      {
        key: "facts",
        fields: [
          { field: "official_contract_number", label: "Contract #", ...HIDE },
          { field: "start_date", label: "Start" },
          { field: "end_date", label: "End" },
          { field: "remaining_period", ...HIDE },
          { field: "probation_end_date" },
        ],
      },
      PERSON_GROUP,
      PAY_GROUP,
      PAPERWORK_GROUP,
    ],
    overview: [
      section("contract", [
        [cell("contract_action"), cell("job_title"), cell("document_reference")],
        [cell("notes", { span: 4 })],
        [cell("period_timeline", { span: 4 })],
      ], { label: "Contract" }),
      section("leave", [[cell("leave_entitlement", { span: 4 })]], { label: "Leave entitlement by year" }),
      section("allowances", [[cell("allowances", { span: 4 })]]),
      section("gratuity", [[cell("gratuity", { span: 4 })]]),
      section(
        "admin_refs",
        [
          [
            cell("internal_reference"),
            cell("personnel_file_ref"),
            ...(options.boardRef ? [cell("board_approval_ref")] : []),
          ],
        ],
        HIDE,
      ),
    ],
  };
}

function permanentLayout(): ModelLayout {
  return {
    enabled: true,
    capture: contractCapture({
      end_date: H,
      official_contract_number: H,
      gratuity_eligible: H,
      appointment_authority: O,
      appointment_ref: O,
      personnel_file_ref: O,
      establishment_ref: O,
      salary_scale: O,
      incremental_point: { visibility: "OPTIONAL", showWhen: [{ field: "salary_scale", op: "isSet" }] },
      last_increment_date: { visibility: "OPTIONAL", showWhen: [{ field: "salary_scale", op: "isSet" }] },
      next_increment_date: { visibility: "OPTIONAL", showWhen: [{ field: "salary_scale", op: "isSet" }] },
      pension_scheme: O,
      pension_reference: O,
      scheduled_retirement_date: O,
    }),
    header: { titleField: "job_title", chips: ["status", "employment_model", "probation", "milestone"] },
    quickFacts: [
      {
        key: "facts",
        fields: [
          { field: "employment_model", label: "Appointment type" },
          { field: "personnel_file_ref", ...HIDE },
          { field: "establishment_ref", ...HIDE },
          { field: "start_date", label: "Appointment date" },
          { field: "probation_end_date", ...HIDE },
        ],
      },
      PERSON_GROUP,
      {
        key: "salary_progression",
        fields: [
          { field: "salary_scale", ...HIDE },
          { field: "incremental_point", ...HIDE },
          { field: "next_increment_date", ...HIDE },
        ],
      },
      { key: "pay", fields: [{ field: "base_salary", label: "Current salary" }, { field: "allowances_monthly" }, { field: "total_remuneration" }] },
    ],
    overview: [
      section("appointment", [
        [cell("employment_model", { label: "Appointment type" }), cell("job_title", { label: "Office held" }), cell("establishment_ref")],
        [cell("start_date", { label: "Appointment date" }), cell("appointment_authority"), cell("personnel_file_ref")],
        [cell("department"), cell("appointment_ref"), cell("document_reference")],
        [cell("notes", { span: 4 })],
      ]),
      section(
        "salary_progression",
        [
          [cell("salary_scale"), cell("incremental_point"), cell("next_increment_date")],
          [cell("last_increment_date"), cell("base_salary", { label: "Current salary" })],
        ],
        HIDE,
      ),
      section("leave", [[cell("leave_entitlement", { span: 4 })]]),
      section("allowances", [[cell("allowances", { span: 4 })]], { label: "Approved allowances" }),
      section("milestones", [[cell("milestones", { span: 4 })]]),
      section("admin_refs", [[cell("internal_reference"), cell("board_approval_ref")]], HIDE),
      section(
        "additional",
        [[cell("pension_scheme"), cell("pension_reference"), cell("scheduled_retirement_date")]],
        { ...HIDE, label: "Pension and retirement (recorded only)" },
      ),
    ],
  };
}

function temporaryLayout(): ModelLayout {
  return {
    enabled: true,
    capture: contractCapture({
      end_date: R,
      appointment_authority: O,
      appointment_ref: O,
      personnel_file_ref: O,
    }),
    header: { titleField: "job_title", chips: ["status", "employment_model", "collection", "probation"] },
    quickFacts: [
      {
        key: "facts",
        fields: [
          { field: "official_contract_number", label: "Contract #", ...HIDE },
          { field: "employment_model" },
          { field: "start_date" },
          { field: "end_date" },
          { field: "remaining_period", ...HIDE },
        ],
      },
      PERSON_GROUP,
      PAY_GROUP,
      PAPERWORK_GROUP,
    ],
    overview: [
      section("appointment", [
        [cell("employment_model"), cell("job_title", { label: "Temporary position" }), cell("department")],
        [cell("start_date"), cell("end_date"), cell("contract_duration")],
        [cell("appointment_authority"), cell("appointment_ref"), cell("document_reference")],
        [cell("notes", { span: 4 })],
        [cell("period_timeline", { span: 4 })],
      ]),
      section("leave", [[cell("leave_entitlement", { span: 4 })]]),
      section("allowances", [[cell("allowances", { span: 4 })]]),
      section("gratuity", [[cell("gratuity", { span: 4 })]], {
        showWhen: [{ field: "gratuity_eligible", op: "isTrue" }],
      }),
      section("admin_refs", [[cell("internal_reference"), cell("personnel_file_ref")]], HIDE),
    ],
  };
}

function actingLayout(): ModelLayout {
  return {
    enabled: true,
    capture: {
      position: R,
      department: O,
      start_date: R,
      end_date: R,
      remuneration_basis: O,
      acting_allowance: O,
      appointment_authority: O,
      appointment_ref: O,
      notes: O,
    },
    header: { titleField: "position", chips: ["status", "employment_model", "milestone"] },
    quickFacts: [
      {
        key: "facts",
        fields: [
          { field: "substantive_position" },
          { field: "position", label: "Acting position" },
          { field: "start_date", label: "Acting commencement" },
          { field: "end_date", label: "Acting expiration" },
          { field: "remaining_period", ...HIDE },
        ],
      },
      PERSON_GROUP,
      { key: "pay", fields: [{ field: "acting_allowance", ...HIDE }] },
      { key: "admin_refs", fields: [{ field: "appointment_ref", ...HIDE }, { field: "appointment_authority", ...HIDE }] },
    ],
    overview: [
      section("acting", [
        [cell("substantive_position"), cell("position", { label: "Acting position" }), cell("department", { label: "Acting department" })],
        [cell("start_date", { label: "Acting commencement" }), cell("end_date", { label: "Acting expiration" }), cell("contract_duration")],
        [cell("remuneration_basis", { span: 2 }), cell("acting_allowance")],
        [cell("appointment_authority"), cell("appointment_ref", { label: "Approval reference" }), cell("employment_status", { label: "Acting status" })],
        [cell("notes", { span: 4 })],
        [cell("period_timeline", { span: 4 })],
      ]),
      section("admin_refs", [[cell("internal_reference")]], HIDE),
    ],
  };
}

function indefiniteLayout(label: string): ModelLayout {
  return {
    enabled: true,
    capture: contractCapture({ end_date: H, personnel_file_ref: O, pension_scheme: O, scheduled_retirement_date: O }),
    header: { titleField: "job_title", chips: ["status", "employment_model", "collection", "probation"] },
    quickFacts: [
      {
        key: "facts",
        fields: [
          { field: "official_contract_number", label: "Contract #", ...HIDE },
          { field: "employment_model" },
          { field: "start_date" },
          { field: "probation_end_date", ...HIDE },
          { field: "next_milestone", ...HIDE },
        ],
      },
      PERSON_GROUP,
      PAY_GROUP,
      PAPERWORK_GROUP,
    ],
    overview: [
      section(
        "employment",
        [
          [cell("employment_model"), cell("job_title"), cell("department")],
          [cell("start_date"), cell("probation_end_date"), cell("notice_period")],
          [cell("document_reference"), cell("fte"), cell("standard_hours")],
          [cell("notes", { span: 4 })],
        ],
        { label },
      ),
      section("leave", [[cell("leave_entitlement", { span: 4 })]]),
      section("allowances", [[cell("allowances", { span: 4 })]]),
      section("gratuity", [[cell("gratuity", { span: 4 })]], {
        showWhen: [{ field: "gratuity_eligible", op: "isTrue" }],
      }),
      section("milestones", [[cell("milestones", { span: 4 })]]),
      section("admin_refs", [[cell("internal_reference"), cell("personnel_file_ref")]], HIDE),
    ],
  };
}

function otherContractLayout(): ModelLayout {
  const layout = fixedTermLayout({ boardRef: false, endRequired: false });
  layout.header = { titleField: "job_title", chips: ["status", "classification", "collection", "probation"] };
  layout.overview[0] = section("contract", [
    [cell("employment_model"), cell("contract_action"), cell("job_title")],
    [cell("start_date"), cell("end_date"), cell("contract_duration")],
    [cell("document_reference")],
    [cell("notes", { span: 4 })],
    [cell("period_timeline", { span: 4 })],
  ]);
  const gratuity = layout.overview.find((entry) => entry.key === "gratuity");
  if (gratuity) gratuity.showWhen = [{ field: "gratuity_eligible", op: "isTrue" }];
  return layout;
}

function customLayout(): ModelLayout {
  const layout = indefiniteLayout("Employment particulars");
  layout.capture.end_date = O;
  layout.overview[0].rows[1] = row(cell("start_date"), cell("end_date"), cell("probation_end_date"));
  return layout;
}

// ---------------------------------------------------------------------------
// Register views
// ---------------------------------------------------------------------------

export const CLASSIC_VIEW: RegisterView = {
  id: "contracts",
  name: "Contracts",
  modelCodes: [],
  columns: [
    { field: "employee_with_position", label: "Employee" },
    { field: "contract_reference", label: "Contract" },
    { field: "end_date_with_probation", label: "End date" },
    { field: "nearing_end", label: "Nearing end" },
    { field: "net_gratuity", label: "Net gratuity" },
  ],
};

const STATE_ENTERPRISE_VIEW: RegisterView = {
  id: "state-enterprise",
  name: "State enterprise",
  modelCodes: [],
  columns: [
    { field: "employee_with_position", label: "Employee" },
    { field: "employment_model", label: "Employment type" },
    { field: "record_reference", label: "Reference" },
    { field: "end_date", label: "Contract expiration" },
    { field: "next_milestone" },
    { field: "net_gratuity", label: "Est. net gratuity" },
  ],
};

const PUBLIC_SERVICE_VIEW: RegisterView = {
  id: "public-service",
  name: "Public service",
  modelCodes: [],
  includeConcurrent: true,
  columns: [
    { field: "officer_with_office", label: "Officer" },
    { field: "employment_model", label: "Appointment type" },
    { field: "start_date", label: "Effective date" },
    { field: "personnel_or_establishment", label: "Personnel / establishment" },
    { field: "salary_scale" },
    { field: "next_milestone" },
    { field: "employment_status", label: "Appointment status" },
  ],
};

const COMBINED_VIEW: RegisterView = {
  id: "combined",
  name: "All employment",
  modelCodes: [],
  includeConcurrent: true,
  columns: [
    { field: "employee_name", label: "Employee or officer" },
    { field: "position" },
    { field: "employment_model" },
    { field: "start_date", label: "Effective date" },
    { field: "next_milestone" },
    { field: "employment_status" },
  ],
};

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------

const ALL_MILESTONES = [
  "CONTRACT_EXPIRY",
  "ACTING_EXPIRY",
  "TEMPORARY_EXPIRY",
  "PROBATION_END",
  "RENEWAL_REVIEW",
  "SALARY_INCREMENT",
  "RETIREMENT",
] as const;

/** Cards after the first, in this order; any others keep their place after these. */
const OVERVIEW_ORDER = ["allowances", "leave", "gratuity"];

/**
 * Owner's layout (Dec 2026): the first card (Contract / Appointment /
 * Employment particulars) carries the administrative references as its last
 * row (each hidden while empty), then Allowances, Leave entitlement by year,
 * Gratuity, then anything else.
 */
export function tidyOverview(layout: ModelLayout): ModelLayout {
  const [first, ...rest] = layout.overview;
  if (!first) return layout;
  const admin = rest.find((entry) => entry.key === "admin_refs");
  const others = rest.filter((entry) => entry.key !== "admin_refs");
  const inFirst = new Set(first.rows.flatMap((r) => r.cells.map((c) => c.field)));
  const adminCells = (admin?.rows.flatMap((r) => r.cells) ?? [])
    .filter((c) => !inFirst.has(c.field))
    .map((c) => ({ ...c, emptyDisplay: "HIDE" as const }));
  const head = adminCells.length ? { ...first, rows: [...first.rows, row(...adminCells)] } : first;
  const ordered = [
    ...OVERVIEW_ORDER.map((key) => others.find((entry) => entry.key === key)).filter((entry): entry is OverviewSection => Boolean(entry)),
    ...others.filter((entry) => !OVERVIEW_ORDER.includes(entry.key)),
  ];
  return { ...layout, overview: [head, ...ordered] };
}

function models(operatingModel: OperatingModel): Record<string, ModelLayout> {
  const isPublic = operatingModel === "PUBLIC_SERVICE";
  const layouts: Record<string, ModelLayout> = {
    FIXED_TERM: fixedTermLayout({ boardRef: !isPublic, endRequired: true }),
    PERMANENT: permanentLayout(),
    TEMPORARY: temporaryLayout(),
    ACTING: actingLayout(),
    INDEFINITE: indefiniteLayout(isPublic ? "Appointment particulars" : "Employment particulars"),
    OTHER_CONTRACT: otherContractLayout(),
    CUSTOM: customLayout(),
  };
  return Object.fromEntries(Object.entries(layouts).map(([code, layout]) => [code, tidyOverview(layout)]));
}

export function buildTemplate(operatingModel: OperatingModel): EmploymentConfigDocument {
  const base = {
    schemaVersion: 1 as const,
    operatingModel,
    fieldLabels: {},
    models: models(operatingModel),
  };
  switch (operatingModel) {
    case "STATE_ENTERPRISE":
      return {
        ...base,
        defaultModelCode: "FIXED_TERM",
        identification: { mode: "AUTOMATIC" },
        emptyFieldDisplay: "DASH",
        milestones: { terminology: "NEARING_END", dueSoonDays: 30, renewalReviewDays: 90, kinds: [...ALL_MILESTONES] },
        register: {
          views: [CLASSIC_VIEW, STATE_ENTERPRISE_VIEW, COMBINED_VIEW],
          defaultViewId: CLASSIC_VIEW.id,
          allowPersonalViews: true,
          summary: "GRATUITY_EXPOSURE",
        },
      };
    case "PUBLIC_SERVICE":
      return {
        ...base,
        defaultModelCode: "PERMANENT",
        identification: { mode: "HYBRID" },
        emptyFieldDisplay: "NOT_RECORDED",
        milestones: { terminology: "NEXT_MILESTONE", dueSoonDays: 30, renewalReviewDays: 90, kinds: [...ALL_MILESTONES] },
        register: {
          views: [PUBLIC_SERVICE_VIEW, COMBINED_VIEW, CLASSIC_VIEW],
          defaultViewId: PUBLIC_SERVICE_VIEW.id,
          allowPersonalViews: true,
          summary: "MILESTONES",
        },
      };
    case "STATUTORY_AUTHORITY":
      return {
        ...base,
        defaultModelCode: "FIXED_TERM",
        identification: { mode: "HYBRID" },
        emptyFieldDisplay: "DASH",
        milestones: { terminology: "NEXT_MILESTONE", dueSoonDays: 30, renewalReviewDays: 90, kinds: [...ALL_MILESTONES] },
        register: {
          views: [COMBINED_VIEW, STATE_ENTERPRISE_VIEW, PUBLIC_SERVICE_VIEW],
          defaultViewId: COMBINED_VIEW.id,
          allowPersonalViews: true,
          summary: "ACTIVE_RECORDS",
        },
      };
    case "PRIVATE_ENTERPRISE":
      return {
        ...base,
        defaultModelCode: "INDEFINITE",
        identification: { mode: "AUTOMATIC" },
        emptyFieldDisplay: "DASH",
        milestones: { terminology: "NEXT_MILESTONE", dueSoonDays: 30, renewalReviewDays: 60, kinds: [...ALL_MILESTONES] },
        register: {
          views: [COMBINED_VIEW, CLASSIC_VIEW],
          defaultViewId: COMBINED_VIEW.id,
          allowPersonalViews: true,
          summary: "ACTIVE_RECORDS",
        },
      };
    case "CUSTOM":
      return {
        ...base,
        defaultModelCode: "CUSTOM",
        identification: { mode: "HYBRID" },
        emptyFieldDisplay: "DASH",
        milestones: { terminology: "NEXT_MILESTONE", dueSoonDays: 30, renewalReviewDays: 90, kinds: [...ALL_MILESTONES] },
        register: {
          views: [COMBINED_VIEW],
          defaultViewId: COMBINED_VIEW.id,
          allowPersonalViews: true,
          summary: "ACTIVE_RECORDS",
        },
      };
  }
}

/** Configuration in force before an organisation publishes its own. */
export const BUILT_IN_OPERATING_MODEL: OperatingModel = "STATE_ENTERPRISE";

export function builtInConfiguration(): EmploymentConfigDocument {
  return buildTemplate(BUILT_IN_OPERATING_MODEL);
}

/** Layout for a model the document does not mention (admin-created model). */
export function fallbackLayout(recordKind: "CONTRACT" | "CONCURRENT"): ModelLayout {
  return recordKind === "CONCURRENT" ? actingLayout() : customLayout();
}

export type { HeaderConfig };
