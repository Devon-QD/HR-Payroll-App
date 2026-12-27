/**
 * The short welcome on My Profile for someone new. A step is done when the
 * record says so; the two "have a look" steps are done once opened. Pure.
 */
import { addIsoDays } from "@/src/modules/hr/lib/whos-out-live";

/** How long after the first day it still shows by itself. */
export const GETTING_STARTED_DAYS = 60;

/** Steps that are only there to look at, so opening one is doing it. */
export const LOOK_STEPS = {
  leave: "/me/leave/new",
  payslip: "/guides#read-payslip",
} as const;
export type LookStep = keyof typeof LOOK_STEPS;
export const isLookStep = (value: unknown): value is LookStep => typeof value === "string" && Object.hasOwn(LOOK_STEPS, value);

/** Kept beside the steps: put away with "Skip for now". */
export const SKIPPED = "skip";

export const cleanGettingStarted = (values: readonly string[]) => [...new Set(values.filter((v) => v === SKIPPED || isLookStep(v)))];

export type GettingStartedStep = {
  id: "details" | "emergency" | "td1" | LookStep;
  label: string;
  detail: string;
  done: boolean;
  /** A plain link, or null for a step that is ticked by opening it. */
  href: string | null;
};
export type GettingStarted = { steps: GettingStartedStep[]; done: number };

export function gettingStarted(input: {
  today: string;
  hireDate: string;
  /** Asked for from Guides: show it whatever the date, and even if skipped. */
  asked: boolean;
  saved: readonly string[];
  hasPhone: boolean;
  hasAddress: boolean;
  hasEmergencyContact: boolean;
  hasTd1: boolean;
  canAskForLeave: boolean;
}): GettingStarted | null {
  const saved = cleanGettingStarted(input.saved);
  const year = input.today.slice(0, 4);
  const steps: GettingStartedStep[] = [
    { id: "details", label: "Check your phone and address", detail: "So we can reach you", done: input.hasPhone && input.hasAddress, href: "/me#update-details" },
    { id: "emergency", label: "Add an emergency contact", detail: "Who we call if you need help", done: input.hasEmergencyContact, href: "/me#update-details" },
    { id: "td1", label: `Hand in your TD1 for ${year}`, detail: "Without it, more tax is taken from your pay", done: input.hasTd1, href: "/guides#hand-in-td1" },
    ...(input.canAskForLeave
      ? [{ id: "leave" as const, label: "See how to ask for leave", detail: "Nothing is sent until you say so", done: saved.includes("leave"), href: null }]
      : []),
    { id: "payslip", label: "See how to read your payslip", detail: "What each part means", done: saved.includes("payslip"), href: null },
  ];
  const done = steps.filter((s) => s.done).length;
  if (!input.asked) {
    if (saved.includes(SKIPPED) || done === steps.length) return null;
    if (input.today > addIsoDays(input.hireDate, GETTING_STARTED_DAYS)) return null;
  }
  return { steps, done };
}
