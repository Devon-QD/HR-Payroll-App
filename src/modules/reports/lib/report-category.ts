export type ReportCategoryId =
  | "payroll"
  | "people"
  | "assets"
  | "administration";

export const REPORT_CATEGORY_LABELS: Record<ReportCategoryId, string> = {
  payroll: "Payroll",
  people: "People & HR",
  assets: "Assets",
  administration: "Administration",
};
