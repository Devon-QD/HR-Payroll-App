/** What the person preview card on Home shows. */
export type PersonPreview = {
  employeeId: string;
  name: string;
  photoUrl: string | null;
  jobTitle: string | null;
  departmentName: string | null;
  managerName: string | null;
  /** Away today, until a day (null until = another absence). Null = in. */
  away: { until: string | null } | null;
  /** False when the viewer may not see this person's leave: say nothing about it. */
  awayKnown: boolean;
  today: string;
  /** Null when the viewer can't open People records. */
  profileHref: string | null;
};

/**
 * Who sees what in the preview. The same lines as the rest of the app:
 * People records (directory or manage) show the card and the profile link;
 * a manager sees the people below them (as Team availability does); you
 * always see yourself. Whether someone is away follows leave: your own,
 * your team's, or everyone's for leave managers and viewers.
 */
export function personPreviewAccess(input: {
  viewerEmployeeId: string | null;
  employeeId: string;
  canOpenPeople: boolean;
  canSeeAllLeave: boolean;
  isBelowViewer: boolean;
}): { show: boolean; showAway: boolean; showPhoto: boolean; canOpenProfile: boolean } {
  const self = input.viewerEmployeeId !== null && input.viewerEmployeeId === input.employeeId;
  const show = self || input.canOpenPeople || input.isBelowViewer;
  return {
    show,
    showAway: show && (self || input.isBelowViewer || input.canSeeAllLeave),
    // Photos follow canViewProfilePhoto: yourself or People records.
    showPhoto: self || input.canOpenPeople,
    canOpenProfile: input.canOpenPeople,
  };
}
