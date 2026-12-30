/**
 * Approval policies as the Approvals page shows them: one sentence for each
 * kind of request, the same for everyone. Each is an ordinary workflow with a
 * rule for the whole organisation, so the Studio shows and keeps the same thing.
 */
import { prisma } from "@/lib/prisma";
import { formatDisplayDate } from "@/src/lib/format";
import { readLiveConfig } from "@/src/modules/approvals/services/policy-versions";
import { editableProcess } from "@/src/modules/approvals/lib/editable-policies";
import { loadOrgSnapshot } from "@/src/modules/governance/data/load-snapshot";
import { graphFromSteps } from "@/src/modules/governance/lib/earlier-steps";
import { lineAbove, managersName, managersOf, toTell } from "@/src/modules/governance/lib/authority";
import { APPRAISAL_KIND_CODES, LEAVE_CATEGORY_CODES, OTHER_KIND_CODES, USUAL_FACTS } from "@/src/modules/governance/lib/contexts";
import { baseFacts } from "@/src/modules/governance/lib/facts";
import { dayFrom, dayNumber, isHumanAction, type OrgSnapshot, type WorkflowGraph } from "@/src/modules/governance/lib/model";
import { approversOf, simulate, type Simulation } from "@/src/modules/governance/lib/plan";
import { describeScope, resolveRule } from "@/src/modules/governance/lib/rules";
import { graphOf, sentenceOf, sentenceText, VERB_LABEL, type Sentence, type SentenceVerb } from "@/src/modules/governance/lib/sentence";
import { endRules, setRules } from "@/src/modules/governance/services/authority-setup";
import { applyChange, compareRoutes, loadForRoutes, strandedPeople, strandedRefusal, type PublishImpact, type RouteSummary } from "@/src/modules/governance/services/impact";
import { getGovernancePolicy } from "@/src/modules/governance/services/policy";
import { audit, changing, refuse, type Actor, type Result } from "@/src/modules/governance/services/shared";
import { checkGraph, chooseWorkflow, createTemplate, publishDraft, saveDraft, templateKey, type PublishedTemplates } from "@/src/modules/governance/services/templates";
import { submitDraft } from "@/src/modules/governance/services/workflow-review";
import { getWorkflowEngineSettings } from "@/src/modules/workflow/services/leave-workflow-engine";

export type PolicyGroup = "Leave" | "Appraisals" | "Spending and stock";
/** Where a request goes today, before it has a policy of its own. */
const EARLIER: Record<string, string> = { "leave.vacation": "leave:vacation", "leave.sick": "leave:sick", "leave.personal": "leave:personal", "leave.other": "leave:other", "expense.claim": "expense:claim", "registry.requisition": "registry:requisition" };
/** These end with someone saying yes, or nothing would be paid, bought or issued. */
const NEEDS_APPROVAL = new Set<string>(OTHER_KIND_CODES);

const staff = (org: OrgSnapshot) => [...org.employees.values()].filter((e) => !e.isBoard && ["ACTIVE", "ON_LEAVE"].includes(e.status)).sort((a, b) => a.name.localeCompare(b.name));
const today = () => dayFrom(dayNumber(new Date()));

/** The kinds of request that take a sentence. A leave type with a rule of its own is one too. */
export function sentenceKinds(org: Pick<OrgSnapshot, "rules" | "contexts">): string[] {
  const named = new Set(org.rules.filter((r) => r.kind === "WORKFLOW" && !r.endedAt).map((r) => r.contextCode));
  return [...LEAVE_CATEGORY_CODES, ...[...org.contexts.values()].filter((c) => c.leaveType && named.has(c.code)).map((c) => c.code), ...OTHER_KIND_CODES];
}
export const policyHref = (kind: string) => `/settings/approvals/${encodeURIComponent(kind)}`;

type Found = { templateId: string | null; graph: WorkflowGraph | null; from: "OWN" | "SHARED" | "EARLIER" | "NONE" | "CONFLICT" };

