import { CircleCheck } from "lucide-react";

import { listNames } from "@/src/lib/celebrations";

/** On the Joining tab for two weeks after the last joining task is done. */
export function FullySetUpNote({ name, teams }: { name: string; teams: string[] }) {
  return (
    <p role="note" data-testid="fully-set-up" className="flex items-start gap-3 rounded-xl border border-success/40 bg-success-bg px-4 py-3 text-sm sm:px-5">
      <CircleCheck className="mt-0.5 size-5 shrink-0 text-success" aria-hidden />
      <span>
        <span className="font-semibold">{name} is fully set up.</span>
        {teams.length > 0 ? ` Thanks to ${listNames(teams)}.` : ""}
      </span>
    </p>
  );
}
