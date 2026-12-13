/** Settings → Updates → Install: the request the server's helper picks up. Pure and client-safe. */

/** The helper looks every 5 minutes; after this long without a sign of it, don't offer Install. */
export const UPDATE_HELPER_MAX_AGE_MS = 15 * 60 * 1000;

export function isUpdateHelperReady(lastSeen: Date | null | undefined, now: Date = new Date()): boolean {
  return Boolean(lastSeen) && now.getTime() - lastSeen!.getTime() <= UPDATE_HELPER_MAX_AGE_MS;
}

export type UpdateRunView = {
  id: string;
  version: string;
  status: "REQUESTED" | "RUNNING" | "OK" | "FAILED";
  detail: string | null;
  requestedAt: string;
};

export function isUpdateUnderway(run: Pick<UpdateRunView, "status"> | null): boolean {
  return run?.status === "REQUESTED" || run?.status === "RUNNING";
}

export function toUpdateRunView(run: {
  id: string;
  uploadName: string | null;
  status: string;
  detail: string | null;
  requestedAt: Date;
}): UpdateRunView {
  const known = ["REQUESTED", "RUNNING", "OK", "FAILED"] as const;
  return {
    id: run.id,
    version: run.uploadName ?? "",
    status: known.find((status) => status === run.status) ?? "FAILED",
    detail: run.detail,
    requestedAt: run.requestedAt.toISOString(),
  };
}