/** What most people get for this kind of request, and where that comes from. */
async function current(organizationId: string, org: OrgSnapshot, published: PublishedTemplates, kind: string): Promise<Found> {
  const rule = resolveRule(org, { kind: "WORKFLOW", contextCode: kind, scope: { scopes: [{ type: "ORGANIZATION", id: null }] }, at: today() });
  if (rule.status === "CONFLICT") return { templateId: null, graph: null, from: "CONFLICT" };
  if (rule.status === "FOUND") {
    const templateId = rule.match.rule.templateId!, own = rule.match.rule.contextCode === kind && !org.rules.some((r) => r.kind === "WORKFLOW" && !r.endedAt && r.templateId === templateId && r.contextCode !== kind);
    return { templateId, graph: published.get(templateId)?.graph ?? null, from: own ? "OWN" : "SHARED" };
  }
  const process = editableProcess(EARLIER[kind] ?? "");
  if (!process) return { templateId: null, graph: null, from: "NONE" };
  const config = await readLiveConfig(organizationId, process);
  const steps = config.type === "leave" || config.type === "requisition" ? config.steps : config.type === "expense" ? [config.approver] : [];
  return { templateId: null, graph: steps.length ? graphFromSteps(steps, config.type === "leave" ? config.kind : "APPROVE") : null, from: steps.length ? "EARLIER" : "NONE" };
}

function run(org: OrgSnapshot, graph: WorkflowGraph, employeeId: string, requestType: string): Simulation {
  const known = { requestType, subjectEmployeeId: employeeId, initiatorUserId: org.employees.get(employeeId)?.userId ?? null, days: 5, amount: null, asOf: today(), ignoreAway: true };
  return simulate(org, graph, { ...known, facts: { ...baseFacts(org, known), ...USUAL_FACTS } });
}

/** "Devon Lee acknowledges. Joan Roy is told. Ryan Cole approves." */
export function routeWords(org: OrgSnapshot, graph: WorkflowGraph, s: Simulation, employeeId: string, requestType: string): string {
  const known = { requestType, subjectEmployeeId: employeeId, days: 5, amount: null, asOf: today() }, request = { ...known, facts: { ...baseFacts(org, known), ...USUAL_FACTS } };
  const words = s.stages.flatMap((p) => {
    if (p.kind === "HOLD") return [`Stops at ${p.stage.name}. ${p.reason}`];
    if (p.kind !== "ASSIGN" || !isHumanAction(p.stage.action)) return [];
    const who = p.officers.slice(0, Math.max(p.required, 1)).map((o) => {
      if (o.userId) return o.name;
      const holders = org.capabilityHolders.get(o.capabilityCode ?? "") ?? [];
      return managersName(o.capabilityCode ?? "") ?? (holders.length === 1 ? org.users.get(holders[0]!)?.name : null) ?? "Anyone with the permission";
    }).join(" and ");
    return [`${who} ${VERB_LABEL[p.stage.action as SentenceVerb] ?? "signs"}.`];
  });
  const told = graph.stages.some((x) => x.alsoTell?.some((t) => t.kind === "BETWEEN")) ? toTell(org, [{ kind: "BETWEEN" }], request, approversOf(org, graph, request)).userIds.map((id) => org.users.get(id)?.name ?? "").filter(Boolean) : [];
  if (told.length) words.splice(1, 0, `${told.join(" and ")} ${told.length === 1 ? "is" : "are"} told.`);
  return words.join(" ") || "Nobody needs to sign.";
}

export type PolicyCard = {
  kind: string; name: string; group: PolicyGroup;
  /** The policy in words. Null when the Studio holds something a sentence cannot say. */
  text: string | null;
  note: string | null;
  href: string; workflowId: string | null;
  people: number; covered: number;
  stuck: { employeeId: string; name: string; reason: string }[];
  /** People an exception sends another way. */
  exceptions: number;
};

const groupOf = (kind: string): PolicyGroup => (kind.startsWith("leave") ? "Leave" : kind.startsWith("appraisal") ? "Appraisals" : "Spending and stock");

