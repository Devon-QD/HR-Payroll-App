/** Table or photo cards on the People page; remembered per browser. */
export type PeopleLayout = "table" | "cards";
export const PEOPLE_LAYOUT_COOKIE = "people-layout";

export function parsePeopleLayout(value: string | undefined): PeopleLayout {
  return value === "cards" ? "cards" : "table";
}
