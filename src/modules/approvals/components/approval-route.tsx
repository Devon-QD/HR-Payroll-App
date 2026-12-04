import { BadgeCheck, CheckCheck, ClipboardEdit, Eye, FileSignature, ShieldCheck, Stamp } from "lucide-react";

import { AUTHORITY_KIND_LABEL, STEP_KIND_LABEL, type PolicyStep, type StepKind } from "@/src/modules/approvals/lib/policy-model";

const ICON: Record<StepKind, typeof BadgeCheck> = {
  PREPARE: ClipboardEdit,
  APPROVE: BadgeCheck,
  ACKNOWLEDGE: CheckCheck,
  VERIFY: ShieldCheck,
  AUTHORISE: Stamp,
  SIGN: FileSignature,
  REVIEW: Eye,
};

/** The route as a vertical sequence: what each step asks, of whom, and how they are found. */
export function ApprovalRoute({ steps }: { steps: PolicyStep[] }) {
  return (
    <ol className="relative space-y-3" data-testid="approval-route">
      {steps.map((step, index) => {
        const Icon = ICON[step.kind];
        return (
          <li key={`${step.label}-${index}`} className="relative flex gap-3">
            {index < steps.length - 1 ? <span className="absolute top-9 left-[17px] h-[calc(100%-1.25rem)] w-px bg-border" aria-hidden /> : null}
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full border border-border bg-card text-primary">
              <Icon className="size-4" aria-hidden />
            </span>
            <span className="min-w-0 pt-0.5">
              <span className="block text-sm font-medium text-heading">
                {index + 1}. {step.label} <span className="font-normal text-muted-foreground">· {STEP_KIND_LABEL[step.kind].toLowerCase()}</span>
              </span>
              <span className="block text-xs text-muted-foreground">
                {AUTHORITY_KIND_LABEL[step.authority]}
                {step.permission ? ` (${step.permission})` : ""}
                {step.detail && step.detail !== step.label ? ` · ${step.detail}` : ""}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
