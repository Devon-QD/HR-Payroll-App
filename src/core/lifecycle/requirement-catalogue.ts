/**
 * Requirements a task can be tied to. When the owning module reports the
 * requirement as met, the task settles itself. Client-safe.
 */
export type LifecycleKind = "onboarding" | "offboarding";

export const REQUIREMENT_CATALOGUE: Record<LifecycleKind, { key: string; label: string }[]> = {
  onboarding: [
    { key: "employment:contract", label: "Employment contract is active" },
    { key: "placement:position", label: "Department and position are set" },
    { key: "leave:vacation_route", label: "Vacation leave can be approved" },
    { key: "leave:sick_route", label: "Sick leave can be approved" },
    { key: "payroll:salary", label: "Salary is entered" },
    { key: "payroll:setup", label: "Payroll details are complete" },
    { key: "assets:receipt", label: "Equipment is confirmed as received" },
    { key: "supplies:starter_kit", label: "Starter supplies are handed out" },
    { key: "access:login", label: "They have an active login" },
    { key: "documents:required", label: "Required documents are on file" },
    { key: "policies:signatures", label: "Policies are acknowledged" },
  ],
  offboarding: [
    { key: "assets:return", label: "All equipment is returned or settled" },
    { key: "access:closed", label: "Their login is closed" },
    { key: "authority:handover", label: "What they approve and look after is handed over" },
  ],
};