export async function loadPolicyCards(organizationId: string): Promise<PolicyCard[]> {
  const { org, published } = await loadForRoutes(organizationId);
  const { appraisalMode } = await getWorkflowEngineSettings(organizationId);
  const at = today(), people = staff(org);
  const appraisals = APPRAISAL_KIND_CODES.filter((c) => c === "appraisal" || org.rules.some((r) => r.kind === "WORKFLOW" && !r.endedAt && r.contextCode === c));
  return Promise.all([...sentenceKinds(org), ...appraisals].map(async (kind): Promise<PolicyCard> => {
    const now = await current(organizationId, org, published, kind), sentence = now.graph ? sentenceOf(now.graph) : null;
    const isAppraisal = kind.startsWith("appraisal");
    const routes = people.map((e) => {
      const w = chooseWorkflow(org, published, e.id, kind, at), graph = w.status === "FOUND" ? w.graph : w.status === "NONE" ? now.graph : null;
      if (!graph) return { e, held: w.status === "CONFLICT" || !isAppraisal && kind !== "inventory.request", reason: w.status === "FOUND" ? "" : w.message };
      const stop = run(org, graph, e.id, kind).stages.find((s) => s.kind === "HOLD");
      return { e, held: stop != null, reason: stop?.kind === "HOLD" ? stop.reason : "" };
    });
    const stuck = routes.filter((r) => r.held).map((r) => ({ employeeId: r.e.id, name: r.e.name, reason: r.reason }));
    const appraisalsOff = isAppraisal && appraisalMode !== "GOVERNANCE";
    return {
      kind, name: org.contexts.get(kind)?.name ?? kind, group: groupOf(kind),
      text: sentence ? sentenceText(sentence, org) : appraisalsOff ? "The direct supervisor evaluates, then HR reviews, then the final approver decides." : now.from === "NONE" ? (kind === "inventory.request" ? "Whoever issues stock decides." : "No policy yet.") : null,
      note: now.from === "CONFLICT" ? "Two rules disagree. End one of them under Exceptions." : null,
      href: isAppraisal ? (appraisalsOff ? "/settings/approvals/people-appraisal" : `/governance/studio/${now.templateId ?? ""}`) : policyHref(kind),
      workflowId: now.templateId, people: people.length, covered: people.length - stuck.length, stuck,
      exceptions: peopleRoutes(org, published, kind, now.graph).filter((r) => r.exception).length,
    };
  }));
}

export type PolicyPage = {
  kind: string; name: string; sentence: Sentence | null; text: string | null;
  /** Custom: made in the Studio with something a sentence cannot say. */
  custom: boolean; workflowId: string | null; from: Found["from"]; seen: string;
  /** Kept in the Studio and not published yet. */
  unpublished: "DRAFT" | "SUBMITTED" | "SCHEDULED" | null;
  needsApproval: boolean; needsReview: boolean; managers: string;
  positions: { id: string; name: string; holder: string | null }[];
  people: PersonRoute[]; names: Record<string, string>;
  history: { version: number; text: string; when: string; by: string | null; live: boolean }[];
};

const seenOf = (now: Found) => `${now.from}:${now.templateId ?? ""}:${now.graph ? JSON.stringify(now.graph).length : 0}:${now.graph?.stages.map((s) => `${s.key}${s.action}`).join() ?? ""}`;

