import { REQUIREMENT_CATALOGUE, type LifecycleKind } from "@/src/core/lifecycle/requirement-catalogue";
import { PAYROLL_SETUP_CAPABILITIES } from "@/src/modules/auth/lib/capability-check";
import { CODE_REQUIREMENTS } from "@/src/modules/hr/lib/lifecycle-task-rules";

/** Where the work for a task is done. */
export type TaskLink = { label: string; href: string };

/** One To do item per task. */
export const lifecycleItemKey = (kind: LifecycleKind, taskId: string) => `lifecycle:${kind}-${taskId}`;
export const lifecycleTodoHref = (kind: LifecycleKind, taskId: string) => `/notifications?item=${encodeURIComponent(lifecycleItemKey(kind, taskId))}`;

/** What a tied task is waiting for, in words that give no figures or details away. */
export function requirementLabels(kind: LifecycleKind, keys: string[]): string[] {
  return keys.map((key) => REQUIREMENT_CATALOGUE[kind].find((r) => r.key === key)?.label ?? "The information is in place");
}

/** The page the employee uses for a requirement about themself. */
export function selfServiceLink(key: string): TaskLink | null {
  if (key === "documents:required") return { label: "Open my file", href: "/me/documents" };
  if (key === "policies:signatures") return { label: "Read policies", href: "/announcements?view=policies" };
  if (key.startsWith("assets:")) return { label: "Open my equipment", href: "/me/assets" };
  return null;
}

/** The module page for a task, only where the viewer may already open it. */
export function taskLink(
  task: { code: string | null; requirementKeys: string[]; employeeId: string },
  viewer: { employeeId: string | null; can: (permission: string) => boolean; assetsView: boolean },
): TaskLink | null {
  const keys = task.requirementKeys.length ? task.requirementKeys : ((task.code && CODE_REQUIREMENTS[task.code]) || []);
  if (viewer.employeeId === task.employeeId) return keys.map(selfServiceLink).find((link) => link != null) ?? null;
  if (viewer.can("people.manage")) return { label: "Open the case", href: `/people/employees/${task.employeeId}/lifecycle` };
  const about = (area: string) => keys.some((key) => key.startsWith(`${area}:`));
  if (about("payroll") && PAYROLL_SETUP_CAPABILITIES.some(viewer.can)) return { label: "Open payroll details", href: `/payroll/employees/${task.employeeId}` };
  if ((about("assets") || task.code === "ASSIGN_EQUIPMENT") && viewer.assetsView) return { label: "Open their equipment", href: `/people/employees/${task.employeeId}/assets` };
  if (about("access") && viewer.can("administration.view")) return { label: "Open users & roles", href: "/administration/access" };
  return null;
}
