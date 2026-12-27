/** A request in the employee's own terms: where it is, what is left, what they must do. Pure. */
import type { GovernedRequest } from "@/src/modules/governance/data/my-tasks";

export type RequestProgress = {
  tone: "you" | "moving" | "held" | "good" | "bad" | "closed";
  headline: string;
  detail: string | null;
  steps: { key: string; name: string; state: "DONE" | "NOW" | "NEXT" }[];
  done: number;
  total: number;
  /** What the employee has to do now. */
  todo: string[];
  /** What officers wrote that the employee may read, newest first. */
  comments: { text: string; stage: string; at: string }[];
  /** When the employee signed that they had read it. */
  acknowledgedAt: string | null;
};

const ENDED: Record<string, { tone: RequestProgress["tone"]; headline: string }> = {
  APPROVED: { tone: "good", headline: "Approved" }, ACKNOWLEDGED: { tone: "good", headline: "Recorded" }, NOTIFIED: { tone: "good", headline: "Recorded" },
  REJECTED: { tone: "bad", headline: "Not approved" }, RETURNED: { tone: "you", headline: "Sent back to you" }, CANCELLED: { tone: "closed", headline: "Cancelled" },
};
const OWN_WORK: Record<string, string> = { SELF_ASSESS: "Rate yourself", RESPOND: "Read it and give your answer", ACKNOWLEDGE: "Read it and sign" };

export function progressOf(request: GovernedRequest, input: { /** Papers still owed. */ outstanding?: string[]; /** How the request's own page words a finished one. */ finished?: string } = {}): RequestProgress {
  const stages = request.stages.filter((s) => s.status !== "SKIPPED");
  const steps = stages.map((s) => ({ key: s.key, name: s.name, state: s.status === "DONE" ? ("DONE" as const) : s.status === "WAITING" ? ("NEXT" as const) : ("NOW" as const) }));
  const now = stages.filter((s) => s.status === "CURRENT"), held = stages.filter((s) => s.status === "HELD");
  const outstanding = input.outstanding ?? [];
  const todo = [...(request.act ? [OWN_WORK[request.act.action] ?? `Complete "${request.act.stageName}"`] : []), ...(request.outcome === "RETURNED" ? ["Correct it and send it again"] : []), ...(["REJECTED", "CANCELLED"].includes(request.outcome ?? "") ? [] : outstanding)];
  const end = request.outcome ? ENDED[request.outcome] : undefined;
  const who = [...new Set(now.flatMap((s) => s.officers.filter((o) => !o.canAct).map((o) => o.name)))];
  const acknowledged = stages.find((s) => s.action === "ACKNOWLEDGE" && s.own && s.status === "DONE");
  return {
    ...(end ? { tone: end.tone, headline: request.outcome === "APPROVED" ? (input.finished ?? end.headline) : end.headline, detail: null }
      : request.act ? { tone: "you" as const, headline: "Waiting for you", detail: request.act.stageName }
      : now.length ? { tone: "moving" as const, headline: now.map((s) => s.name).join(" and "), detail: who.length ? `With ${who.join(" and ")}` : null }
      : { tone: "held" as const, headline: held[0]?.name ?? "On hold", detail: "HR is choosing who will deal with it. You don't need to do anything." }),
    steps, done: steps.filter((s) => s.state === "DONE").length, total: steps.length, todo,
    comments: stages.flatMap((s) => s.statements.flatMap((x) => (x.comment ? [{ text: x.comment, stage: s.name, at: x.at }] : []))).sort((a, b) => b.at.localeCompare(a.at)),
    acknowledgedAt: acknowledged?.statements.at(-1)?.at ?? null,
  };
}
