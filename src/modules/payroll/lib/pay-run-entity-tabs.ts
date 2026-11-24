export type PayRunEntityTabId =
  | "overview"
  | "paysheet"
  | "payslips"
  | "payments"
  | "ach";

/** Sibling navigation for pay-run overview / paysheet / payslips / payments / ACH. */
export function payRunEntityTabs(
  payRunId: string,
  current: PayRunEntityTabId,
) {
  const base = `/payroll/runs/${payRunId}`;
  return [
    { href: base, label: "Overview", current: current === "overview" },
    {
      href: `${base}/paysheet`,
      label: "Paysheet",
      current: current === "paysheet",
    },
    {
      href: `${base}/payslips`,
      label: "Payslips",
      current: current === "payslips",
    },
    {
      href: `${base}/payments`,
      label: "Payments",
      current: current === "payments",
    },
    {
      href: `${base}/ach`,
      label: "ACH",
      current: current === "ach",
    },
  ] as const;
}
