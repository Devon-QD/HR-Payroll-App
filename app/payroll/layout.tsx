import type { ReactNode } from "react";

import { PayrollSectionChrome } from "@/src/modules/payroll/components/payroll-section-chrome";

/**
 * Payroll section shell — hub chrome (Payroll / {child} + PayrollNav) persists
 * across Readiness, Runs, Salaries, and Gratuity. Deep routes skip chrome and
 * keep their own identity rows (see PayrollSectionChrome).
 */
export default function PayrollLayout({ children }: { children: ReactNode }) {
  return <PayrollSectionChrome>{children}</PayrollSectionChrome>;
}
