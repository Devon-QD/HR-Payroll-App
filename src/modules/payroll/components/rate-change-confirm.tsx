"use client";

import { useEffect, type FormEvent } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";

import { useConfirmSubmit } from "@/src/components/app/overlays/confirm-dialog";
import {
  payRunsAffectedByRateChange,
  rateChangeConfirmCopy,
  rateChangeResultMessage,
  type OpenPayRunForRateChange,
} from "@/src/modules/payroll/lib/rate-change-impact";

/**
 * Holds a rate save while open pay runs would be recalculated by it, and
 * lists them (and any approval that will be cleared) in a confirm dialog.
 * Reads the form's `effectiveFrom` (and PAYE's `taxYear`) fields; no dialog
 * when nothing is affected.
 *
 *   const rateConfirm = useRateChangeConfirm(openPayRuns);
 *   <form onSubmit={afterChecks(rateConfirm.check, onSubmit)}>
 *   {rateConfirm.dialog}
 */
export function useRateChangeConfirm(openPayRuns: readonly OpenPayRunForRateChange[]) {
  const confirmSubmit = useConfirmSubmit();

  const check = confirmSubmit.handler((event: FormEvent<HTMLFormElement>) => {
    const fields = event.currentTarget.elements;
    const field = fields.namedItem("effectiveFrom");
    const effectiveFrom = field instanceof HTMLInputElement ? field.value : "";
    // PAYE names its tax year; the save action uses it the same way.
    const yearField = fields.namedItem("taxYear");
    const taxYear =
      yearField instanceof HTMLInputElement ? Number.parseInt(yearField.value, 10) : null;
    const copy = rateChangeConfirmCopy(
      payRunsAffectedByRateChange(openPayRuns, effectiveFrom, taxYear),
    );
    if (!copy) return null;
    return {
      title: copy.title,
      tone: copy.approvedCount > 0 ? "destructive" : "default",
      confirmLabel: copy.approvedCount > 0 ? "Save and clear approvals" : "Save and recalculate",
      description: (
        <span className="grid gap-2">
          <span>
            This rate applies to these open pay runs, so saving recalculates
            them now. Posted pay runs are never changed.
          </span>
          <span className="grid gap-1">
            {copy.lines.map((line) => (
              <span key={line} className="block">
                • {line}
              </span>
            ))}
          </span>
        </span>
      ),
    };
  });

  return { check, dialog: confirmSubmit.dialog };
}

/**
 * On the list page a rate save redirects to: toasts what the save did
 * (recalculated runs, cleared approvals) once, then tidies the address.
 */
export function RateChangeResultToast() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    const message = rateChangeResultMessage(params);
    if (!message) return;
    if (message.tone === "warning") {
      toast.warning(message.text, { duration: 10_000 });
    } else {
      toast.success(message.text);
    }
    const next = new URLSearchParams(params.toString());
    for (const key of ["saved", "recalculated", "failed", "cleared"]) next.delete(key);
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [params, pathname, router]);

  return null;
}
