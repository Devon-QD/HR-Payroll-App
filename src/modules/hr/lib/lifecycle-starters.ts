/** Ready-made lists to start a template from. Nothing is used until HR publishes it. Client-safe. */
import type { LifecycleKind } from "@/src/core/lifecycle/requirement-catalogue";
import type { TemplateTaskInput } from "@/src/modules/hr/lib/lifecycle-task-rules";

type Short = [key: string, label: string, over?: Partial<TemplateTaskInput>];
const task = ([taskKey, label, over]: Short): TemplateTaskInput => ({
  taskKey, code: null, label, instructions: null, mandatory: true, neededBy: "COMPLETION", ownerKind: null, ownerId: null, requirementKeys: [], dependsOn: [], needsCheck: false, waivable: true, dueAnchor: null, dueOffsetDays: null, ...over,
});
const before = (days: number) => ({ dueAnchor: "START", dueOffsetDays: -days }) as const;
const after = (days: number) => ({ dueAnchor: "START", dueOffsetDays: days }) as const;
const first = { neededBy: "MILESTONE" } as const;
const own = { ownerKind: "EMPLOYEE" } as const;

const CONTRACT: Short = ["own_contract", "Employment contract is active", { ...first, ...before(3), requirementKeys: ["employment:contract"] }];
const PLACE: Short = ["own_place", "Department and position are set", { ...first, ...before(5), requirementKeys: ["placement:position"] }];
const LOGIN: Short = ["own_login", "Create their login", { ...before(1), requirementKeys: ["access:login"], dependsOn: ["own_contract"] }];
const DOCUMENTS: Short = ["own_documents", "Bring in the required documents", { ...own, ...after(7), requirementKeys: ["documents:required"] }];
const POLICIES: Short = ["own_policies", "Read and acknowledge the policies", { ...own, ...after(14), requirementKeys: ["policies:signatures"] }];
const WELCOME: Short = ["own_welcome", "Show them around and introduce the team", after(1)];

export const STARTERS: { id: string; kind: LifecycleKind; name: string; about: string; tasks: TemplateTaskInput[] }[] = [
  {
    id: "full-start", kind: "onboarding", name: "Full onboarding", about: "Contract, leave approval, pay, equipment, login, documents, policies and a first-month talk.",
    tasks: ([
      CONTRACT, PLACE,
      ["own_leave", "Leave can be approved", { ...before(1), requirementKeys: ["leave:vacation_route", "leave:sick_route"], dependsOn: ["own_place"] }],
      ["own_pay", "Set up their pay", { ...after(5), requirementKeys: ["payroll:salary", "payroll:setup"], dependsOn: ["own_contract"] }],
      ["own_desk", "Prepare their desk and equipment", { ...before(2), dependsOn: ["own_place"] }],
      LOGIN,
      ["own_receipt", "Confirm the equipment they received", { ...own, ...after(3), requirementKeys: ["assets:receipt"], dependsOn: ["own_desk"] }],
      DOCUMENTS, POLICIES, WELCOME,
      ["own_month", "Talk after the first month", { ...after(30), mandatory: false }],
    ] satisfies Short[]).map(task),
  },
  { id: "short-start", kind: "onboarding", name: "Short onboarding", about: "For temporary staff, interns and consultants: contract, login, documents and policies.", tasks: ([CONTRACT, LOGIN, DOCUMENTS, POLICIES, WELCOME] satisfies Short[]).map(task) },
  {
    id: "full-exit", kind: "offboarding", name: "Full exit", about: "Handing over work, equipment, login, an exit talk and the final letter.",
    tasks: ([
      ["own_handover", "Hand over what they approve and look after", { ...before(5), requirementKeys: ["authority:handover"] }],
      ["own_notes", "Write handover notes", { ...own, ...before(3) }],
      ["own_talk", "Exit talk", { ...before(2), mandatory: false }],
      ["own_return", "Return all equipment", { ...first, ...after(0), requirementKeys: ["assets:return"] }],
      ["own_close", "Close their login", { ...first, ...after(0), requirementKeys: ["access:closed"], waivable: false, dependsOn: ["own_handover"] }],
      ["own_letter", "Give the final letter", { ...after(7), dependsOn: ["own_return"] }],
    ] satisfies Short[]).map(task),
  },
];
