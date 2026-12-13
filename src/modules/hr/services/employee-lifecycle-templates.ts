import type {
  LifecycleTemplateKind,
  OffboardingCaseReason,
  OnboardingCaseType,
  Prisma,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { dbOrDefault } from "@/src/lib/db-or-default";
import {
  FALLBACK_OFFBOARDING_TASKS,
  FALLBACK_ONBOARDING_TASKS,
  pickOffboardingTemplate,
  pickOnboardingTemplate,
  resolveOffboardingTemplateTasks,
  resolveOnboardingTemplateTasks,
  type LifecycleTemplateCandidate,
  type LifecycleTemplateTaskSpec,
} from "@/src/modules/hr/lib/lifecycle-templates";

type Tx = Prisma.TransactionClient | typeof prisma;

const DEFAULT_ONBOARDING_TASKS = FALLBACK_ONBOARDING_TASKS.map((task) => ({
  ...task,
  mandatory: true,
}));

const DEFAULT_OFFBOARDING_TASKS = FALLBACK_OFFBOARDING_TASKS.map((task) => ({
  ...task,
  mandatory: true,
}));

type DefaultTemplateSeed = {
  kind: LifecycleTemplateKind;
  code: string;
  name: string;
  isDefault: boolean;
  matchCaseType?: OnboardingCaseType | null;
  matchReasonCode?: OffboardingCaseReason | null;
  tasks: LifecycleTemplateTaskSpec[];
};

const DEFAULT_TEMPLATES: DefaultTemplateSeed[] = [
  {
    kind: "ONBOARDING",
    code: "NEW_HIRE",
    name: "New hire onboarding",
    isDefault: true,
    matchCaseType: "NEW_HIRE",
    tasks: DEFAULT_ONBOARDING_TASKS,
  },
  {
    kind: "ONBOARDING",
    code: "CONTINUING",
    name: "Continuing employee onboarding",
    isDefault: false,
    matchCaseType: "CONTINUING",
    tasks: DEFAULT_ONBOARDING_TASKS,
  },
  {
    kind: "OFFBOARDING",
    code: "RESIGNATION",
    name: "Resignation exit",
    isDefault: false,
    matchReasonCode: "RESIGNATION",
    tasks: DEFAULT_OFFBOARDING_TASKS,
  },
  {
    kind: "OFFBOARDING",
    code: "DEFAULT_EXIT",
    name: "Default exit pack",
    isDefault: true,
    tasks: DEFAULT_OFFBOARDING_TASKS,
  },
];

/**
 * Seed org default hire/exit packs when none exist yet (idempotent).
 */
export async function ensureDefaultLifecycleTemplates(
  organizationId: string,
  client: Tx = prisma,
) {
  const existingCount = await client.employeeLifecycleTemplate.count({
    where: { organizationId },
  });

  if (existingCount > 0) {
    return { created: false, count: existingCount };
  }

  for (const template of DEFAULT_TEMPLATES) {
    await client.employeeLifecycleTemplate.create({
      data: {
        organizationId,
        kind: template.kind,
        code: template.code,
        name: template.name,
        isDefault: template.isDefault,
        isActive: true,
        matchCaseType: template.matchCaseType ?? null,
        matchReasonCode: template.matchReasonCode ?? null,
        tasks: {
          create: template.tasks.map((task) => ({
            code: task.code,
            label: task.label,
            sortOrder: task.sortOrder,
            mandatory: task.mandatory ?? true,
          })),
        },
      },
    });
  }

  return { created: true, count: DEFAULT_TEMPLATES.length };
}

async function loadActiveTemplates(
  organizationId: string,
  kind: LifecycleTemplateKind,
  client: Tx,
): Promise<LifecycleTemplateCandidate[]> {
  const rows = await client.employeeLifecycleTemplate.findMany({
    where: {
      organizationId,
      kind,
      isActive: true,
    },
    select: {
      id: true,
      code: true,
      isDefault: true,
      matchCaseType: true,
      matchReasonCode: true,
      version: true,
      tasks: {
        orderBy: { sortOrder: "asc" },
        select: {
          code: true,
          label: true,
          sortOrder: true,
          mandatory: true,
          taskKey: true,
          instructions: true,
          neededBy: true,
          ownerKind: true,
          ownerId: true,
          requirementKeys: true,
          dependsOn: true,
          needsCheck: true,
          waivable: true,
          dueAnchor: true,
          dueOffsetDays: true,
          onlyWhen: true,
        },
      },
    },
    orderBy: [{ isDefault: "desc" }, { code: "asc" }],
  });

  return rows;
}

export type ResolvedTemplate = {
  templateId: string | null;
  templateVersion: number | null;
  tasks: LifecycleTemplateTaskSpec[];
};

/** The template HR chose, else the one that matches. */
function resolved(
  picked: LifecycleTemplateCandidate | null,
  tasks: LifecycleTemplateTaskSpec[],
): ResolvedTemplate {
  return picked?.tasks.length
    ? { templateId: picked.id, templateVersion: picked.version ?? 1, tasks }
    : { templateId: null, templateVersion: null, tasks };
}

function chosen(
  templates: LifecycleTemplateCandidate[],
  templateId: string | null | undefined,
): LifecycleTemplateCandidate[] {
  if (!templateId) return templates;
  const row = templates.find((template) => template.id === templateId);
  if (!row) throw new Error("LIFECYCLE_TEMPLATE_NOT_FOUND");
  return [{ ...row, isDefault: true, matchCaseType: null, matchReasonCode: null }];
}

export async function resolveTasksForOnboardingCase(input: {
  organizationId: string;
  caseType: OnboardingCaseType;
  templateId?: string | null;
  client?: Tx;
}): Promise<ResolvedTemplate> {
  const client = dbOrDefault(input.client);
  await ensureDefaultLifecycleTemplates(input.organizationId, client);
  const templates = chosen(
    await loadActiveTemplates(input.organizationId, "ONBOARDING", client),
    input.templateId,
  );
  return resolved(
    pickOnboardingTemplate(templates, input.caseType),
    resolveOnboardingTemplateTasks(templates, input.caseType),
  );
}

export async function resolveTasksForOffboardingCase(input: {
  organizationId: string;
  reasonCode?: OffboardingCaseReason | null;
  templateId?: string | null;
  client?: Tx;
}): Promise<ResolvedTemplate> {
  const client = dbOrDefault(input.client);
  await ensureDefaultLifecycleTemplates(input.organizationId, client);
  const templates = chosen(
    await loadActiveTemplates(input.organizationId, "OFFBOARDING", client),
    input.templateId,
  );
  return resolved(
    pickOffboardingTemplate(templates, input.reasonCode),
    resolveOffboardingTemplateTasks(templates, input.reasonCode),
  );
}
