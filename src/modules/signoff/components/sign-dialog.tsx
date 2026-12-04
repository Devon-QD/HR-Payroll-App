"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, PenLine, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/src/components/app/overlays/modal";
import { useToastAction } from "@/src/lib/use-toast-action";

type Result = { status: "idle" | "error" | "success"; message: string };

/**
 * Electronic signature: read the document, tick the agreement and type your
 * name. The name, time, address and the document's fingerprint are kept.
 */
export function SignDialog({
  title,
  subject,
  documentHref,
  agreement,
  expectedName,
  fields,
  action,
  trigger,
  defaultOpen = false,
}: {
  title: string;
  /** What is being signed, e.g. "Code of conduct · version 2". */
  subject: string;
  documentHref?: string | null;
  agreement: string;
  expectedName: string;
  fields: Record<string, string>;
  action: (previous: Result, formData: FormData) => Promise<Result>;
  trigger?: React.ReactElement;
  defaultOpen?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(defaultOpen);
  const [agreed, setAgreed] = useState(false);
  const [name, setName] = useState("");
  const [run, pending] = useToastAction(action, { status: "idle", message: "" }, () => {
    setOpen(false);
    router.refresh();
  });
  // The server checks the name against the record (legal, preferred or middle names).
  const nameOk = name.trim().split(/\s+/).length >= 2;
  const formId = `sign-${Object.values(fields).join("-")}`;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        trigger ?? (
          <Button type="button" data-testid="open-sign-dialog">
            <PenLine />
            Read and sign
          </Button>
        )
      }
      title={title}
      description={subject}
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            Not now
          </Button>
          <Button type="submit" form={formId} disabled={pending || !agreed || !nameOk} data-testid="confirm-sign">
            <ShieldCheck />
            {pending ? "Signing…" : "Sign"}
          </Button>
        </>
      }
    >
      <form id={formId} action={run} className="space-y-4" data-testid="sign-dialog">
        {Object.entries(fields).map(([key, value]) => (
          <input key={key} type="hidden" name={key} value={value} />
        ))}
        {documentHref ? (
          <a
            href={documentHref}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-sm font-medium text-heading hover:bg-muted"
          >
            Open the document to read it
            <ExternalLink className="size-4 text-muted-foreground" aria-hidden />
          </a>
        ) : null}
        <label className="flex items-start gap-2.5 text-sm">
          <input
            type="checkbox"
            name="agree"
            className="mt-0.5 size-4 shrink-0"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            data-testid="sign-agree"
          />
          <span>{agreement}</span>
        </label>
        <label className="block text-sm font-medium">
          Type your full name to sign
          <Input
            name="signedName"
            autoComplete="off"
            className="mt-1.5 font-serif text-lg italic"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={expectedName}
            aria-describedby={`${formId}-hint`}
            data-testid="sign-name"
          />
          <span id={`${formId}-hint`} className="mt-1 block text-xs font-normal text-muted-foreground">
            As on your record: {expectedName}. Your typed name is your signature; the date, time and device are kept with it.
          </span>
        </label>
      </form>
    </Modal>
  );
}
