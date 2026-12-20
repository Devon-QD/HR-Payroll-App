/**
 * The one dot in Home's header: red when anything is overdue, yellow when
 * something is waiting or coming up, green when nothing is.
 */
export type HomeStatusTone = "overdue" | "upcoming" | "clear";

export function homeStatusTone({
  dueInDays,
  attentionTotal,
  unreadAlertCount,
}: {
  /** Days left on each item that needs this person; below zero is late. */
  dueInDays: (number | undefined)[];
  attentionTotal: number;
  unreadAlertCount: number;
}): HomeStatusTone {
  if (dueInDays.some((days) => days !== undefined && days < 0)) return "overdue";
  if (attentionTotal > 0 || unreadAlertCount > 0) return "upcoming";
  return "clear";
}

export const HOME_STATUS_LABEL: Record<HomeStatusTone, string> = {
  overdue: "Something is overdue",
  upcoming: "Something is waiting or coming up",
  clear: "All clear",
};
