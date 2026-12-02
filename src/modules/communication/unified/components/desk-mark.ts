import type { DeskCode } from "@/src/modules/communication/helpdesk/lib/help-desk-catalogue";

/** The desk's avatar in Messages: two letters on the desk's colour. */
export const DESK_MARK: Record<DeskCode, { text: string; className: string }> = {
  HR: { text: "HR", className: "bg-tint text-primary" },
  ACCOUNTS: { text: "AC", className: "bg-success-bg text-success" },
  ASSETS: { text: "AS", className: "bg-warning-bg text-warning-ink" },
};