export async function loadPolicy(organizationId: string, kind: string): Promise<PolicyPage | null> {
  const { org, published } = await loadForRoutes(organizationId);
  if (!sentenceKinds(org).includes(kind)) return null;
  const now = await current(organizationId, org, published, kind), sentence = now.graph ? sentenceOf(now.graph) : null;
  const [policy, versions] = await Promise.all([
    getGovernancePolicy(organizationId),
    now.templateId ? prisma.approvalPolicyVersion.findMany({ where: { organizationId, processKey: templateKey(now.templateId) }, orderBy: { version: "desc" }, take: 20 }) : [],
  ]);
  const name = (id: string | null) => org.users.get(id ?? "")?.name ?? null;
  return {
    kind, name: org.contexts.get(kind)?.name ?? kind, sentence, text: sentence ? sentenceText(sentence, org) : null,
    custom: now.graph != null && !sentence, workflowId: now.templateId, from: now.from, seen: seenOf(now),
    unpublished: now.from === "OWN" ? ((["DRAFT", "SUBMITTED", "SCHEDULED"] as const).find((s) => versions.some((v) => v.status === s)) ?? null) : null,
    needsApproval: NEEDS_APPROVAL.has(kind), needsReview: policy.approveWorkflowChanges, managers: managersOf(org, kind),
    positions: [...org.positions.values()].filter((p) => p.isActive && !p.isGovernance).map((p) => ({ id: p.id, name: `${p.title}${p.code ? ` (${p.code})` : ""}`, holder: org.employees.get(p.holderIds[0] ?? "")?.name ?? null })).sort((a, b) => a.name.localeCompare(b.name)),
    people: peopleRoutes(org, published, kind, now.graph), names: Object.fromEntries(staff(org).map((e) => [e.id, e.name])),
    history: versions.filter((v) => v.activatedAt).map((v) => {
      const s = sentenceOf(v.config as unknown as WorkflowGraph);
      return { version: v.version, text: s ? sentenceText(s, org) : "Custom route", when: formatDisplayDate(v.activatedAt!.toISOString()), by: name(v.activatedByUserId), live: v.status === "ACTIVE" };
    }),
  };
}

type PersonRoute = RouteSummary & { /** An exception sends this person another way. */ exception: boolean };
/** The organisation with nothing but its policies: no rule or named approver for anyone in particular. */
const policyOnly = (org: OrgSnapshot): OrgSnapshot => ({ ...org, rules: org.rules.filter((r) => r.scopeType === "ORGANIZATION" || r.contextCode === "conflict_of_interest"), personOverrides: [] });

/** Everyone's own route. `fallback` is used where no rule says which policy applies; an exception keeps its own. */
function peopleRoutes(org: OrgSnapshot, published: PublishedTemplates, kind: string, fallback: WorkflowGraph | null): PersonRoute[] {
  const at = today(), plain = policyOnly(org);
  const route = (org: OrgSnapshot, e: { id: string }): RouteSummary => {
    const w = chooseWorkflow(org, published, e.id, kind, at);
    const graph = w.status === "FOUND" ? w.graph : w.status === "NONE" ? fallback : null;
    if (!graph) return { employeeId: e.id, text: w.status === "FOUND" ? "" : kind === "inventory.request" ? "Whoever issues stock decides." : w.message, state: kind === "inventory.request" ? "OK" : "NONE" };
    const s = run(org, graph, e.id, kind);
    return { employeeId: e.id, text: routeWords(org, graph, s, e.id, kind), state: s.held ? "HELD" : "OK" };
  };
  return staff(org).map((e) => { const own = route(org, e); return { ...own, exception: own.text !== route(plain, e).text }; });
}

const PROPOSED = "proposed";
/** The organisation as it would be with this sentence saved. Nothing is written. */
function withSentence(org: OrgSnapshot, published: PublishedTemplates, kind: string, now: Found, graph: WorkflowGraph) {
  const id = now.from === "OWN" ? now.templateId! : PROPOSED;
  const after: PublishedTemplates = new Map([...published, [id, { definitionId: "", name: "", version: null, graph }]]);
  const next = now.from === "OWN" ? org : applyChange(org, { kind: "RULES", rules: [{ kind: "WORKFLOW", contextCode: kind, scopeType: "ORGANIZATION", scopeId: null, targetPositionId: null, targetUserId: null, templateId: id, isMandatory: false }] });
  return { org: next, published: after };
}

export type PolicyPreview = { error: string | null; text: string; people: (PersonRoute & { name: string; changed: boolean })[]; refusal: string | null; waiting: number };

