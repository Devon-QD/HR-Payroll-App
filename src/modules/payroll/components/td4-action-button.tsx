"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useKeepValuesFormAction } from "@/src/lib/use-keep-values-form-action";
import type { Td4ActionState } from "@/src/modules/payroll/actions/save-td4-settings";

const idle: Td4ActionState = { status: "idle", message: "" };

/** A one-button form that runs a TD4 action and shows its result. */
export function Td4ActionButton({
  action,
  fields,
  label,
  pendingLabel,
  disabled,
  variant = "default",
  testId,
}: {
  action: (previous: Td4ActionState, formData: FormData) => Promise<Td4ActionState>;
  fields: Record<string, string | number>;
  label: string;
  pendingLabel?: string;
  disabled?: boolean;
  variant?: "default" | "outline";
  testId?: string;
}) {
  const router = useRouter();
  const [state, onSubmit, pending] = useKeepValuesFormAction(action, idle);
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      router.refresh();
    } else if (state.status === "error") toast.error(state.message);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a new result arrives
  }, [state]);
  return (
    <form onSubmit={onSubmit} className="inline-flex">
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Button type="submit" size="sm" variant={variant} disabled={disabled || pending} data-testid={testId}>
        {pending ? (pendingLabel ?? "Working…") : label}
      </Button>
    </form>
  );
}
