import Link from "next/link";
import { HeartPulse } from "lucide-react";

import { formatDisplayDate } from "@/src/lib/format";
import type { SickLeaveEvaluation } from "@/src/modules/hr/lib/leave-document-rules";

const CASE_STATUS: Record<string, string> = { OPEN: "open", UNDER_REVIEW: "under review", CLOSED: "closed" };

/**
 * On a sick request: the days past the ordinary balance (extended sick
 * leave), the policy and case, the proposed stages, and that pay for them
 * waits for a decision. Proposals only; nothing here is decided.
 */
export function SickLeaveRequestCard({
  sick,
  caseHref = null,
}: {
  sick: { evaluation: SickLeaveEvaluation | null; caseNumber: string | null; caseStatus: string | null };
  /** The case page, for those who may open it. */
  caseHref?: string | null;
}) {
  const evaluation = sick.evaluation;
  return (
    <section className="nx-calm-card space-y-3" aria-labelledby="sick-extended-heading" data-testid="sick-extended-card">
      <h2 id="sick-extended-heading" className="nx-calm-card-title flex items-center gap-2">
        <HeartPulse className="size-4 text-muted-foreground" aria-hidden />
        Extended sick leave
      </h2>
      {evaluation ? (
        <>
          <p className="text-sm">
            <strong>{evaluation.extendedQuantity}</strong> day{evaluation.extendedQuantity === 1 ? "" : "s"} from{" "}
            {formatDisplayDate(evaluation.extendedFrom)} go past the ordinary sick leave, under{" "}
            <strong>{evaluation.policyName}</strong> (version {evaluation.policyVersion}). They take nothing from the balance.
          </p>
          {evaluation.parts.length > 0 ? (
            <div className="space-y-1 text-sm">
              <p className="text-muted-foreground">Proposed by the policy (not decided yet):</p>
              <ul className="list-disc space-y-0.5 pl-5" data-testid="sick-extended-stages">
                {evaluation.parts.map((part) => (
                  <li key={`${part.stage}-${part.from}`}>
                    Stage {part.stage}
                    {part.stageName ? ` (${part.stageName})` : ""}: {part.days} day{part.days === 1 ? "" : "s"}, {formatDisplayDate(part.from)}
                    {part.to !== part.from ? ` to ${formatDisplayDate(part.to)}` : ""} — {part.payClassName}
                  </li>
                ))}
              </ul>
            </div>
          ) : evaluation.model === "DISCRETIONARY" ? (
            <p className="text-sm text-muted-foreground">An authorised officer sets the period and pay for these days.</p>
          ) : null}
          {evaluation.pastLastStage > 0 ? (
            <p className="text-sm text-warning-ink">
              {evaluation.pastLastStage} day{evaluation.pastLastStage === 1 ? " is" : "s are"} past the policy&apos;s last stage; an authorised officer decides them.
            </p>
          ) : null}
          <p className="rounded-md bg-warning-bg px-3 py-2 text-sm text-warning-ink">
            Pay for these days is held until their pay is decided.
          </p>
        </>
      ) : (
        <p className="text-sm">This request carries on an open sick leave case.</p>
      )}
      {sick.caseNumber ? (
        <p className="text-sm text-muted-foreground">
          {caseHref ? (
            <Link href={caseHref} className="font-medium text-foreground underline-offset-4 hover:underline" data-testid="sick-case-link">
              Case {sick.caseNumber}
            </Link>
          ) : (
            <>Case {sick.caseNumber}</>
          )}
          {sick.caseStatus ? ` · ${CASE_STATUS[sick.caseStatus] ?? sick.caseStatus}` : ""}
        </p>
      ) : null}
    </section>
  );
}