/** Who would get what, before anything is saved. */
export async function previewPolicy(organizationId: string, kind: string, sentence: Sentence): Promise<PolicyPreview> {
  const { org, published } = await loadForRoutes(organizationId);
  const none = { text: "", people: [], refusal: null, waiting: 0 };
  if (!sentenceKinds(org).includes(kind)) return { ...none, error: "We couldn't find this kind of request. Refresh the page." };
  const now = await current(organizationId, org, published, kind), graph = graphOf(sentence, now.graph);
  const problem = checkSentence(kind, sentence, graph, org);
  if (problem) return { ...none, error: problem };
  const next = withSentence(org, published, kind, now, graph);
  const before = new Map(peopleRoutes(org, published, kind, now.graph).map((r) => [r.employeeId, r.text]));
  const { refusal } = stuckBy(kind, org, published, next);
  return {
    error: null, text: sentenceText(sentence, org), refusal,
    people: peopleRoutes(next.org, next.published, kind, null).map((r) => ({ ...r, name: org.employees.get(r.employeeId)!.name, changed: before.get(r.employeeId) !== r.text })),
    waiting: await prisma.workflowInstance.count({ where: { organizationId, engineVersion: 2, status: { in: ["ACTIVE", "HELD"] }, definition: { sourceKey: now.templateId ?? "" } } }),
  };
}

function checkSentence(kind: string, sentence: Sentence, graph: WorkflowGraph, org: OrgSnapshot): string | null {
  if (NEEDS_APPROVAL.has(kind) && sentence.steps.at(-1)?.verb !== "APPROVE") return "The last step must approve. Without it nothing would be paid, bought or issued.";
  if (sentence.steps.some((s, i) => i < sentence.steps.length - 1 && s.verb !== "APPROVE" && sentence.steps.at(-1)!.verb !== "APPROVE" && s.verb === "RECOMMEND")) return "A recommendation needs someone after it who approves.";
  return checkGraph(graph, org).find((i) => i.level === "error")?.message ?? null;
}

/** Whom this change leaves with nobody. People stuck on some other kind of request already do not stop it. */
function stuckBy(kind: string, org: OrgSnapshot, published: PublishedTemplates, next: { org: OrgSnapshot; published: PublishedTemplates }) {
  const at = today(), name = org.contexts.get(kind)?.name ?? kind, before = strandedPeople(org, published, at);
  const was = new Set(before.map((s) => `${s.employeeId}|${s.requestType}`));
  const stranded = strandedPeople(next.org, next.published, at).filter((s) => s.requestType === name || !was.has(`${s.employeeId}|${s.requestType}`));
  const refusal = strandedRefusal(stranded, before.filter((s) => s.requestType === name));
  const atTop = new Set(peopleAtTop(next.org));
  return { stranded, refusal: refusal && (stranded.some((s) => atTop.has(s.employee)) ? `${refusal} Nobody is above them, so first choose who decides for them under When someone is away.` : refusal) };
}

