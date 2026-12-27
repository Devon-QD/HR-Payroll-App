import { Check, X } from "lucide-react";

import { cn } from "@/lib/utils";
import type { RoleExplanation } from "@/src/modules/admin/lib/role-explanations";

/** "Can do" and "Cannot do", side by side (one under the other on a phone). */
export function RoleExplanationView({
  explanation,
  className,
}: {
  explanation: RoleExplanation;
  className?: string;
}) {
  return (
    <div className={cn("grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2", className)}>
      <div>
        <p className="font-medium">Can do</p>
        <ul className="mt-1.5 space-y-1.5">
          {explanation.can.map((line) => (
            <li key={line.text} className="flex items-start gap-2">
              <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
              <span>{line.text}</span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <p className="font-medium">Cannot do</p>
        <ul className="mt-1.5 space-y-1.5 text-muted-foreground">
          {explanation.cannot.map((line) => (
            <li key={line.text} className="flex items-start gap-2">
              <X aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>{line.text}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
