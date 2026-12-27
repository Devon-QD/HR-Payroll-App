import { settingsGroups } from "@/src/config/settings-nav.config";

/** One question an administrator has about approvals, and the page that answers it. */
export type ApprovalArea = { question: string; answer: string; label: string; href: string };

const AREAS: readonly Omit<ApprovalArea, "label">[] = [
  { question: "Who approves this, and is anything missing?", answer: "Every route in the app and any gaps. Start here.", href: "/settings/approvals" },
  { question: "Change the steps a leave request goes through", answer: "Add, remove or reorder the steps, try it on a real person, then publish.", href: "/governance/studio" },
  { question: "Who does this person answer to?", answer: "The officer for each person, and exceptions for one person.", href: "/governance/relationships" },
  { question: "Who may sign, and who covers for them?", answer: "What each officer may sign, up to which limit, and cover while they are away.", href: "/governance/authority" },
  { question: "What if the approver is away, or is the same person twice?", answer: "The rules for awkward cases, for every route in Workflow Studio.", href: "/governance/settings" },
  { question: "When are reminders sent, and what if nobody answers?", answer: "Reminders, escalation, and other routes for some people.", href: "/people/leave/workflow" },
];

/** The areas this viewer can open, named exactly as in Settings. */
export function approvalAreas(canAny: (...permissions: string[]) => boolean): ApprovalArea[] {
  const items = settingsGroups.flatMap((group) => group.items);
  return AREAS.flatMap((area) => {
    const item = items.find((entry) => entry.href === area.href);
    return item && canAny(...item.anyOf) ? [{ ...area, label: item.label }] : [];
  });
}