/** Save the sentence and use it for new requests at once. Open requests keep the route they started on. */
export async function savePolicy(actor: Actor, input: { kind: string; sentence: Sentence; /** What the page showed when it was opened. */ seen: string; note?: string | null }): Promise<Result> {
  const { organizationId } = actor, { kind } = input;
  const { org, published } = await loadForRoutes(organizationId);
  if (!sentenceKinds(org).includes(kind)) return refuse("We couldn't find this kind of request. Refresh the page.");
  const now = await current(organizationId, org, published, kind);
  if (now.from === "CONFLICT") return refuse("Two rules disagree about this policy. End one of them under Exceptions first.");
  if (seenOf(now) !== input.seen) return refuse("Someone changed this policy since you opened it. Refresh to see it.");
  if (now.graph && now.from === "OWN" && !sentenceOf(now.graph)) return refuse("This policy was made in Workflow Studio and does more than a sentence can say. Change it there.");
  const graph = graphOf(input.sentence, now.graph);
  const problem = checkSentence(kind, input.sentence, graph, org);
  if (problem) return refuse(problem);
  const at = today(), next = withSentence(org, published, kind, now, graph);
  const { stranded, refusal } = stuckBy(kind, org, published, next);
  if (refusal) return refuse(`Not saved. ${refusal}`);
  const changes = compareRoutes(org, next.org, published, at, next.published), name = org.contexts.get(kind)!.name;
  const impact: PublishImpact = { changes: changes.slice(0, 200), people: new Set(changes.map((c) => c.employeeId)).size, waiting: 0, covered: staff(org).length, uses: [name], stranded, refusal: null };
  const review = (await getGovernancePolicy(organizationId)).approveWorkflowChanges;

  let templateId = now.from === "OWN" ? now.templateId! : null;
  if (templateId) {
    // A draft someone is working on in the Studio is never written over.
    const open = await prisma.approvalPolicyVersion.findFirst({ where: { organizationId, processKey: templateKey(templateId), status: { in: ["DRAFT", "SUBMITTED"] } }, select: { status: true } });
    if (open) return refuse(open.status === "DRAFT" ? "This policy has an unpublished draft in Workflow Studio. Publish it or discard it there first." : "A change to this policy is waiting to be checked. Decide on it first.");
    const saved = await saveDraft(actor, { templateId, graph, changeNote: input.note ?? null });
    if (!saved.ok) return saved;
  } else {
    const names = new Set((await prisma.workflowTemplate.findMany({ where: { organizationId }, select: { name: true } })).map((t) => t.name.toLowerCase()));
    let title = name, n = 2;
    while (names.has(title.toLowerCase())) { title = `${name} (${n})`; n += 1; }
    const made = await createTemplate(actor, { name: title, description: "Made on the Approvals page.", family: kind.startsWith("leave") ? "leave" : kind, graph });
    if (!made.ok) return made;
    templateId = made.templateId;
  }
  const fresh = await loadOrgSnapshot(organizationId);
  if (review) return submitDraft(actor, { templateId, org: fresh, impact: now.from === "OWN" ? impact : { ...impact, thenUseFor: kind } });
  const live = await publishDraft(actor, { templateId, org: fresh, impact });
  if (!live.ok) return live;
  if (now.from !== "OWN") {
    const used = await assignPolicy(actor, templateId, kind);
    if (!used.ok) return used;
  }
  return { ok: true, message: `Saved. New requests follow it now. Requests already open keep the route they started on.` };
}

/** Make a workflow the policy for this kind of request, for everyone. */
export function assignPolicy(actor: Actor, templateId: string, kind: string): Promise<Result> {
  return setRules(actor, [{ kind: "WORKFLOW", contextCode: kind, scopeType: "ORGANIZATION", scopeId: null, templateId, effectiveFrom: today(), reason: "Set on the Approvals page" }]);
}

export type ExceptionRule = { id: string; kind: "WORKFLOW" | "RELATIONSHIP" | "PERSON"; who: string; what: string; goes: string; from: string; to: string | null; reason: string | null };

