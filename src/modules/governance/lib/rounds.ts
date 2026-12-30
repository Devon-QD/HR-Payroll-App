/** The record a route belongs to: a request sent again has a route of its own, "<id>#2". Pure. */
export const recordOf = (subjectId: string): string => subjectId.split("#")[0]!;
