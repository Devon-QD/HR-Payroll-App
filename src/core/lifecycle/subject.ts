/** The person being looked at. Resolved once, inside their organisation. */
export type LifecycleSubject = {
  organizationId: string;
  employeeId: string;
  /** YYYY-MM-DD in the business time zone. */
  today: string;
  /** An exit case is open, so what must come back or be closed counts too. */
  leaving: boolean;
};
