"use client";

import { useId, useState } from "react";
import { Camera, FileText } from "lucide-react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { FieldLabel } from "@/src/components/ui/field";
import type { DocumentKind } from "@/src/modules/hr/lib/document-expiry";

const ACCEPT = ".pdf,.doc,.docx,image/*";

function Problem({ id, children }: { id: string; children?: string }) {
  return children ? <p id={id} role="alert" className="mt-1.5 text-sm text-destructive">{children}</p> : null;
}

/** What the new one says: its date, its number (or the day the training was finished) and a copy. */
export function RenewDocumentFields({
  kind,
  number,
  numberLabel,
  copyLabel,
  today,
  errors,
  big = false,
}: {
  kind: DocumentKind;
  number: string | null;
  numberLabel: string;
  copyLabel: string;
  today: string;
  errors: Record<string, string>;
  /** One column with a large target for a photo, for the person's own page. */
  big?: boolean;
}) {
  const id = useId();
  const [fileName, setFileName] = useState("");
  const Icon = big ? Camera : FileText;
  const field = (name: string) => ({
    id: `${id}-${name}`,
    name,
    "aria-invalid": errors[name] ? (true as const) : undefined,
    "aria-describedby": errors[name] ? `${id}-${name}-problem` : undefined,
    className: big ? "h-12" : "h-11",
  });
  return (
    <div className={cn("grid gap-4", !big && "sm:grid-cols-3")}>
      <div>
        <FieldLabel htmlFor={`${id}-expiryDate`}>New expiry date</FieldLabel>
        <Input {...field("expiryDate")} type="date" min={today} required />
        <Problem id={`${id}-expiryDate-problem`}>{errors.expiryDate}</Problem>
      </div>
      {kind === "training" ? (
        <div>
          <FieldLabel htmlFor={`${id}-completedAt`}>Day it was finished</FieldLabel>
          <Input {...field("completedAt")} type="date" max={today} required />
          <Problem id={`${id}-completedAt-problem`}>{errors.completedAt}</Problem>
        </div>
      ) : (
        <div>
          <FieldLabel htmlFor={`${id}-referenceNumber`}>{numberLabel}</FieldLabel>
          <Input {...field("referenceNumber")} defaultValue={number ?? ""} maxLength={80} />
        </div>
      )}
      <div>
        <FieldLabel htmlFor={`${id}-attachment`}>{copyLabel}</FieldLabel>
        <label
          htmlFor={`${id}-attachment`}
          className={cn(
            "relative flex cursor-pointer items-center gap-2 rounded-lg border bg-card px-3 text-sm focus-within:ring-2 focus-within:ring-ring/50 hover:bg-muted/40",
            big ? "min-h-22 flex-col justify-center border-dashed border-border-strong py-3 font-medium" : "h-11 border-input",
            errors.attachment && "border-destructive",
          )}
        >
          <Icon className={cn("shrink-0 text-muted-foreground", big ? "size-6" : "size-4")} aria-hidden />
          <span className={cn("max-w-full min-w-0 truncate", fileName && "font-medium")}>
            {fileName || (big ? "Take a photo or choose a file" : "Choose a file")}
          </span>
          <input
            id={`${id}-attachment`}
            name="attachment"
            type="file"
            accept={ACCEPT}
            required
            aria-invalid={errors.attachment ? true : undefined}
            aria-describedby={errors.attachment ? `${id}-attachment-problem` : undefined}
            onChange={(event) => setFileName(event.target.files?.[0]?.name ?? "")}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
        </label>
        <Problem id={`${id}-attachment-problem`}>{errors.attachment}</Problem>
      </div>
    </div>
  );
}
