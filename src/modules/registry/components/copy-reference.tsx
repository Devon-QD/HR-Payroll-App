"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

/** Copies an official reference to the clipboard. */
export function CopyReferenceButton({
  reference,
  variant = "outline",
  label = "Copy reference",
  compact = false,
}: {
  reference: string;
  variant?: "outline" | "secondary" | "ghost" | "default";
  label?: string;
  compact?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(reference);
      setCopied(true);
      toast.success(`Copied ${reference}`);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Copy failed. Select the reference and copy it instead.");
    }
  }
  return (
    <Button
      type="button"
      variant={variant}
      size={compact ? "icon" : "sm"}
      onClick={copy}
      aria-label={compact ? `Copy ${reference}` : undefined}
      title={compact ? `Copy ${reference}` : undefined}
    >
      {copied ? <Check /> : <Copy />}
      {compact ? null : copied ? "Copied" : label}
    </Button>
  );
}
