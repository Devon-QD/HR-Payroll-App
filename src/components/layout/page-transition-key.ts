/**
 * Which part of a path the page enter animation follows. Tabs inside one
 * record (My Profile, an employee record) share a key, so switching tabs does
 * not replay the animation on the whole page: only the record body animates
 * (RecordBodyTransition). Every other route animates on each navigation.
 */
export function pageTransitionKey(pathname: string): string {
  const path = (pathname.split(/[?#]/)[0] ?? "").trim() || "/";

  if (path === "/me" || path.startsWith("/me/")) {
    return "/me";
  }

  const record = /^\/(?:people|payroll)\/employees\/([^/]+)(?:\/|$)/.exec(path);
  if (record && record[1] !== "new") {
    return `/people/employees/${record[1]}`;
  }

  return path;
}