/** Everything that differs from the policy, in one list, whichever page once made it. */
export async function listPolicyExceptions(organizationId: string): Promise<ExceptionRule[]> {
  const org = await loadOrgSnapshot(organizationId), at = today();
  const [templates, classes, overrides] = await Promise.all([
    prisma.workflowTemplate.findMany({ where: { organizationId }, select: { id: true, name: true } }),
    prisma.jobClassification.findMany({ where: { organizationId }, select: { id: true, name: true } }),
    prisma.workflowApproverOverride.findMany({ where: { organizationId, revokedAt: null, OR: [{ effectiveTo: null }, { effectiveTo: { gte: at } }] } }),
  ]);
  const show = (d: Date) => formatDisplayDate(d.toISOString());
  const rules = org.rules.filter((r) => !r.endedAt && r.contextCode !== "conflict_of_interest" && (r.scopeType !== "ORGANIZATION" || r.kind === "RELATIONSHIP") && (!r.effectiveTo || r.effectiveTo >= at));
  return [
    ...rules.map((r): ExceptionRule => ({
      id: r.id, kind: r.kind, who: r.scopeType === "CLASSIFICATION" ? (classes.find((c) => c.id === r.scopeId)?.name ?? "A classification") : describeScope(org, r.scopeType, r.scopeId),
      what: org.contexts.get(r.contextCode)?.name ?? r.contextCode,
      goes: r.kind === "WORKFLOW" ? `Follows "${templates.find((t) => t.id === r.templateId)?.name ?? "a deleted workflow"}"` : (org.users.get(r.targetUserId ?? "")?.name ?? org.positions.get(r.targetPositionId ?? "")?.title ?? "Unknown"),
      from: show(r.effectiveFrom), to: r.effectiveTo ? show(r.effectiveTo) : null, reason: r.reason ?? null,
    })),
    ...overrides.map((o): ExceptionRule => ({ id: o.id, kind: "PERSON", who: org.employees.get(o.subjectEmployeeId)?.name ?? "A former employee", what: o.workflowKey === "leave" ? "All leave" : (org.contexts.get(o.workflowKey ?? "")?.name ?? "All requests"), goes: org.users.get(o.approverUserId)?.name ?? "Unknown", from: show(o.effectiveFrom), to: o.effectiveTo ? show(o.effectiveTo) : null, reason: o.reason })),
  ].sort((a, b) => a.who.localeCompare(b.who) || a.what.localeCompare(b.what));
}

export async function endPolicyException(actor: Actor, input: { id: string; kind: ExceptionRule["kind"] }): Promise<Result> {
  const { organizationId } = actor, { org, published } = await loadForRoutes(organizationId), at = today();
  const without: OrgSnapshot = input.kind === "PERSON"
    ? { ...org, personOverrides: await overridesWithout(organizationId, input.id) }
    : { ...org, rules: org.rules.filter((r) => r.id !== input.id) };
  const refusal = strandedRefusal(strandedPeople(without, published, at), strandedPeople(org, published, at));
  if (refusal) return refuse(`Not ended. ${refusal}`);
  if (input.kind !== "PERSON") {
    if (!org.rules.some((r) => r.id === input.id && r.kind === input.kind && (r.kind === "RELATIONSHIP" || r.scopeType !== "ORGANIZATION"))) return refuse("That exception has already ended. Refresh the page.");
    const ended = await endRules(actor, [input.id]);
    return ended.ok ? { ok: true, message: "Ended. The policy applies again." } : ended;
  }
  return changing(organizationId, async (tx) => {
    const row = await tx.workflowApproverOverride.findFirst({ where: { id: input.id, organizationId, revokedAt: null } });
    if (!row) return refuse("That exception has already ended. Refresh the page.");
    await tx.workflowApproverOverride.update({ where: { id: row.id }, data: { revokedAt: new Date(), revokedByUserId: actor.userId } });
    await audit(tx, actor, { action: "REVOKE", entityType: "WorkflowApproverOverride", entityId: row.id, description: "Ended a person's own approver.", before: { subjectEmployeeId: row.subjectEmployeeId, approverUserId: row.approverUserId } });
    return { ok: true as const, message: "Ended. The policy applies again." };
  });
}

async function overridesWithout(organizationId: string, id: string): Promise<OrgSnapshot["personOverrides"]> {
  const rows = await prisma.workflowApproverOverride.findMany({ where: { organizationId, revokedAt: null, id: { not: id } }, orderBy: { createdAt: "desc" } });
  return rows.map((o) => ({ employeeId: o.subjectEmployeeId, userId: o.approverUserId, workflowKey: o.workflowKey, from: o.effectiveFrom, to: o.effectiveTo }));
}

/** Staff with nobody above them who could act, by name. */
export function peopleAtTop(org: OrgSnapshot): string[] {
  return staff(org).filter((e) => !lineAbove(org, { requestType: "leave.vacation", subjectEmployeeId: e.id, days: null, amount: null, asOf: today(), facts: {} }).some((p) => p.userId)).map((e) => e.name);
}
