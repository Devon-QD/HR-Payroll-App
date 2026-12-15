/**
 * How new leave is routed on staging, read from the copied data by
 * deploy/staging/run-e2e.sh. Production switched leave to Workflow Studio
 * (GOVERNANCE) on 2026-12-14, so the leave specs follow either mode.
 */
export const LEAVE_GOVERNED = (process.env.E2E_LEAVE_MODE ?? "") === "GOVERNANCE";
